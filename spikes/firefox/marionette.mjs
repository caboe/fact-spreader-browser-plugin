import net from "node:net";

export class MarionetteClient {
  constructor({ port = 2828, host = "127.0.0.1" } = {}) {
    this.port = port;
    this.host = host;
    this.sock = null;
    this.buf = Buffer.alloc(0);
    this.nextId = 0;
    this.pending = new Map();
    this.hello = null;
  }

  connect(timeoutMs = 60000) {
    const started = Date.now();
    return new Promise((resolve, reject) => {
      let finished = false;
      const attempt = () => {
        if (finished) return;
        const sock = net.createConnection({ host: this.host, port: this.port });
        this.sock = sock;
        this.buf = Buffer.alloc(0);
        let settled = false;
        const fail = (err) => {
          if (settled) return;
          settled = true;
          if (this.sock === sock) this.sock = null;
          try { sock.destroy(); } catch (e) { /* ignore */ }
          if (Date.now() - started > timeoutMs) {
            finished = true;
            reject(err);
          } else {
            setTimeout(attempt, 500);
          }
        };
        sock.on("error", fail);
        sock.on("data", (chunk) => {
          if (this.sock !== sock) return;
          this.buf = Buffer.concat([this.buf, chunk]);
          try {
            this._drain();
          } catch (e) {
            fail(e);
            return;
          }
          if (this.hello && !settled) {
            settled = true;
            finished = true;
            resolve(this.hello);
          }
        });
        sock.on("close", () => {
          if (this.sock !== sock) return;
          this.sock = null;
          if (settled) {
            for (const [, p] of this.pending) p.reject(new Error("marionette socket closed"));
            this.pending.clear();
          } else {
            fail(new Error("marionette socket closed before hello"));
          }
        });
      };
      attempt();
    });
  }

  _drain() {
    for (;;) {
      const colon = this.buf.indexOf(58);
      if (colon === -1) return;
      const lenStr = this.buf.subarray(0, colon).toString("ascii");
      const len = Number(lenStr);
      if (!Number.isFinite(len)) throw new Error("bad marionette frame length: " + lenStr);
      const start = colon + 1;
      if (this.buf.length < start + len) return;
      const json = this.buf.subarray(start, start + len).toString("utf8");
      this.buf = this.buf.subarray(start + len);
      let msg;
      try {
        msg = JSON.parse(json);
      } catch (e) {
        continue;
      }
      if (!Array.isArray(msg)) {
        this.hello = msg;
        continue;
      }
      const [, id, err, result] = msg;
      const p = this.pending.get(id);
      if (!p) continue;
      this.pending.delete(id);
      if (err) p.reject(new Error((err.error || "error") + ": " + (err.message || JSON.stringify(err))));
      else p.resolve(result);
    }
  }

  send(name, params = {}, timeoutMs = 120000) {
    if (!this.sock || this.sock.destroyed) return Promise.reject(new Error("marionette not connected"));
    const id = ++this.nextId;
    const payload = JSON.stringify([0, id, name, params]);
    const frame = Buffer.byteLength(payload, "utf8") + ":" + payload;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error("marionette timeout for " + name));
      }, timeoutMs);
      this.pending.set(id, {
        resolve: (v) => { clearTimeout(timer); resolve(v); },
        reject: (e) => { clearTimeout(timer); reject(e); },
      });
      this.sock.write(frame);
    });
  }

  close() {
    const sock = this.sock;
    this.sock = null;
    try { if (sock) sock.destroy(); } catch (e) { /* ignore */ }
  }
}
