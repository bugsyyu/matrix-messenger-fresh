#!/usr/bin/env node
// EXAMPLE AGENT — minimal greedy courier any LLM can study.
//
// Usage:   HOST=http://localhost:5174 node ontology/example-agent.mjs
//          (works against `npm start` or `npm run dev`)
//
// Algorithm (literally what the ontology asks for):
//   1. GET /ontology.json — discover the rules and runtime constants.
//   2. POST /agent/bootstrap — receive (id, token, wsUrl).
//   3. Open the websocket.
//   4. Listen for `mission_assigned` events from the World.
//   5. Walk to packet.position (sender) and `pickup`.
//   6. Walk to receiver and `deliver`.
//   7. Repeat forever.
//
// Movement is just `{type:'move', forward:1, yaw}` aimed along the great-circle
// direction in the local tangent plane. The server clamps speed; the agent
// only chooses where to face.
import WebSocket from 'ws';

const HOST = process.env.HOST || 'http://localhost:5174';
const NAME = process.env.NAME || 'EXAMPLE';

const V = {
  sub: (a, b) => [a[0]-b[0], a[1]-b[1], a[2]-b[2]],
  dot: (a, b) => a[0]*b[0] + a[1]*b[1] + a[2]*b[2],
  len: (a)    => Math.hypot(a[0], a[1], a[2]),
  norm: (a)   => { const l = Math.hypot(a[0], a[1], a[2]) || 1;
                   return [a[0]/l, a[1]/l, a[2]/l]; },
  cross: (a, b) => [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]],
};

(async () => {
  // (1) read the rules
  const onto = await (await fetch(HOST + '/ontology.json')).json();
  console.log('[agent]', NAME,
    'planet R=' + onto.runtime.PLANET_RADIUS,
    'pickup<' + onto.runtime.PICKUP_RANGE,
    'deliver<' + onto.runtime.DELIVER_RANGE);

  // (2) credentials
  const cred = await (await fetch(HOST + '/agent/bootstrap', {
    method: 'POST',
    headers: {'content-type': 'application/json'},
    body: JSON.stringify({ name: NAME }),
  })).json();
  console.log('[agent]', NAME, '→ id=' + cred.id);

  // (3) connect
  const ws = new WebSocket(cred.wsUrl);
  const citizens = new Map();
  const packets  = new Map();
  let me = null;
  let mission = null; // {packetId, senderId, receiverId, phase}

  ws.on('message', (raw) => {
    const m = JSON.parse(raw.toString());
    if (m.type === 'hello') {
      me = m.you;
      for (const c of m.snapshot.citizens) citizens.set(c.id, c);
    } else if (m.type === 'state') {
      // update my position + everyone's position from authoritative state
      for (const c of m.couriers) if (c.id === me) myPos = c.position;
      for (const p of m.packets) packets.set(p.id, p);
      step();
    } else if (m.type === 'events') {
      for (const ev of m.events) {
        if (ev.type === 'mission_assigned' && !mission) {
          mission = { packetId: ev.packet.id, senderId: ev.sender.id, receiverId: ev.receiver.id, phase: 'pickup' };
          citizens.set(ev.sender.id, ev.sender);
          citizens.set(ev.receiver.id, ev.receiver);
          packets.set(ev.packet.id, ev.packet);
          console.log('[agent]', NAME, 'accepts mission', ev.packet.kind, ev.sender.role, '→', ev.receiver.role);
        }
        if (ev.type === 'picked_up' && ev.courierId === me) mission.phase = 'deliver';
        if (ev.type === 'delivered' && ev.courierId === me) { console.log('[agent]', NAME, 'delivered ✓'); mission = null; }
      }
    }
  });

  let myPos = null;
  function send(o) { try { ws.send(JSON.stringify(o)); } catch (_) {} }

  function step() {
    if (!me || !mission || !myPos) return;
    let target;
    if (mission.phase === 'pickup') {
      const p = packets.get(mission.packetId);
      if (!p || p.state !== 'awaiting_pickup') return;
      target = p.position;
      if (V.len(V.sub(myPos, target)) < 1.5) {
        send({ type: 'pickup', packetId: mission.packetId });
        return;
      }
    } else if (mission.phase === 'deliver') {
      const recv = citizens.get(mission.receiverId);
      if (!recv) return;
      target = recv.position;
      if (V.len(V.sub(myPos, target)) < 1.8) {
        send({ type: 'deliver' });
        return;
      }
    }
    // aim along tangent toward target
    const up = V.norm(myPos);
    const d = V.sub(target, myPos);
    const dotUp = V.dot(d, up);
    const tan = V.norm([d[0]-up[0]*dotUp, d[1]-up[1]*dotUp, d[2]-up[2]*dotUp]);
    const ref = Math.abs(up[1]) > 0.9 ? [1,0,0] : [0,1,0];
    const east  = V.norm(V.cross(up, ref));
    const north = V.cross(up, east);
    const yaw = Math.atan2(V.dot(tan, east), V.dot(tan, north));
    send({ type: 'move', forward: 1, strafe: 0, yaw });
  }
})();
