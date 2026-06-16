import express from 'express';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { WebSocketServer } from 'ws';
import { World } from './world.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const PORT = Number(process.env.PORT || 5174);
const DIST = path.join(ROOT, 'dist');
const ONTOLOGY_PATH = path.join(ROOT, 'ontology', 'matrix-messenger.jsonld');

const world = new World().startLoop();
const agentTokens = new Map();

const app = express();
app.use(express.json({ limit: '64kb' }));

// CORS for ontology endpoints — open since this is the public spec.
app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

let ONTOLOGY_DOC = null;
async function loadOntology() {
  const raw = await readFile(ONTOLOGY_PATH, 'utf8');
  ONTOLOGY_DOC = JSON.parse(raw);
  return ONTOLOGY_DOC;
}
await loadOntology();

app.get('/ontology.jsonld', (req, res) => {
  res.type('application/ld+json').send(JSON.stringify(ONTOLOGY_DOC, null, 2));
});

app.get('/ontology.json', (req, res) => {
  // Compact, non-JSON-LD view for agents that don't speak JSON-LD.
  const compact = {
    world: ONTOLOGY_DOC['@graph'].find(n => n.type === 'World'),
    entities:  ONTOLOGY_DOC['@graph'].filter(n => n.type === 'Entity'),
    laws:      ONTOLOGY_DOC['@graph'].filter(n => n.type === 'Law'),
    actions:   ONTOLOGY_DOC['@graph'].filter(n => n.type === 'Action'),
    events:    ONTOLOGY_DOC['@graph'].filter(n => n.type === 'Event'),
    protocol:  ONTOLOGY_DOC['@graph'].find(n => n.type === 'Protocol'),
    runtime:   world.constants,
  };
  res.type('application/json').send(JSON.stringify(compact, null, 2));
});

// Agent bootstrap: returns credentials + entry urls. POSTed by AI agents.
app.post('/agent/bootstrap', (req, res) => {
  const name = String((req.body && req.body.name) || 'agent').slice(0, 32);
  const id = 'agent_' + randomBytes(4).toString('hex');
  const token = randomBytes(12).toString('hex');
  agentTokens.set(token, { id, name });
  const host = req.get('host');
  const proto = (req.get('x-forwarded-proto') || (req.secure ? 'https' : 'http'));
  const wsProto = proto === 'https' ? 'wss' : 'ws';
  res.json({
    id, name, token,
    wsUrl: `${wsProto}://${host}/agent?token=${token}`,
    ontologyUrl: `${proto}://${host}/ontology.jsonld`,
    ontologyCompactUrl: `${proto}://${host}/ontology.json`,
    constants: world.constants,
    primer: [
      'Welcome, courier.',
      'You walk on a green wireframe planet of radius ' + world.constants.PLANET_RADIUS + ' m.',
      'Read GET /ontology.json for the full rules.',
      'Send Actions as JSON over the websocket. Expect 20 Hz Events back.',
      'Goal: pick up packets from sender citizens, deliver to receiver citizens.',
      'You may only carry one packet at a time.',
    ].join('\n'),
  });
});

app.get('/health', (req, res) => res.json({ ok: true, tick: world.tick, players: world.couriers.size }));

// Static fallback — serve built client if present.
app.use(express.static(DIST, { fallthrough: true }));
app.get('/', async (req, res, next) => {
  try {
    const html = await readFile(path.join(DIST, 'index.html'), 'utf8');
    res.type('html').send(html);
  } catch (e) {
    res.type('html').send(`<!doctype html><meta charset=utf-8><title>Matrix Messenger</title>
<pre style="color:#0f6;background:#000;padding:2em;font-family:ui-monospace">
&gt; MATRIX MESSENGER

server up on :${PORT}
ontology: /ontology.jsonld /ontology.json
agent bootstrap: POST /agent/bootstrap {"name":"…"}
client: run \`npm run client:dev\` separately during development,
        or \`npm run build\` to produce dist/.
</pre>`);
  }
});

const server = http.createServer(app);
const wssHuman = new WebSocketServer({ noServer: true });
const wssAgent = new WebSocketServer({ noServer: true });

server.on('upgrade', (req, socket, head) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  if (url.pathname === '/ws') {
    wssHuman.handleUpgrade(req, socket, head, ws => attach(ws, 'human', null));
  } else if (url.pathname === '/agent') {
    const tok = url.searchParams.get('token');
    const meta = tok && agentTokens.get(tok);
    if (!meta) { socket.destroy(); return; }
    wssAgent.handleUpgrade(req, socket, head, ws => attach(ws, 'agent', meta));
  } else {
    socket.destroy();
  }
});

function attach(ws, kind, agentMeta) {
  const id = agentMeta?.id || ('human_' + randomBytes(4).toString('hex'));
  const name = agentMeta?.name || null;
  world.addCourier({ id, kind, name });

  // hello message with snapshot + ontology pointer
  send(ws, {
    type: 'hello',
    you: id,
    constants: world.constants,
    snapshot: world.snapshot(),
    ontology: { jsonld: '/ontology.jsonld', json: '/ontology.json' },
  });

  const unsub = world.subscribe((events, snapshot) => {
    if (ws.readyState !== ws.OPEN) return;
    if (events.length > 0) send(ws, { type: 'events', events });
    send(ws, { type: 'state', tick: snapshot.tick, couriers: snapshot.couriers, packets: snapshot.packets });
  });

  ws.on('message', (raw) => {
    let msg;
    try { msg = JSON.parse(raw.toString()); }
    catch (e) { return send(ws, { type: 'error', error: 'bad_json' }); }
    if (msg && typeof msg === 'object' && typeof msg.type === 'string') {
      const r = world.applyAction(id, msg);
      send(ws, { type: 'ack', request: msg.type, result: r });
    }
  });

  ws.on('close', () => { unsub(); world.removeCourier(id); });
  ws.on('error', () => {});
}

function send(ws, obj) {
  try { ws.send(JSON.stringify(obj)); } catch (e) {}
}

server.listen(PORT, () => {
  console.log(`> MATRIX MESSENGER listening on :${PORT}`);
  console.log(`  human ws:   ws://localhost:${PORT}/ws`);
  console.log(`  agent ws:   ws://localhost:${PORT}/agent (POST /agent/bootstrap first)`);
  console.log(`  ontology:   http://localhost:${PORT}/ontology.jsonld`);
});
