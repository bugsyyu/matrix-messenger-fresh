// Simple WebSocket client with auto-reconnect and JSON parse.
export class Net {
  constructor() {
    this.ws = null;
    this.onHello  = () => {};
    this.onState  = () => {};
    this.onEvents = () => {};
    this.onAck    = () => {};
    this.onClose  = () => {};
    this.queue = [];
    this.retryMs = 800;
  }

  connect(path) {
    this.path = path;
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const url = `${proto}://${location.host}${path}`;
    this.ws = new WebSocket(url);
    this.ws.onopen = () => {
      this.retryMs = 800;
      while (this.queue.length && this.ws.readyState === WebSocket.OPEN) {
        this.ws.send(this.queue.shift());
      }
    };
    this.ws.onmessage = (e) => {
      let m;
      try { m = JSON.parse(e.data); } catch (_) { return; }
      if (m.type === 'hello')       this.onHello(m);
      else if (m.type === 'state')  this.onState(m);
      else if (m.type === 'events') this.onEvents(m.events);
      else if (m.type === 'ack')    this.onAck(m);
    };
    this.ws.onclose = () => {
      this.onClose();
      setTimeout(() => this.connect(this.path), this.retryMs);
      this.retryMs = Math.min(this.retryMs * 1.5, 8000);
    };
    this.ws.onerror = () => { try { this.ws.close(); } catch (_) {} };
  }

  send(obj) {
    const raw = JSON.stringify(obj);
    if (this.ws && this.ws.readyState === WebSocket.OPEN) this.ws.send(raw);
    else this.queue.push(raw);
  }
}
