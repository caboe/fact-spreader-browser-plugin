// Phase 0 spike (Fact Spreader): how long does the extension service worker survive
// during a long SSE stream, and does a heartbeat keep it alive?
//
// Plain JS, no build step. Everything observable lives in chrome.storage.session so
// that the runner can read results at the end of a run without waking the worker.

'use strict';

// Re-evaluated on every worker (re)start: a new value in the log proves a restart.
const WORKER_INSTANCE_ID =
  'sw-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
const WORKER_STARTED_AT = Date.now();

const LOG_KEY = 'spikeLog';
const RUN_KEY = 'spikeRun';
const TEXT_KEY = 'spikeText';
const HEARTBEAT_MS = 20000;

let log = [];
let current = null;

async function loadLog() {
  try {
    const got = await chrome.storage.session.get(LOG_KEY);
    if (Array.isArray(got[LOG_KEY])) return got[LOG_KEY];
  } catch (e) {
    // ignore: first start
  }
  return [];
}

const logReady = (async function () {
  log = await loadLog();
})();

// Serialized so that no log entry can be lost by two interleaved read-modify-writes.
let writeChain = Promise.resolve();

function appendLog(entry) {
  writeChain = writeChain
    .then(async function () {
      await logReady;
      const at = entry && entry.at ? entry.at : Date.now();
      const stored = Object.assign(
        {
          at: at,
          workerInstanceId: WORKER_INSTANCE_ID,
          sinceWorkerStartMs: at - WORKER_STARTED_AT,
        },
        entry
      );
      stored.at = at;
      log.push(stored);
      await chrome.storage.session.set({ [LOG_KEY]: log });
      return stored;
    })
    .catch(function (e) {
      // never let logging break the run
      console.error("appendLog failed: " + String((e && e.message) || e));
    });
  return writeChain;
}

function writeRunState() {
  if (!current) return Promise.resolve();
  return chrome.storage.session.set({
    [RUN_KEY]: current.record,
    [TEXT_KEY]: current.text,
  });
}

// Written on every worker (re)start, before anything else happens.
appendLog({ event: "workerStart", startedAt: WORKER_STARTED_AT });

// Worker-side error capture (Playwright's Worker object exposes no console events).
self.addEventListener("error", function (e) {
  appendLog({
    event: "workerError",
    message: String(e && e.message),
    source: String((e && e.filename) || ""),
    line: e && e.lineno,
  });
});
self.addEventListener("unhandledrejection", function (e) {
  const reason = e && e.reason;
  appendLog({
    event: "unhandledRejection",
    message: String((reason && (reason.message || reason)) || reason),
  });
});

function heartbeat() {
  if (!current) return Promise.resolve();
  const at = Date.now();
  current.record.heartbeatAt = at;
  current.record.chunkCount = current.chunkCount;
  current.record.state = "streaming";
  return chrome.storage.session
    .set({ [RUN_KEY]: current.record })
    .then(function () {
      return appendLog({
        event: "heartbeat",
        at: at,
        runId: current.runId,
        variant: current.variant,
        chunkCount: current.chunkCount,
        getCount: current.getCount,
      });
    })
    .catch(function (e) {
      console.error("heartbeat failed: " + String((e && e.message) || e));
    });
}

function handleFrame(block, receivedAt, run) {
  const lines = block.split("\n");
  for (const line of lines) {
    if (line.indexOf('data:') !== 0) continue;
    const data = line.slice(5).trim();
    if (!data) continue;
    if (data === '[DONE]') {
      run.doneSeen = true;
      run.doneAt = receivedAt;
      appendLog({ event: "doneMarker", at: receivedAt, runId: run.runId, variant: run.variant });
      continue;
    }
    let payload = null;
    try {
      payload = JSON.parse(data);
    } catch (e) {
      appendLog({ event: "parseError", at: receivedAt, runId: run.runId, variant: run.variant, raw: data.slice(0, 120) });
      continue;
    }
    const delta = payload && payload.choices && payload.choices[0] && payload.choices[0].delta && payload.choices[0].delta.content;
    const chunkIndex = payload && typeof payload.spike_chunk === "number" ? payload.spike_chunk : null;
    if (delta) {
      run.chunkCount += 1;
      run.text += delta;
    }
    run.lastChunkAt = receivedAt;
    // One storage write per chunk: this is the "partial text every <=250 ms" simplification.
    appendLog({
      event: "chunk",
      at: receivedAt,
      runId: run.runId,
      variant: run.variant,
      chunkIndex: chunkIndex,
      chunkCount: run.chunkCount,
      bytes: run.text.length,
    }).then(function () {
      return writeRunState();
    });
  }
}

async function runFetch(run) {
  try {
    await appendLog({ event: "fetchStart", runId: run.runId, variant: run.variant, url: run.url });
    const resp = await fetch(run.url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
      body: JSON.stringify({
        model: "spike-fake-model",
        stream: true,
        messages: [{ role: "user", content: "spike" }],
      }),
      signal: run.ac.signal,
    });
    await appendLog({
      event: "responseHeaders",
      runId: run.runId,
      variant: run.variant,
      status: resp.status,
      contentType: resp.headers.get("content-type"),
    });
    if (!resp.body) {
      await appendLog({ event: "noBody", runId: run.runId, variant: run.variant });
      return;
    }
    const reader = resp.body.getReader();
    const decoder = new TextDecoder();
    let buf = "";
    let bytes = 0;
    for (;;) {
      const step = await reader.read();
      if (step.done) break;
      const receivedAt = Date.now();
      if (step.value) bytes += step.value.length;
      buf += decoder.decode(step.value, { stream: true });
      let sep = buf.indexOf("\n\n");
      while (sep >= 0) {
        const block = buf.slice(0, sep);
        buf = buf.slice(sep + 2);
        handleFrame(block, receivedAt, run);
        sep = buf.indexOf("\n\n");
      }
    }
    await appendLog({
      event: "streamEnd",
      runId: run.runId,
      variant: run.variant,
      chunkCount: run.chunkCount,
      doneSeen: run.doneSeen,
      bytes: bytes,
    });
    if (current && current.runId === run.runId) {
      current.record.state = "done";
      await writeRunState();
    }
  } catch (e) {
    await appendLog({
      event: "fetchError",
      runId: run.runId,
      variant: run.variant,
      name: String((e && e.name) || ""),
      message: String((e && e.message) || e),
      chunkCount: run.chunkCount,
    });
    if (current && current.runId === run.runId) {
      current.record.state = "error";
      current.record.error = String((e && e.message) || e);
      await writeRunState();
    }
  } finally {
    if (current && current.runId === run.runId) {
      if (current.hbTimer) clearInterval(current.hbTimer);
      if (current.getTimer) clearInterval(current.getTimer);
    }
  }
}

async function startRun(msg) {
  const variant = msg.variant || "A";
  const url = msg.url;
  const runId = msg.runId || ("run-" + variant + "-" + Date.now());
  const useHeartbeat = variant === "B" || variant === "C";
  const useGetKeepalive = variant === "C";

  current = {
    runId: runId,
    variant: variant,
    url: url,
    text: "",
    chunkCount: 0,
    doneSeen: false,
    doneAt: null,
    lastChunkAt: null,
    getCount: 0,
    hbTimer: null,
    getTimer: null,
    ac: new AbortController(),
    record: {
      runId: runId,
      variant: variant,
      state: "starting",
      startedAt: Date.now(),
      heartbeatAt: null,
      chunkCount: 0,
      workerInstanceId: WORKER_INSTANCE_ID,
    },
  };

  await appendLog({
    event: "runStart",
    runId: runId,
    variant: variant,
    url: url,
    heartbeatMs: useHeartbeat ? HEARTBEAT_MS : 0,
    getKeepalive: useGetKeepalive,
  });

  if (variant === "idle") {
    // Control variant: nothing but the writes above happens.
    current.record.state = "idle-control";
    await writeRunState();
    return { ok: true, runId: runId, variant: variant, workerInstanceId: WORKER_INSTANCE_ID, startedAt: current.record.startedAt };
  }

  if (useHeartbeat) {
    current.hbTimer = setInterval(function () { heartbeat(); }, HEARTBEAT_MS);
  }
  if (useGetKeepalive) {
    current.getTimer = setInterval(function () {
      if (!current) return;
      current.getCount += 1;
      chrome.storage.session.get(RUN_KEY).catch(function () {});
    }, HEARTBEAT_MS);
  }

  // Not awaited: the stream outlives the message port.
  runFetch(current);

  return { ok: true, runId: runId, variant: variant, workerInstanceId: WORKER_INSTANCE_ID, startedAt: current.record.startedAt };
}

chrome.runtime.onMessage.addListener(function (msg, sender, sendResponse) {
  if (msg && msg.type === "startRun") {
    startRun(msg).then(
      function (r) { sendResponse(r); },
      function (e) { sendResponse({ ok: false, error: String((e && e.message) || e) }); }
    );
    return true;
  }
  if (msg && msg.type === "ping") {
    sendResponse({ ok: true, workerInstanceId: WORKER_INSTANCE_ID, startedAt: WORKER_STARTED_AT });
    return false;
  }
  return false;
});
