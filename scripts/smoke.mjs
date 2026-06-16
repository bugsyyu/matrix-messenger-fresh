// End-to-end smoke test: boot an agent, walk to the packet, pick it up, deliver.
// Verifies the protocol + physics + delivery loop work via WS.
import WebSocket from 'ws';

const HOST = process.env.HOST || 'http://localhost:15174';
const TIMEOUT_MS = 60_000;
const TRACE = process.env.TRACE === '1';

const log = (...a) => console.log('[smoke]', ...a);
function fail(msg) { console.error('[smoke] FAIL:', msg); process.exit(1); }

const V = {
  sub:  (a, b)   => [a[0]-b[0], a[1]-b[1], a[2]-b[2]],
  len:  (a)      => Math.hypot(a[0], a[1], a[2]),
  norm: (a) => {
    const l = Math.hypot(a[0], a[1], a[2]) || 1;
    return [a[0]/l, a[1]/l, a[2]/l];
  },
  cross: (a, b) => [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]],
  dot:  (a, b) => a[0]*b[0]+a[1]*b[1]+a[2]*b[2],
};

const t0 = Date.now();
function elapsed() { return ((Date.now() - t0) / 1000).toFixed(1) + 's'; }

(async () => {
  log('bootstrapping agent at', HOST);
  const r = await fetch(HOST + '/agent/bootstrap', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'smoke-bot' }),
  });
  if (!r.ok) fail('bootstrap HTTP ' + r.status);
  const cred = await r.json();
  log('bootstrap ok', cred.id, '→', cred.wsUrl);

  const ws = new WebSocket(cred.wsUrl);
  let myId = null, citizens = new Map(), couriers = new Map(), packets = new Map();
  let targetPacketId = null, phase = 'wait_mission'; // wait_mission → walk_to_pickup → pickup → walk_to_deliver → deliver → done
  let lastSend = 0;
  let didDeliver = false;

  ws.on('open', () => log('ws open'));
  ws.on('error', (e) => fail('ws error: ' + e.message));
  ws.on('close', () => log('ws closed'));
  ws.on('message', (raw) => {
    const m = JSON.parse(raw);
    if (m.type === 'hello') {
      myId = m.you;
      for (const c of m.snapshot.citizens) citizens.set(c.id, c);
      log('hello as', myId, 'citizens=' + citizens.size);
    } else if (m.type === 'events') {
      for (const ev of m.events) {
        if (TRACE) log('ev', ev.type, ev.packet?.id || ev.id || '');
        if (ev.type === 'mission_assigned' && !targetPacketId) {
          targetPacketId = ev.packet.id;
          packets.set(ev.packet.id, ev.packet);
          citizens.set(ev.sender.id, ev.sender);
          citizens.set(ev.receiver.id, ev.receiver);
          phase = 'walk_to_pickup';
          log('mission ←', ev.packet.kind, 'pickup at', ev.sender.role, 'deliver to', ev.receiver.role);
        }
        if (ev.type === 'delivered' && ev.courierId === myId) {
          didDeliver = true;
          log('DELIVERED ✓ score=' + ev.score, 'at', elapsed());
          phase = 'done';
          ws.close();
          setTimeout(() => process.exit(0), 200);
        }
        if (ev.type === 'picked_up' && ev.courierId === myId) {
          phase = 'walk_to_deliver';
          log('picked up ✓ at', elapsed());
        }
      }
    } else if (m.type === 'state') {
      for (const c of m.couriers) couriers.set(c.id, c);
      for (const p of m.packets)  packets.set(p.id, p);
      tick();
    } else if (m.type === 'ack') {
      if (m.result && !m.result.ok && TRACE) log('ack', m.request, '→', m.result.error);
    }
  });

  function send(o) { try { ws.send(JSON.stringify(o)); } catch (e) {} }

  function tick() {
    if (!myId) return;
    const me = couriers.get(myId);
    if (!me) return;

    if (phase === 'wait_mission') return;

    let targetPos = null;
    if (phase === 'walk_to_pickup') {
      const p = packets.get(targetPacketId);
      if (!p || p.state !== 'awaiting_pickup') { return; }
      targetPos = p.position;
    } else if (phase === 'walk_to_deliver') {
      const p = packets.get(targetPacketId);
      if (!p) return;
      const recv = citizens.get(p.receiver);
      if (!recv) return;
      targetPos = recv.position;
    } else {
      return;
    }

    const myPos = me.position;
    const dist = V.len(V.sub(myPos, targetPos));

    if (phase === 'walk_to_pickup' && dist < 1.6) {
      send({ type: 'pickup', packetId: targetPacketId });
      return;
    }
    if (phase === 'walk_to_deliver' && dist < 1.8) {
      send({ type: 'deliver' });
      return;
    }

    // compute great-circle direction along the sphere surface toward target,
    // then convert into local-tangent (forward, strafe, yaw).
    const up   = V.norm(myPos);
    const tDir = V.sub(targetPos, myPos);
    // project onto tangent plane
    const tangent = (() => {
      const dotUp = V.dot(tDir, up);
      const tp = [tDir[0] - up[0]*dotUp, tDir[1] - up[1]*dotUp, tDir[2] - up[2]*dotUp];
      return V.norm(tp);
    })();
    // basis: east + north on tangent
    const ref = Math.abs(up[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
    const east  = V.norm(V.cross(up, ref));
    const north = V.cross(up, east);
    const tn = V.dot(tangent, north);
    const te = V.dot(tangent, east);
    const yaw = Math.atan2(te, tn);

    const now = Date.now();
    if (now - lastSend > 50) {
      send({ type: 'move', forward: 1, strafe: 0, yaw });
      lastSend = now;
    }
  }

  setTimeout(() => {
    if (didDeliver) return;
    fail('timeout after ' + (TIMEOUT_MS/1000) + 's at phase=' + phase);
  }, TIMEOUT_MS);
})();
