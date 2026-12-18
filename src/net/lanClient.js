/**
 * Lightweight WebSocket 1v1 room client for Online / LAN PvP mode.
 * Falls back gracefully when server isn't running so 1v1 vs AI always works standalone.
 */
export class LANClient {
  constructor() {
    this.ws = null;
    this.connected = false;
    this.roomCode = null;
    this.role = null; // 'alpha' | 'bravo'
    this.handlers = {};
  }

  on(event, fn) {
    this.handlers[event] = fn;
  }

  _emit(event, data) {
    if (this.handlers[event]) this.handlers[event](data);
  }

  connect(roomCode, wsUrl = null) {
    this.disconnect();
    const code = (roomCode || 'DUEL').toUpperCase().slice(0, 6);
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = wsUrl || `${proto}//${window.location.host}/ws`;

    return new Promise((resolve, reject) => {
      try {
        const ws = new WebSocket(url);
        this.ws = ws;
        const timeout = setTimeout(() => {
          if (!this.connected) {
            ws.close();
            reject(new Error('LAN server unreachable (run `npm run server` for 2-player LAN PvP)'));
          }
        }, 2500);

        ws.onopen = () => {
          clearTimeout(timeout);
          this.connected = true;
          this.roomCode = code;
          ws.send(JSON.stringify({ type: 'join', room: code }));
        };

        ws.onmessage = (ev) => {
          let msg;
          try {
            msg = JSON.parse(ev.data);
          } catch {
            return;
          }
          if (msg.type === 'joined') {
            this.role = msg.role;
            resolve(msg);
          }
          this._emit(msg.type, msg);
        };

        ws.onerror = () => {
          clearTimeout(timeout);
          reject(new Error('WebSocket connection failed. Start LAN server with `npm run server`.'));
        };

        ws.onclose = () => {
          this.connected = false;
          this._emit('disconnect', {});
        };
      } catch (err) {
        reject(err);
      }
    });
  }

  send(payload) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload));
    }
  }

  disconnect() {
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
    this.connected = false;
    this.roomCode = null;
    this.role = null;
  }
}
