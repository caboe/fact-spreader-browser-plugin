#!/usr/bin/env node
// Fake SSE provider for the Fact Spreader Phase-0 spike S4 (service worker lifetime).
// Localhost only, no credentials, no external network.
//
// Modes (query param "mode"):
//   sse            - OpenAI-style text/event-stream with a deterministic chunk schedule
//   noresponse     - request accepted, NO response at all (no status line, no headers)
//   headersnobody  - 200 + SSE headers, then no body bytes ever
//
// Every request is logged as JSON lines (--log) with timestamps so that
// server-side send times can be compared with worker-side receive times.

'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');

const argv = process.argv.slice(2);
function arg(name, def) {
  const i = argv.indexOf(name);
  return i >= 0 && i + 1 < argv.length ? argv[i + 1] : def;
}
const PORT = Number(arg('--port', '8791'));
const LOG_PATH = arg('--log', path.join(__dirname, 'server-log.jsonl'));

function slog(obj) {
  try {
    fs.appendFileSync(LOG_PATH, JSON.stringify(Object.assign({ at: Date.now() }, obj)) + '\n');
  } catch (e) { /* ignore */ }
}

function ssePayload(index, content, finishReason) {
  return {
    id: 'chatcmpl-spike-' + index,
    object: 'chat.completion.chunk',
    created: Math.floor(Date.now() / 1000),
    model: 'spike-fake-model',
    spike_chunk: index,
    choices: [
      {
        index: 0,
        delta: { content: content },
        finish_reason: finishReason === undefined ? null : finishReason,
      },
    ],
  };
}

// Deterministic chunk schedule. Fast burst right at connection start, then one
// chunk plus two fast follow-up chunks every gapSec seconds, so the longest pause
// between writes is ~gapSec. With longGapSec > 0 the second gap is stretched once.
function buildSchedule(opts) {
  const gapSec = opts.gapSec || 20;
  const totalSec = opts.totalSec || 110;
  const longGapSec = opts.longGapSec || 0;
  const longGapSlot = opts.longGapSlot === undefined ? 1 : opts.longGapSlot;
  const times = [];
  times.push(50, 150, 250);
  let t = 0;
  let slot = 0;
  let usedLong = false;
  for (;;) {
    t += gapSec * 1000;
    if (longGapSec > 0 && !usedLong && slot === longGapSlot) {
      t += (longGapSec - gapSec) * 1000;
      usedLong = true;
    }
    if (t >= totalSec * 1000) break;
    times.push(t, t + 100, t + 250);
    slot += 1;
  }
  const items = times.map(function (at, i) {
    return { at: at, index: i, finish: null };
  });
  const lastTop = times.length ? times[times.length - 1] : 0;
  const finalAt = Math.max(totalSec * 1000, lastTop + 1000);
  items.push({ at: finalAt, index: items.length, finish: 'stop' });
  return { items: items, endAt: finalAt + 200 };
}

function corsHeaders() {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': '*',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
  };
}

const server = http.createServer(function (req, res) {
  const url = new URL(req.url, 'http://127.0.0.1');
  const mode = url.searchParams.get('mode') || 'sse';
  const rid = url.searchParams.get('rid') || 'unknown';
  const startedAt = Date.now();
  let aborted = false;
  let responseEnded = false;
  let chunkIndex = 0;

  function logEvent(event, extra) {
    slog(Object.assign({ event: event, rid: rid, mode: mode, sinceRequestMs: Date.now() - startedAt }, extra || {}));
  }

  // Deliberately NOT req.on('close'): on modern Node the IncomingMessage emits
  // 'close' as soon as the request body has been consumed, which would look like
  // a client abort. Only the response/socket close is a reliable abort signal.
  res.on('close', function () {
    if (res.writableFinished) {
      logEvent('responseClosed', { chunksSent: chunkIndex, normal: true });
      return;
    }
    if (aborted) return;
    aborted = true;
    logEvent('clientClosed', { chunksSent: chunkIndex, responseEnded: responseEnded });
  });
  req.on('error', function (e) { logEvent('requestError', { message: String(e && e.message) }); });
  res.on('error', function (e) { logEvent('responseError', { message: String(e && e.message) }); });

  if (req.method === 'OPTIONS') {
    res.writeHead(204, corsHeaders());
    res.end();
    return;
  }

  const bodyChunks = [];
  req.on('data', function (c) { bodyChunks.push(c); });
  req.on('end', function () {
    const body = Buffer.concat(bodyChunks).toString("utf8");
    logEvent('request', { url: req.url, bodyBytes: body.length });

    if (req.socket) {
      req.socket.setNoDelay(true);
      req.socket.setKeepAlive(true, 15000);
    }

    if (mode === 'noresponse') {
      // Never write anything: no status line, no headers. Hold the socket open.
      // A client-side abort shows up as clientClosed above.
      return;
    }

    const headers = Object.assign(
      {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      },
      corsHeaders()
    );
    res.writeHead(200, headers);
    if (res.flushHeaders) res.flushHeaders();
    logEvent('headersSent', {});

    if (mode === 'headersnobody') {
      // Headers are out, body never arrives.
      return;
    }

    const schedule = buildSchedule({
      gapSec: Number(url.searchParams.get('gapSec') || 20),
      totalSec: Number(url.searchParams.get('totalSec') || 110),
      longGapSec: Number(url.searchParams.get('longGapSec') || 0),
    });
    const t0 = Date.now();
    const timers = [];
    let ended = false;

    function writeChunk(item) {
      if (ended || aborted) return;
      const payload = ssePayload(item.index, "chunk-" + item.index + " ", item.finish);
      let frame = 'data: ' + JSON.stringify(payload) + '\n\n';
      if (item.finish) frame += 'data: [DONE]\n\n';
      const ok = res.write(frame);
      chunkIndex += 1;
      logEvent('chunkSent', { chunkIndex: item.index, finish: item.finish, sinceResponseMs: Date.now() - t0, writeReturned: ok });
    }

    for (const item of schedule.items) {
      timers.push(setTimeout(function () { writeChunk(item); }, Math.max(0, item.at)));
    }
    timers.push(
      setTimeout(function () {
        if (ended || aborted) return;
        ended = true;
        responseEnded = true;
        res.end();
        logEvent('responseEnd', { chunksSent: chunkIndex });
      }, schedule.endAt)
    );

    res.on('close', function () { for (const t of timers) clearTimeout(t); });
  });
});

server.requestTimeout = 0;
server.headersTimeout = 0;
server.keepAliveTimeout = 0;
server.timeout = 0;

server.on('clientError', function (err, socket) {
  slog({ event: 'clientError', message: String(err && err.message) });
  try { socket.destroy(); } catch (e) { /* ignore */ }
});

server.listen(PORT, '127.0.0.1', function () {
  slog({ event: 'serverStarted', port: PORT });
  process.stdout.write('spike fake provider listening on http://127.0.0.1:' + PORT + ' (log: ' + LOG_PATH + ')\n');
});

process.on('SIGTERM', function () { slog({ event: 'serverStopped' }); process.exit(0); });
process.on('SIGINT', function () { slog({ event: 'serverStopped' }); process.exit(0); });
