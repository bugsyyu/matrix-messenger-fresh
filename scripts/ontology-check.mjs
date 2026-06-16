#!/usr/bin/env node
// Verifies the served ontology is well-formed and consistent with the running
// server. Run after `npm start` (or `npm run dev`).
//
//   HOST=http://localhost:5174 node scripts/ontology-check.mjs
import assert from 'node:assert/strict';

const HOST = process.env.HOST || 'http://localhost:15174';

function ok(label) { console.log('  ✓', label); }
function section(name) { console.log('•', name); }

const required = {
  entities: ['Planet', 'Courier', 'Citizen', 'Packet'],
  laws:     ['Spherical gravity', 'Pickup range', 'Delivery range', 'One packet at a time'],
  actions:  ['Move', 'Jump', 'Pickup', 'Deliver', 'Drop'],
  events:   ['CourierJoined', 'CourierLeft', 'MissionAssigned', 'Delivered', 'State'],
};

(async () => {
  section('GET /ontology.jsonld');
  const jsonld = await (await fetch(HOST + '/ontology.jsonld')).json();
  assert.ok(jsonld['@context'], 'has @context');
  assert.ok(Array.isArray(jsonld['@graph']), 'has @graph');
  ok('JSON-LD root well-formed');

  section('GET /ontology.json');
  const compact = await (await fetch(HOST + '/ontology.json')).json();
  for (const key of Object.keys(required)) {
    for (const name of required[key]) {
      const found = compact[key].some(n => n.name === name);
      assert.ok(found, `${key} contains "${name}"`);
    }
    ok(`${key}: all required entries present (${required[key].length})`);
  }

  section('runtime constants are exposed');
  for (const c of ['PLANET_RADIUS','GRAVITY','SPEED_WALK','SPEED_JUMP','PICKUP_RANGE','DELIVER_RANGE','TICK_HZ']) {
    assert.ok(c in compact.runtime, c);
  }
  ok('runtime constants: ' + Object.keys(compact.runtime).join(', '));

  section('GET /health');
  const h = await (await fetch(HOST + '/health')).json();
  assert.ok(h.ok, '/health ok');
  ok('server alive, tick=' + h.tick);

  section('POST /agent/bootstrap');
  const cred = await (await fetch(HOST + '/agent/bootstrap', {
    method: 'POST', headers: {'content-type':'application/json'},
    body: JSON.stringify({ name: 'validator' }),
  })).json();
  for (const f of ['id','name','token','wsUrl','ontologyUrl','constants','primer']) {
    assert.ok(cred[f] !== undefined, 'bootstrap returns ' + f);
  }
  ok('bootstrap → ' + cred.id);

  console.log('\nontology check: OK');
})().catch(e => { console.error('ontology check FAIL:', e.message); process.exit(1); });
