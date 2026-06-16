// HUD state mirror — terminal style overlays.
const ROLE_LABEL = {
  chef: 'CHEF', diver: 'DIVER', fox: 'FOX', owl: 'OWL', scout: 'SCOUT',
  musician: 'MUSICIAN', caveman: 'CAVEMAN', alien: 'ALIEN', boss: 'BOSS',
  mountainman: 'MTN-MAN', office_worker: 'OFFICE-WORKER',
  factory_worker: 'FACTORY-WORKER', old_woman: 'OLD-WOMAN',
  young_lady: 'YOUNG-LADY', scientist: 'SCIENTIST', kid: 'KID',
};

export class HUD {
  constructor() {
    this.elId      = document.getElementById('hud-id');
    this.elTick    = document.getElementById('hud-tick');
    this.elScore   = document.getElementById('hud-score');
    this.elMission = document.getElementById('hud-mission');
    this.elLog     = document.getElementById('hud-log');
    this.myId      = null;
    this.score     = 0;
    this._lines    = [];
  }
  setMyId(id) {
    this.myId = id;
    this.elId.textContent = 'CONN: ' + id;
  }
  tick(t) { this.elTick.textContent = 'TICK ' + t; }
  setScore(n) { this.score = n; this.elScore.textContent = 'DELIVERED ' + n; }
  setMission(ev) {
    const fromRole = (ev.sender   && ROLE_LABEL[ev.sender.role])   || (ev.sender   && ev.sender.role)   || '???';
    const toRole   = (ev.receiver && ROLE_LABEL[ev.receiver.role]) || (ev.receiver && ev.receiver.role) || '???';
    const kind = (ev.packet && ev.packet.kind || '?').toUpperCase();
    this.elMission.textContent =
      `&gt; NEW PACKET ${ev.packet.id}\n${kind}  →  FROM ${fromRole}  TO ${toRole}`;
    this.elMission.classList.remove('empty');
  }
  log(line, cls = '') {
    this._lines.push({ line, cls });
    if (this._lines.length > 10) this._lines.shift();
    this.elLog.innerHTML = this._lines
      .map(l => `<div class="line ${l.cls}">${escapeHtml(l.line)}</div>`)
      .join('');
  }
}

function escapeHtml(s) {
  return String(s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
