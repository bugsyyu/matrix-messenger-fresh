// Three.js scene: wireframe planet, courier silhouettes, packet octahedra,
// post-processing (bloom + chromatic aberration + scanlines), glitch flash.
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass }     from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass }from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass }     from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass }     from 'three/examples/jsm/postprocessing/OutputPass.js';

const GREEN_BRIGHT = new THREE.Color('#88ffaa');
const GREEN_MID    = new THREE.Color('#00ff66');
const GREEN_DIM    = new THREE.Color('#005522');
const HOT          = new THREE.Color('#c0ffc0');

const ROLE_ALPHA = 'ACDEFKMNOSXYZBGH'; // single-letter glyphs for floating labels
const ROLE_LETTER = {
  chef: 'C', diver: 'D', fox: 'F', owl: 'O', scout: 'S',
  musician: 'M', caveman: 'V', alien: '@', boss: 'B', mountainman: 'X',
  office_worker: 'W', factory_worker: 'K', old_woman: 'L', young_lady: 'Y',
  scientist: 'E', kid: 'I',
};

export class Scene {
  constructor(mountEl, ontology) {
    this.mountEl = mountEl;
    this.ontology = ontology;
    this.constants = (ontology && ontology.runtime) || {
      PLANET_RADIUS: 30, GRAVITY: 9.81, PICKUP_RANGE: 1.8, DELIVER_RANGE: 2.0,
    };

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#000');
    this.scene.fog = new THREE.Fog('#000', 30, 120);

    this.camera = new THREE.PerspectiveCamera(60, 1, 0.1, 500);
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    mountEl.appendChild(this.renderer.domElement);

    this._composer = new EffectComposer(this.renderer);
    this._composer.addPass(new RenderPass(this.scene, this.camera));
    this._bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.95, 0.7, 0.18);
    this._composer.addPass(this._bloom);
    this._glitch = new ShaderPass(makeGlitchShader());
    this._composer.addPass(this._glitch);
    this._composer.addPass(new OutputPass());

    this._buildPlanet();
    this._buildStars();
    this._buildLights();

    this.couriers = new Map(); // id -> {group, label, body}
    this.packets  = new Map(); // id -> {group, glow}
    this.citizens = new Map(); // id -> {group, label}

    this.player = {
      yaw: 0,
      pitch: -0.2,
      myId: null,
    };

    this._clock = new THREE.Clock();
    this._glitchUntil = 0;
    this._muted = false;
    this._audio = makeAudio();

    window.addEventListener('resize', () => this.resize());
    this.resize();
  }

  _buildPlanet() {
    const R = this.constants.PLANET_RADIUS;
    // double sphere: solid black inside + wireframe outside for that vector-screen look
    const solid = new THREE.Mesh(
      new THREE.SphereGeometry(R, 48, 32),
      new THREE.MeshBasicMaterial({ color: '#001100', polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 })
    );
    this.scene.add(solid);

    const wire = new THREE.Mesh(
      new THREE.SphereGeometry(R + 0.02, 32, 20),
      new THREE.MeshBasicMaterial({ color: GREEN_MID, wireframe: true, transparent: true, opacity: 0.7 })
    );
    this.scene.add(wire);

    // latitude/longitude grid emphasis lines
    const lines = new THREE.LineSegments(
      new THREE.WireframeGeometry(new THREE.SphereGeometry(R + 0.04, 12, 8)),
      new THREE.LineBasicMaterial({ color: HOT, transparent: true, opacity: 0.35 })
    );
    this.scene.add(lines);

    // glow halo
    const halo = new THREE.Mesh(
      new THREE.SphereGeometry(R * 1.06, 32, 16),
      new THREE.ShaderMaterial({
        transparent: true, side: THREE.BackSide, depthWrite: false,
        uniforms: {},
        vertexShader: `
          varying vec3 vN;
          void main() { vN = normalize(normalMatrix * normal);
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }
        `,
        fragmentShader: `
          varying vec3 vN;
          void main() {
            float rim = pow(1.0 - abs(vN.z), 3.0);
            gl_FragColor = vec4(0.0, 1.0, 0.4, rim * 0.55);
          }
        `,
      })
    );
    this.scene.add(halo);
    this._planet = { R, solid, wire, lines, halo };
  }

  _buildStars() {
    const N = 1500;
    const g = new THREE.BufferGeometry();
    const p = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) {
      const u = Math.random(), v = Math.random();
      const t = 2 * Math.PI * u, ph = Math.acos(2 * v - 1);
      const r = 300 + Math.random() * 100;
      p[i*3+0] = r * Math.sin(ph) * Math.cos(t);
      p[i*3+1] = r * Math.cos(ph);
      p[i*3+2] = r * Math.sin(ph) * Math.sin(t);
    }
    g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    const m = new THREE.PointsMaterial({ color: '#33ff88', size: 1.5, sizeAttenuation: false });
    this.scene.add(new THREE.Points(g, m));
  }

  _buildLights() {
    this.scene.add(new THREE.AmbientLight('#003311', 0.6));
    const d = new THREE.DirectionalLight('#88ffaa', 0.7);
    d.position.set(50, 80, 30);
    this.scene.add(d);
  }

  setConstants(c) { Object.assign(this.constants, c || {}); }

  applySnapshot(snap) {
    if (!snap) return;
    for (const c of snap.citizens || []) this._upsertCitizen(c);
    for (const c of snap.couriers || []) this._upsertCourier(c);
    for (const p of snap.packets  || []) this._upsertPacket(p);
  }

  applyState(msg) {
    const seenC = new Set(), seenP = new Set();
    for (const c of msg.couriers || []) { this._upsertCourier(c); seenC.add(c.id); }
    for (const p of msg.packets  || []) { this._upsertPacket(p);  seenP.add(p.id);  }
    for (const id of [...this.couriers.keys()]) if (!seenC.has(id)) this._removeCourier(id);
    for (const id of [...this.packets.keys()])  if (!seenP.has(id))  this._removePacket(id);
  }

  _upsertCitizen(c) {
    let e = this.citizens.get(c.id);
    if (!e) {
      const group = new THREE.Group();
      const body = this._humanoid(GREEN_DIM, true);
      group.add(body);
      const label = makeSpriteLabel(ROLE_LETTER[c.role] || '?', 0.8);
      label.position.y = 2.2;
      group.add(label);
      this.scene.add(group);
      e = { group, body, label, isCitizen: true };
      this.citizens.set(c.id, e);
    }
    placeOnSurface(e.group, c.position, this._planet.R);
    e.group.userData.role = c.role;
  }

  _upsertCourier(c) {
    let e = this.couriers.get(c.id);
    if (!e) {
      const group = new THREE.Group();
      const isMe = (c.id === this.player.myId);
      const body = this._humanoid(isMe ? HOT : GREEN_MID, false);
      group.add(body);
      const label = makeSpriteLabel(c.kind === 'agent' ? '◇' : '●', 0.6, isMe ? '#c0ffc0' : '#00ff66');
      label.position.y = 2.4;
      group.add(label);
      this.scene.add(group);
      e = { group, body, label, kind: c.kind, name: c.name };
      this.couriers.set(c.id, e);
    }
    placeOnSurface(e.group, c.position, this._planet.R);
    e.group.userData.heading = c.heading;
    e.group.userData.carrying = c.carrying;
    // orient: facing direction in tangent plane (yaw around local up)
    const up = new THREE.Vector3(...c.position).normalize();
    const east = new THREE.Vector3(Math.abs(up.y) > 0.9 ? 1 : 0, Math.abs(up.y) > 0.9 ? 0 : 1, 0)
      .cross(up).normalize();
    const north = up.clone().cross(east);
    const fwd = north.clone().multiplyScalar(Math.cos(c.heading))
      .add(east.clone().multiplyScalar(Math.sin(c.heading)));
    e.group.lookAt(e.group.position.clone().add(fwd));
    e.group.userData.up = up;
  }

  _upsertPacket(p) {
    let e = this.packets.get(p.id);
    if (!e) {
      const group = new THREE.Group();
      const geo = new THREE.OctahedronGeometry(0.45, 0);
      const mat = new THREE.MeshBasicMaterial({ color: HOT, wireframe: true });
      const mesh = new THREE.Mesh(geo, mat);
      group.add(mesh);
      const glow = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.6, 0),
        new THREE.MeshBasicMaterial({ color: GREEN_MID, transparent: true, opacity: 0.25 })
      );
      group.add(glow);
      const label = makeSpriteLabel('PKT', 0.4, '#c0ffc0');
      label.position.y = 1.0;
      group.add(label);
      this.scene.add(group);
      e = { group, mesh, glow, label, state: p.state };
      this.packets.set(p.id, e);
    }
    e.state = p.state;
    e.group.userData.state = p.state;
    e.group.visible = (p.state !== 'delivered'); // hide after delivery
    e.group.position.set(p.position[0], p.position[1], p.position[2]);
    // glow brightens for awaiting_pickup
    e.glow.material.opacity = (p.state === 'awaiting_pickup') ? 0.45 : 0.15;
  }

  _removeCourier(id) {
    const e = this.couriers.get(id); if (!e) return;
    this.scene.remove(e.group);
    this.couriers.delete(id);
  }
  _removePacket(id) {
    const e = this.packets.get(id); if (!e) return;
    this.scene.remove(e.group);
    this.packets.delete(id);
  }

  _humanoid(color, isCitizen) {
    // Low-poly stick figure: cylinder torso + head sphere + 2 leg cylinders + 2 arm cyl.
    const g = new THREE.Group();
    const mat = new THREE.MeshBasicMaterial({ color, wireframe: true });
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.32, 8, 6), mat);
    head.position.y = 1.65;
    g.add(head);
    const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.32, 0.9, 6), mat);
    torso.position.y = 1.05;
    g.add(torso);
    const legGeo = new THREE.CylinderGeometry(0.12, 0.10, 0.8, 5);
    const lL = new THREE.Mesh(legGeo, mat); lL.position.set(-0.16, 0.4, 0); g.add(lL);
    const lR = new THREE.Mesh(legGeo, mat); lR.position.set( 0.16, 0.4, 0); g.add(lR);
    const armGeo = new THREE.CylinderGeometry(0.08, 0.08, 0.7, 4);
    const aL = new THREE.Mesh(armGeo, mat); aL.position.set(-0.42, 1.1, 0); aL.rotation.z =  0.25; g.add(aL);
    const aR = new THREE.Mesh(armGeo, mat); aR.position.set( 0.42, 1.1, 0); aR.rotation.z = -0.25; g.add(aR);
    g.userData.parts = { head, torso, lL, lR, aL, aR };
    return g;
  }

  setMyId(id) { this.player.myId = id; }

  iAmCarrying() {
    if (!this.player.myId) return false;
    const me = this.couriers.get(this.player.myId);
    return !!(me && me.group.userData.carrying);
  }

  nearestPickablePacket() {
    if (!this.player.myId) return null;
    const me = this.couriers.get(this.player.myId);
    if (!me) return null;
    let best = null, bestD = Infinity;
    const R = (this.constants.PICKUP_RANGE || 1.8);
    for (const [id, e] of this.packets) {
      if (e.state !== 'awaiting_pickup') continue;
      const d = me.group.position.distanceTo(e.group.position);
      if (d < bestD && d <= R + 0.5) { bestD = d; best = { id, dist: d }; }
    }
    return best;
  }

  flashGlitch() {
    this._glitchUntil = performance.now() + 350;
    if (!this._muted) this._audio.glitch();
  }

  toggleMute() { this._muted = !this._muted; }

  resize() {
    const w = this.mountEl.clientWidth  || window.innerWidth;
    const h = this.mountEl.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h, false);
    this._composer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  start() {
    let last = performance.now();
    const loop = () => {
      const now = performance.now();
      const dt = Math.min(0.05, (now - last) / 1000); last = now;
      this._tickAnim(dt);
      this._updateCamera();
      this._glitch.uniforms.uActive.value = (now < this._glitchUntil) ? 1 : 0;
      this._glitch.uniforms.uTime.value = now * 0.001;
      this._composer.render();
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }

  _tickAnim(dt) {
    // bob packet meshes + spin
    for (const e of this.packets.values()) {
      e.mesh.rotation.x += dt * 1.5;
      e.mesh.rotation.y += dt * 1.1;
      const s = 1 + 0.15 * Math.sin(performance.now() * 0.005);
      e.glow.scale.setScalar(s);
    }
    // gentle walk-cycle for couriers that have velocity (approximate by yaw change?)
    // Skip — keep minimal. Could be a polish-pass enhancement.
  }

  _updateCamera() {
    const me = this.player.myId ? this.couriers.get(this.player.myId) : null;
    if (!me) {
      // free orbit if not connected yet
      const t = performance.now() * 0.0001;
      this.camera.position.set(Math.cos(t) * 80, 40, Math.sin(t) * 80);
      this.camera.lookAt(0, 0, 0);
      return;
    }
    const up = me.group.userData.up || me.group.position.clone().normalize();
    const yaw = this.player.yaw;
    const east  = (Math.abs(up.y) > 0.9 ? new THREE.Vector3(1,0,0) : new THREE.Vector3(0,1,0)).cross(up).normalize();
    const north = up.clone().cross(east);
    const fwd = north.clone().multiplyScalar(Math.cos(yaw)).add(east.clone().multiplyScalar(Math.sin(yaw)));
    const back = fwd.clone().multiplyScalar(-1);
    const camOffset = back.multiplyScalar(6).add(up.clone().multiplyScalar(3 + this.player.pitch * 2));
    const target = me.group.position.clone().add(up.clone().multiplyScalar(1.6));
    const camPos = me.group.position.clone().add(camOffset).add(up.clone().multiplyScalar(0.8));
    this.camera.position.lerp(camPos, 0.18);
    this.camera.up.copy(up);
    this.camera.lookAt(target);
  }
}

// -- helpers ---------------------------------------------------------------

function placeOnSurface(group, position, R) {
  const [x, y, z] = position;
  group.position.set(x, y, z);
  const up = group.position.clone().normalize();
  // align local Y to up
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), up);
  group.quaternion.copy(q);
}

function makeSpriteLabel(text, scale = 1, fg = '#88ffaa') {
  const c = document.createElement('canvas');
  const size = 128;
  c.width = size; c.height = size;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, size, size);
  ctx.fillStyle = fg;
  ctx.font = 'bold 64px ui-monospace, monospace';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.shadowColor = fg; ctx.shadowBlur = 16;
  ctx.fillText(text, size / 2, size / 2);
  const tex = new THREE.CanvasTexture(c);
  tex.minFilter = THREE.LinearFilter;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true }));
  sp.scale.set(2 * scale, 2 * scale, 1);
  return sp;
}

function makeGlitchShader() {
  return {
    uniforms: {
      tDiffuse: { value: null },
      uTime:    { value: 0 },
      uActive:  { value: 0 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }
    `,
    fragmentShader: `
      uniform sampler2D tDiffuse;
      uniform float uTime;
      uniform float uActive;
      varying vec2 vUv;
      float rand(vec2 c){ return fract(sin(dot(c, vec2(12.9898,78.233))) * 43758.5453); }
      void main() {
        vec2 uv = vUv;
        // subtle chromatic aberration always on
        float ca = 0.0012;
        vec3 col;
        col.r = texture2D(tDiffuse, uv + vec2(ca, 0.0)).r;
        col.g = texture2D(tDiffuse, uv).g;
        col.b = texture2D(tDiffuse, uv - vec2(ca, 0.0)).b;
        // scanline boost
        col *= 0.92 + 0.08 * sin(uv.y * 1200.0);
        if (uActive > 0.5) {
          float shake = (rand(vec2(floor(uv.y * 80.0), uTime)) - 0.5) * 0.04;
          col.r = texture2D(tDiffuse, uv + vec2(shake, 0.0)).r;
          col.b = texture2D(tDiffuse, uv - vec2(shake, 0.0)).b;
          col += vec3(0.0, rand(uv * uTime) * 0.5, 0.0);
        }
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  };
}

function makeAudio() {
  let ctx = null;
  function ensure() {
    if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
    return ctx;
  }
  return {
    glitch() {
      const a = ensure();
      const t = a.currentTime;
      const o = a.createOscillator(); const g = a.createGain();
      o.type = 'square'; o.frequency.setValueAtTime(880, t);
      o.frequency.exponentialRampToValueAtTime(220, t + 0.15);
      g.gain.setValueAtTime(0.04, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
      o.connect(g).connect(a.destination);
      o.start(t); o.stop(t + 0.2);
    },
  };
}
