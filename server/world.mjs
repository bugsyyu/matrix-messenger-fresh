// Authoritative game world. Pure state + reducer + tick loop.
// No I/O — index.mjs wires this to WebSockets.
import { readFile } from 'node:fs/promises';

const PLANET_RADIUS = 30;
const GRAVITY       = 9.81;
const SPEED_WALK    = 4.0;
const SPEED_JUMP    = 6.0;
const TICK_HZ       = 20;
const PICKUP_RANGE  = 1.8;
const DELIVER_RANGE = 2.0;
const DESPAWN_AFTER_DELIVERY_MS = 8000;
const MISSION_INTERVAL_MIN_MS   = 12000;
const MISSION_INTERVAL_MAX_MS   = 22000;

const ROLES = [
  'chef', 'diver', 'fox', 'owl', 'scout', 'musician',
  'caveman', 'alien', 'boss', 'mountainman',
  'office_worker', 'factory_worker', 'old_woman',
  'young_lady', 'scientist', 'kid'
];
const BIOMES = ['base', 'beach', 'city', 'factory', 'forest', 'temple', 'waterfalls'];
const PACKET_KINDS = ['note', 'postcard', 'letterwet', 'offering', 'samplebox', 'clothes'];

function rand(a, b) { return a + Math.random() * (b - a); }
function pick(arr)  { return arr[Math.floor(Math.random() * arr.length)]; }
function uid(p)     { return `${p}_${Math.random().toString(36).slice(2, 9)}`; }

// Vec3 helpers — keep tiny, no dep on three on the server.
const V = {
  add:  (a, b)    => [a[0]+b[0], a[1]+b[1], a[2]+b[2]],
  sub:  (a, b)    => [a[0]-b[0], a[1]-b[1], a[2]-b[2]],
  scl:  (a, s)    => [a[0]*s, a[1]*s, a[2]*s],
  dot:  (a, b)    =>  a[0]*b[0] + a[1]*b[1] + a[2]*b[2],
  len:  (a)       => Math.hypot(a[0], a[1], a[2]),
  norm: (a) => {
    const l = Math.hypot(a[0], a[1], a[2]) || 1;
    return [a[0]/l, a[1]/l, a[2]/l];
  },
  cross: (a, b) => [
    a[1]*b[2] - a[2]*b[1],
    a[2]*b[0] - a[0]*b[2],
    a[0]*b[1] - a[1]*b[0],
  ],
};

// Spawn position: random point on the sphere surface.
function randomSurfacePoint(r = PLANET_RADIUS + 0.5) {
  const u = Math.random(), v = Math.random();
  const theta = 2 * Math.PI * u;
  const phi   = Math.acos(2 * v - 1);
  return [
    r * Math.sin(phi) * Math.cos(theta),
    r * Math.cos(phi),
    r * Math.sin(phi) * Math.sin(theta),
  ];
}

export class World {
  constructor() {
    this.tick      = 0;
    this.couriers  = new Map();   // id -> courier
    this.citizens  = new Map();   // id -> citizen
    this.packets   = new Map();   // id -> packet
    this.events    = [];          // events buffered between ticks for broadcast
    this.subscribers = new Set(); // (events[], fullState) => void
    this.constants = {
      PLANET_RADIUS, GRAVITY, SPEED_WALK, SPEED_JUMP,
      PICKUP_RANGE, DELIVER_RANGE, TICK_HZ
    };
    this._seedCitizens();
    this._nextMissionAt = Date.now() + 4000; // first mission shortly
  }

  _seedCitizens() {
    const N = 14;
    for (let i = 0; i < N; i++) {
      const id = uid('citz');
      const pos = randomSurfacePoint(PLANET_RADIUS + 0.6);
      this.citizens.set(id, {
        id,
        role:  ROLES[i % ROLES.length],
        biome: BIOMES[i % BIOMES.length],
        position: pos,
        heading:  rand(0, Math.PI * 2),
      });
    }
  }

  addCourier({ id, name, kind = 'human' }) {
    const c = {
      id,
      name: name || (kind === 'agent' ? `AGENT_${id.slice(-4)}` : `OPERATOR_${id.slice(-4)}`),
      kind,
      position: randomSurfacePoint(PLANET_RADIUS + 0.5),
      heading:  rand(0, Math.PI * 2),
      velocity: [0, 0, 0],
      onGround: true,
      carrying: null,
      score: 0,
      input: { forward: 0, strafe: 0, yaw: 0 },
      lastActiveAt: Date.now(),
    };
    this.couriers.set(id, c);
    this._emit({ type: 'courier_joined', courier: this._publicCourier(c) });
    return c;
  }

  removeCourier(id) {
    const c = this.couriers.get(id);
    if (!c) return;
    // drop their packet if any
    if (c.carrying) {
      const p = this.packets.get(c.carrying);
      if (p) { p.state = 'awaiting_pickup'; p.holder = null; p.position = c.position.slice(); }
    }
    this.couriers.delete(id);
    this._emit({ type: 'courier_left', id });
  }

  applyAction(id, action) {
    const c = this.couriers.get(id);
    if (!c) return { ok: false, error: 'unknown_courier' };
    c.lastActiveAt = Date.now();
    switch (action.type) {
      case 'move': {
        const f = clamp(num(action.forward), -1, 1);
        const s = clamp(num(action.strafe),  -1, 1);
        const y = num(action.yaw);
        c.input.forward = f;
        c.input.strafe  = s;
        if (Number.isFinite(y)) c.heading = y;
        return { ok: true };
      }
      case 'jump': {
        if (!c.onGround) return { ok: false, error: 'airborne' };
        const up = V.norm(c.position);
        c.velocity = V.add(c.velocity, V.scl(up, SPEED_JUMP));
        c.onGround = false;
        return { ok: true };
      }
      case 'pickup': {
        if (c.carrying) return { ok: false, error: 'already_carrying' };
        const p = this.packets.get(action.packetId);
        if (!p) return { ok: false, error: 'no_such_packet' };
        if (p.state !== 'awaiting_pickup') return { ok: false, error: 'not_pickable' };
        if (V.len(V.sub(c.position, p.position)) > PICKUP_RANGE) return { ok: false, error: 'too_far' };
        p.state = 'in_transit';
        p.holder = id;
        c.carrying = p.id;
        this._emit({ type: 'picked_up', courierId: id, packetId: p.id });
        return { ok: true };
      }
      case 'deliver': {
        if (!c.carrying) return { ok: false, error: 'not_carrying' };
        const p = this.packets.get(c.carrying);
        if (!p) { c.carrying = null; return { ok: false, error: 'lost_packet' }; }
        const recv = this.citizens.get(p.receiver);
        if (!recv) return { ok: false, error: 'no_receiver' };
        if (V.len(V.sub(c.position, recv.position)) > DELIVER_RANGE) return { ok: false, error: 'too_far' };
        p.state = 'delivered';
        p.deliveredAt = Date.now();
        p.holder = null;
        p.position = recv.position.slice();
        c.carrying = null;
        c.score += 1;
        this._emit({
          type: 'delivered',
          courierId: id, packetId: p.id, score: c.score,
          courierName: c.name,
          senderId: p.sender, receiverId: p.receiver, kind: p.kind,
        });
        return { ok: true, score: c.score };
      }
      case 'drop': {
        if (!c.carrying) return { ok: false, error: 'not_carrying' };
        const p = this.packets.get(c.carrying);
        if (p) { p.state = 'awaiting_pickup'; p.holder = null; p.position = c.position.slice(); }
        c.carrying = null;
        return { ok: true };
      }
      default:
        return { ok: false, error: 'unknown_action' };
    }
  }

  step(dt) {
    this.tick += 1;
    const now = Date.now();

    // 1. integrate couriers
    for (const c of this.couriers.values()) {
      // tangent frame on the sphere at c.position
      const up   = V.norm(c.position);
      // pick an arbitrary perpendicular that isn't parallel to up
      const ref  = Math.abs(up[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
      const east = V.norm(V.cross(up, ref));
      const north= V.cross(up, east);                  // already normalized
      const yaw  = c.heading;
      // forward/strafe in tangent plane, rotated by yaw
      const fx = Math.cos(yaw)*north[0] + Math.sin(yaw)*east[0];
      const fy = Math.cos(yaw)*north[1] + Math.sin(yaw)*east[1];
      const fz = Math.cos(yaw)*north[2] + Math.sin(yaw)*east[2];
      const sx = -Math.sin(yaw)*north[0] + Math.cos(yaw)*east[0];
      const sy = -Math.sin(yaw)*north[1] + Math.cos(yaw)*east[1];
      const sz = -Math.sin(yaw)*north[2] + Math.cos(yaw)*east[2];
      const moveX = (fx * c.input.forward + sx * c.input.strafe) * SPEED_WALK;
      const moveY = (fy * c.input.forward + sy * c.input.strafe) * SPEED_WALK;
      const moveZ = (fz * c.input.forward + sz * c.input.strafe) * SPEED_WALK;

      // apply gravity to velocity (along -up), allow tangent velocity from move
      c.velocity = V.add(c.velocity, V.scl(up, -GRAVITY * dt));
      let newPos = V.add(c.position, V.add(V.scl([moveX, moveY, moveZ], dt), V.scl(c.velocity, dt)));

      // clamp to outside of planet
      const r = V.len(newPos);
      if (r < PLANET_RADIUS + 0.5) {
        newPos = V.scl(V.norm(newPos), PLANET_RADIUS + 0.5);
        // kill normal velocity, keep tangent only
        const radial = V.dot(c.velocity, up);
        c.velocity = V.sub(c.velocity, V.scl(up, radial));
        c.onGround = true;
      } else if (r > PLANET_RADIUS + 0.7) {
        c.onGround = false;
      }
      c.position = newPos;

      // packet follows
      if (c.carrying) {
        const p = this.packets.get(c.carrying);
        if (p) p.position = V.add(c.position, V.scl(up, 1.2));
      }
    }

    // 2. mission spawner
    if (now >= this._nextMissionAt) {
      this._spawnMission();
      this._nextMissionAt = now + rand(MISSION_INTERVAL_MIN_MS, MISSION_INTERVAL_MAX_MS);
    }

    // 3. despawn delivered
    for (const p of this.packets.values()) {
      if (p.state === 'delivered' && now - p.deliveredAt > DESPAWN_AFTER_DELIVERY_MS) {
        this.packets.delete(p.id);
      }
    }

    // 4. broadcast
    const evs = this.events;
    this.events = [];
    if (this.subscribers.size > 0) {
      const snap = this.snapshot();
      for (const fn of this.subscribers) {
        try { fn(evs, snap); } catch (e) { /* swallow */ }
      }
    }
  }

  _spawnMission() {
    const citizens = [...this.citizens.values()];
    if (citizens.length < 2) return;
    const sender = pick(citizens);
    let receiver = pick(citizens);
    for (let i = 0; i < 5 && receiver.id === sender.id; i++) receiver = pick(citizens);
    if (receiver.id === sender.id) return;
    const kind = pick(PACKET_KINDS);
    const id = uid('pkt');
    const up = V.norm(sender.position);
    const packet = {
      id, kind,
      sender:   sender.id,
      receiver: receiver.id,
      state:    'awaiting_pickup',
      holder:   null,
      position: V.add(sender.position, V.scl(up, 1.0)),
      createdAt: Date.now(),
    };
    this.packets.set(id, packet);
    this._emit({
      type: 'mission_assigned',
      packet: this._publicPacket(packet),
      sender:   this._publicCitizen(sender),
      receiver: this._publicCitizen(receiver),
    });
  }

  snapshot() {
    return {
      tick: this.tick,
      now:  Date.now(),
      constants: this.constants,
      couriers: [...this.couriers.values()].map(c => this._publicCourier(c)),
      citizens: [...this.citizens.values()].map(c => this._publicCitizen(c)),
      packets:  [...this.packets.values()].map(p => this._publicPacket(p)),
    };
  }

  _publicCourier(c) {
    return {
      id: c.id, name: c.name, kind: c.kind,
      position: c.position, heading: c.heading,
      onGround: c.onGround, carrying: c.carrying, score: c.score,
    };
  }
  _publicCitizen(c) {
    return { id: c.id, role: c.role, biome: c.biome, position: c.position, heading: c.heading };
  }
  _publicPacket(p) {
    return {
      id: p.id, kind: p.kind, state: p.state, holder: p.holder,
      sender: p.sender, receiver: p.receiver, position: p.position,
    };
  }
  _emit(ev) { this.events.push(ev); }

  subscribe(fn) { this.subscribers.add(fn); return () => this.subscribers.delete(fn); }

  startLoop() {
    const dt = 1 / TICK_HZ;
    this._loop = setInterval(() => this.step(dt), 1000 / TICK_HZ);
    return this;
  }
  stopLoop() { clearInterval(this._loop); }
}

function num(x)   { const n = Number(x); return Number.isFinite(n) ? n : 0; }
function clamp(x, lo, hi) { return Math.max(lo, Math.min(hi, x)); }
