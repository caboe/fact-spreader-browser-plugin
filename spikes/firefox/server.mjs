import http from "node:http";
import fs from "node:fs";
import zlib from "node:zlib";

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const td = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(zlib.crc32(td) >>> 0, 0);
  return Buffer.concat([len, td, crc]);
}

export function makePng(w = 64, h = 64) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  let p = 0;
  for (let y = 0; y < h; y++) {
    raw[p++] = 0;
    for (let x = 0; x < w; x++) {
      raw[p++] = (x * 4) % 256;
      raw[p++] = (y * 4) % 256;
      raw[p++] = 128;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", zlib.deflateSync(raw)),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const safeJson = (s) => { try { return JSON.parse(s); } catch { return null; } };

export function startServer({ port = 8731, host = "127.0.0.1", rawPath, plan }) {
  const state = { results: [], sseLog: [], startedAt: new Date().toISOString(), port, host, plan };
  const flush = () => {
    try {
      fs.writeFileSync(rawPath, JSON.stringify({ server: { host, port, startedAt: state.startedAt }, plan, results: state.results, sseLog: state.sseLog }, null, 2));
    } catch (e) { console.log("[srv] raw write failed: " + e.message); }
  };
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, "http://" + host + ":" + port);
    console.log("[srv] req " + req.method + " " + url.pathname + (url.search || ""));
    if (req.method === "POST" && url.pathname === "/result") {
      let size = 0; const parts = [];
      req.on("data", (c) => { size += c.length; if (size < 8 * 1024 * 1024) parts.push(c); });
      req.on("end", () => {
        const body = Buffer.concat(parts).toString("utf8");
        const parsed = safeJson(body);
        const entry = { seq: state.results.length + 1, receivedAt: new Date().toISOString(), receivedAtMs: Date.now(), kind: parsed && parsed.kind || null, at: parsed && parsed.at || null, payload: parsed && parsed.payload !== undefined ? parsed.payload : parsed };
        state.results.push(entry);
        flush();
        console.log("[srv] result #" + entry.seq + " kind=" + entry.kind);
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ ok: true, seq: entry.seq }));
      });
      return;
    }
    if (req.method === "GET" && url.pathname === "/plan") {
      res.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" });
      res.end(JSON.stringify(plan));
      return;
    }
    if (req.method === "GET" && url.pathname === "/png") {
      const b = makePng();
      res.writeHead(200, { "content-type": "image/png", "content-length": String(b.length), "cache-control": "no-store" });
      res.end(b);
      return;
    }
    if (req.method === "GET" && url.pathname === "/sse") {
      const runId = url.searchParams.get("run") || "unknown";
      const chunks = Number(url.searchParams.get("chunks") || 6);
      const interval = Number(url.searchParams.get("interval") || 20000);
      res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache", connection: "keep-alive" });
      if (res.socket) res.socket.setNoDelay(true);
      res.write(": stream-start\n\n");
      const t0 = Date.now();
      const log = { run: runId, chunks, intervalMs: interval, openedAt: new Date(t0).toISOString(), sent: [], clientGone: false, closedAt: null, doneAt: null };
      state.sseLog.push(log);
      res.on("close", () => { log.clientGone = true; log.closedAt = new Date().toISOString(); flush(); });
      for (let i = 1; i <= chunks; i++) {
        if (log.clientGone) break;
        const sentAt = Date.now();
        res.write("data: " + JSON.stringify({ seq: i, run: runId, sentAt, text: "chunk-" + i }) + "\n\n");
        log.sent.push({ seq: i, sentAt: new Date(sentAt).toISOString(), sentAtMs: sentAt, sinceStartMs: sentAt - t0 });
        if (i < chunks) await sleep(interval);
      }
      if (!log.clientGone) {
        const sentAt = Date.now();
        res.write("event: done\ndata: " + JSON.stringify({ done: true, sentAt, totalChunks: chunks }) + "\n\n");
        log.doneAt = new Date(sentAt).toISOString();
      }
      flush();
      res.end();
      return;
    }
    res.writeHead(404, { "content-type": "text/plain" });
    res.end("not found");
  });
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => {
      console.log("[srv] listening on " + host + ":" + port + " raw=" + rawPath);
      resolve({
        server,
        state,
        close: () =>
          new Promise((r) => {
            try { if (server.closeAllConnections) server.closeAllConnections(); } catch (e) { /* ignore */ }
            server.close(() => r());
            setTimeout(r, 3000);
          }),
        flush,
      });
    });
  });
}
