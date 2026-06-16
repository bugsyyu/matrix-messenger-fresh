// Entry point — boot sequence, then hand off to Scene.
import { Scene } from './scene.js';
import { Net } from './net.js';
import { HUD } from './ui.js';
import { startRain } from './rain.js';

const bootEl   = document.getElementById('boot');
const bootText = document.getElementById('boot-text');
const bootBtn  = document.getElementById('boot-start');
const hudEl    = document.getElementById('hud');

let ontology = null;

async function bootstrap() {
  log('> Initializing MATRIX MESSENGER…');
  try {
    log('> GET /ontology.json…');
    const r = await fetch('/ontology.json');
    if (!r.ok) throw new Error('ontology HTTP ' + r.status);
    ontology = await r.json();
    log('> ontology loaded: '
      + ontology.entities.length + ' entities, '
      + ontology.laws.length     + ' laws, '
      + ontology.actions.length  + ' actions.');
  } catch (e) {
    log('! ontology fetch failed: ' + e.message);
    log('  proceeding with embedded defaults.');
    ontology = { runtime: { PLANET_RADIUS: 30 } };
  }
  bootBtn.disabled = false;
}

function log(line) {
  bootText.textContent += '\n' + line;
}

bootBtn.disabled = true;
bootBtn.addEventListener('click', start);

let started = false;
function start() {
  if (started) return; started = true;
  bootEl.classList.add('gone');
  hudEl.classList.remove('hidden');

  startRain(document.getElementById('rain'));

  const hud = new HUD();
  const scene = new Scene(document.getElementById('app'), ontology);
  const net = new Net();

  net.onHello = (msg) => {
    hud.setMyId(msg.you);
    scene.setMyId(msg.you);
    scene.setConstants(msg.constants);
    scene.applySnapshot(msg.snapshot);
    hud.log('CONN OK — you are ' + msg.you, 'hot');
  };
  net.onState = (msg) => {
    scene.applyState(msg);
    hud.tick(msg.tick);
  };
  net.onEvents = (evs) => {
    for (const ev of evs) {
      if (ev.type === 'mission_assigned') {
        hud.setMission(ev);
      } else if (ev.type === 'delivered') {
        scene.flashGlitch();
        hud.log('+ DELIVERY ' + (ev.kind || '').toUpperCase() + ' by '
          + (ev.courierName || ev.courierId), 'hot');
        if (hud.myId === ev.courierId) hud.setScore(ev.score);
      } else if (ev.type === 'picked_up') {
        if (hud.myId === ev.courierId) hud.log('… carrying packet ' + ev.packetId);
      } else if (ev.type === 'courier_joined') {
        hud.log('// new courier: ' + (ev.courier.name || ev.courier.id));
      } else if (ev.type === 'courier_left') {
        hud.log('// courier gone: ' + ev.id);
      }
    }
  };
  net.onAck = (ack) => {
    if (ack.result && !ack.result.ok) hud.log('! ' + ack.request + ' rejected: ' + ack.result.error);
  };
  net.connect('/ws');

  scene.start();

  // input → net
  const keys = new Set();
  let lastSent = { forward: 0, strafe: 0, yaw: 0 };
  const sendMove = () => {
    const f = (keys.has('w') ? 1 : 0) - (keys.has('s') ? 1 : 0);
    const s = (keys.has('d') ? 1 : 0) - (keys.has('a') ? 1 : 0);
    const yaw = scene.player.yaw;
    if (f !== lastSent.forward || s !== lastSent.strafe || Math.abs(yaw - lastSent.yaw) > 0.01) {
      net.send({ type: 'move', forward: f, strafe: s, yaw });
      lastSent = { forward: f, strafe: s, yaw };
    }
  };
  setInterval(sendMove, 1000 / 20);

  // mouse for yaw
  document.addEventListener('pointerdown', () => {
    document.body.requestPointerLock?.();
  });
  document.addEventListener('mousemove', (e) => {
    if (document.pointerLockElement) {
      scene.player.yaw -= e.movementX * 0.003;
      scene.player.pitch = Math.max(-0.8, Math.min(0.8, scene.player.pitch - e.movementY * 0.003));
    }
  });

  document.addEventListener('keydown', (e) => {
    const k = e.key.toLowerCase();
    if (['w','a','s','d'].includes(k)) keys.add(k);
    if (e.code === 'Space')  { net.send({ type: 'jump' }); }
    if (k === 'e') {
      const pickable = scene.nearestPickablePacket();
      if (pickable && !scene.iAmCarrying()) {
        net.send({ type: 'pickup', packetId: pickable.id });
      } else if (scene.iAmCarrying()) {
        net.send({ type: 'deliver' });
      }
    }
    if (k === 'q') net.send({ type: 'drop' });
    if (k === 'm') scene.toggleMute();
  });
  document.addEventListener('keyup', (e) => {
    const k = e.key.toLowerCase();
    if (['w','a','s','d'].includes(k)) keys.delete(k);
  });

  window.__matrix = { scene, net, hud, ontology };
}

bootstrap();
