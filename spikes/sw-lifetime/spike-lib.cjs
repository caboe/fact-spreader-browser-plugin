'use strict';
// Shared helpers for the SW-lifetime spike runners (Playwright runner + raw CDP runner).

const fs = require('fs');
const path = require('path');

const HERE = __dirname;
const EXT_DIR = path.join(HERE, 'extension');
const RESULTS_DIR = path.join(HERE, 'results');
const PROFILES_DIR = path.join(HERE, '.profiles');
const SERVER_LOG = path.join(HERE, 'server-log.jsonl');
const PLAYWRIGHT_DIR = '/Users/caboe/project/browser-fact/work/node_modules/playwright';

const VARIANTS = {
  idle: {
    note: "validity control: startRun only, no fetch, no timers",
    fetch: false,
    durationSec: 45,
  },
  A: {
    note: "SSE stream, storage write per chunk, NO heartbeat",
    fetch: true,
    server: { mode: "sse", totalSec: 110, gapSec: 20 },
    durationSec: 112,
  },
  B: {
    note: "SSE stream + heartbeat (chrome.storage.session.set) every 20 s",
    fetch: true,
    server: { mode: "sse", totalSec: 110, gapSec: 20 },
    durationSec: 112,
  },
  C: {
    note: "B + chrome.storage.session.get every 20 s",
    fetch: true,
    server: { mode: "sse", totalSec: 110, gapSec: 20 },
    durationSec: 112,
  },
  E: {
    note: "beyond brief: SSE stream with a single 60 s gap, NO heartbeat",
    fetch: true,
    server: { mode: "sse", totalSec: 150, gapSec: 20, longGapSec: 60 },
    durationSec: 152,
  },
  S1: {
    note: "fetch stays open, server never responds at all (30 s)",
    fetch: true,
    server: { mode: "noresponse" },
    durationSec: 35,
  },
  S3: {
    note: "fetch stays open, SSE headers sent, body never arrives (30 s)",
    fetch: true,
    server: { mode: "headersnobody" },
    durationSec: 35,
  },
  S2: {
    note: "fetch stays open, server never responds at all (300 s)",
    fetch: true,
    server: { mode: "noresponse" },
    durationSec: 305,
  },
  lang: {
    note: "S10: --lang flag vs chrome.i18n.getUILanguage()",
    fetch: false,
    noRun: true,
    durationSec: 2,
  },
};

function parseArgs(argv) {
  function arg(name, def) {
    const i = argv.indexOf(name);
    return i >= 0 && i + 1 < argv.length ? argv[i + 1] : def;
  }
  const name = arg('--variant', 'A');
  const spec = VARIANTS[name];
  if (!spec) {
    throw new Error('unknown variant: ' + name + ' (known: ' + Object.keys(VARIANTS).join(', ') + ')');
  }
  const lang = arg('--lang', null);
  const port = Number(arg('--port', '8791'));
  const durationSec = Number(arg('--durationSec', String(spec.durationSec)));
  const serverSpec = Object.assign({}, spec.server || {});
  for (const key of ['totalSec', 'gapSec', 'longGapSec']) {
    const v = arg('--' + key, null);
    if (v !== null) serverSpec[key] = Number(v);
  }
  const tag = name + (lang ? "-lang-" + lang : "");
  const runId = "run-" + tag + "-" + Date.now();
  return {
    name: name,
    spec: spec,
    lang: lang,
    port: port,
    durationSec: durationSec,
    serverSpec: serverSpec,
    tag: tag,
    runId: runId,
  };
}

function buildStartUrl(port, serverSpec, runId) {
  const params = new URLSearchParams();
  params.set('mode', serverSpec.mode || 'sse');
  params.set('rid', runId);
  if (serverSpec.totalSec) params.set('totalSec', String(serverSpec.totalSec));
  if (serverSpec.gapSec) params.set('gapSec', String(serverSpec.gapSec));
  if (serverSpec.longGapSec) params.set('longGapSec', String(serverSpec.longGapSec));
  return 'http://127.0.0.1:' + port + '/v1/chat/completions?' + params.toString();
}

function readServerLog(rid) {
  if (!fs.existsSync(SERVER_LOG)) return [];
  const lines = fs.readFileSync(SERVER_LOG, 'utf8').split('\n');
  const out = [];
  for (const line of lines) {
    if (!line.trim()) continue;
    try {
      const obj = JSON.parse(line);
      if (!rid || obj.rid === rid) out.push(obj);
    } catch (e) {
      /* ignore unparsable line */
    }
  }
  return out;
}

function iso(at) {
  return at ? new Date(at).toISOString() : null;
}

function short(at) {
  return at ? new Date(at).toISOString().slice(11, 23) : null;
}

// Fills result.summary / result.log / result.runRecord / result.serverLines.
function analyze(result, session, extra) {
  const log = session && Array.isArray(session.spikeLog) ? session.spikeLog : [];
  const readPageOpenedAt = extra.readPageOpenedAt;
  const workerStarts = log
    .filter(function (e) { return e.event === 'workerStart'; })
    .map(function (e) {
      return { at: e.at, iso: iso(e.at), workerInstanceId: e.workerInstanceId };
    });
  const before = workerStarts.filter(function (w) { return w.at < readPageOpenedAt; });
  const after = workerStarts.filter(function (w) { return w.at >= readPageOpenedAt; });
  const chunks = log.filter(function (e) { return e.event === 'chunk'; });
  const heartbeats = log.filter(function (e) { return e.event === 'heartbeat'; });
  const runStarts = log.filter(function (e) { return e.event === 'runStart'; });
  const streamEnds = log.filter(function (e) { return e.event === 'streamEnd'; });
  const fetchErrors = log.filter(function (e) { return e.event === 'fetchError'; });
  const workerErrors = log.filter(function (e) {
    return e.event === 'workerError' || e.event === 'unhandledRejection' || e.event === 'parseError';
  });
  const serverLines = readServerLog(result.runId);
  const sentChunks = serverLines.filter(function (l) { return l.event === 'chunkSent'; });
  const closedEvents = serverLines.filter(function (l) {
    return l.event === 'clientClosed' || l.event === 'responseClosed';
  });
  const serverRequest = serverLines.filter(function (l) { return l.event === 'request'; })[0] || null;
  const receivedIdx = chunks
    .map(function (c) { return c.chunkIndex; })
    .filter(function (i) { return typeof i === 'number'; });
  const sentIdx = sentChunks.map(function (c) { return c.chunkIndex; });
  const missing = sentIdx.filter(function (i) { return receivedIdx.indexOf(i) < 0; });
  const tb = (result.timeline && (result.timeline.startAckAt || result.timeline.pageClosedAt)) || null;

  const summary = {
    workerStartCount: workerStarts.length,
    workerStarts: workerStarts,
    readPageOpenedAt: readPageOpenedAt,
    // Only restarts inside the run window count: opening the read page at the end
    // wakes the worker again and appends another workerStart entry.
    workerStartsBeforeRead: before,
    workerStartsAfterRead: after,
    restartDuringRun: before.length > 1,
    workerInstanceIdAtStart: result.startResponse ? result.startResponse.workerInstanceId : null,
    workerInstanceIdsInWindow: before.map(function (w) { return w.workerInstanceId; }),
    chunksSentByServer: sentIdx.length,
    chunksReceivedByWorker: receivedIdx.length,
    missingChunkIndices: missing,
    chunkSendTimes: sentChunks.map(function (c) { return c.at; }),
    chunkReceiveTimes: chunks.map(function (c) { return c.at; }),
    heartbeatCount: heartbeats.length,
    heartbeatAts: heartbeats.map(function (h) { return h.at; }),
    streamEndSeen: streamEnds.length > 0,
    streamEndAt: streamEnds.length ? streamEnds[0].at : null,
    fetchError: fetchErrors.length ? fetchErrors[0] : null,
    workerErrors: workerErrors,
    logEntryCount: log.length,
    lastLogAt: log.length ? log[log.length - 1].at : null,
    runStartAt: runStarts.length ? runStarts[0].at : null,
    serverRequestAt: serverRequest ? serverRequest.at : null,
    serverCloseEvents: closedEvents,
    serverClientAborted: closedEvents.some(function (l) { return l.event === "clientClosed"; }),
    externalSwCountEvents: (extra.pollEvents || []).filter(function (e) { return e.type === "swCount"; }),
    externalExtPageEvents: (extra.pollEvents || []).filter(function (e) { return e.type === "extPages"; }),
    externalServiceWorkerEvents: extra.swEvents || [],
    maxExtensionPagesDuringWindow: extra.maxExtPages === undefined ? null : extra.maxExtPages,
    finalSwCountBeforeRead: extra.finalSwCount,
    finalSwUrls: extra.finalSwUrls,
    readAt: extra.readAt,
    workerAliveAtRead: extra.finalSwCount > 0,
    workerDiedDuringWindow: extra.maxSwCount > 0 && extra.finalSwCount === 0,
  };
  if (tb && summary.runStartAt) summary.runStartMinusStartAckMs = summary.runStartAt - tb;
  if (summary.runStartAt && summary.lastLogAt) summary.lastActivityAfterRunStartMs = summary.lastLogAt - summary.runStartAt;

  result.summary = summary;
  result.log = log;
  result.runRecord = (session && session.spikeRun) || null;
  result.textLength = session && typeof session.spikeText === "string" ? session.spikeText.length : null;
  result.serverLines = serverLines;
  result.pollEvents = extra.pollEvents || [];
  return summary;
}

function printResult(result, spec) {
  const s = result.summary;
  const lines = [];
  lines.push("=== variant " + result.tag + " (" + spec.note + ") ===");
  lines.push("  runner: " + (result.runner || "?") + "; launch: " + JSON.stringify(result.launch));
  lines.push("  chromium: " + result.userAgent);
  lines.push("  startResponse: " + JSON.stringify(result.startResponse));
  lines.push("  workerStartCount: " + s.workerStartCount + " -> " + JSON.stringify(s.workerStarts));
  lines.push("  workerStarts in run window: " + JSON.stringify(s.workerStartsBeforeRead));
  lines.push("  workerStarts after read page: " + JSON.stringify(s.workerStartsAfterRead));
  lines.push("  restartDuringRun: " + s.restartDuringRun + "; workerDiedDuringWindow: " + s.workerDiedDuringWindow + "; workerAliveAtRead: " + s.workerAliveAtRead);
  lines.push("  chunks sent by server: " + s.chunksSentByServer + "; received by worker: " + s.chunksReceivedByWorker + "; missing: " + JSON.stringify(s.missingChunkIndices));
  lines.push("  chunk send times: " + JSON.stringify(s.chunkSendTimes.map(short)));
  lines.push("  chunk receive times: " + JSON.stringify(s.chunkReceiveTimes.map(short)));
  lines.push("  heartbeats: " + s.heartbeatCount + " at " + JSON.stringify(s.heartbeatAts.map(short)));
  lines.push("  streamEnd: " + s.streamEndSeen + (s.streamEndSeen ? " at " + iso(s.streamEndAt) : "") + "; fetchError: " + JSON.stringify(s.fetchError));
  lines.push("  workerErrors: " + JSON.stringify(s.workerErrors));
  lines.push("  lastLogAt: " + iso(s.lastLogAt) + "; readAt: " + iso(s.readAt));
  lines.push("  external sw count events: " + JSON.stringify(s.externalSwCountEvents));
  lines.push("  external ext page events: " + JSON.stringify(s.externalExtPageEvents));
  lines.push("  external serviceworker events: " + JSON.stringify(s.externalServiceWorkerEvents));
  lines.push("  maxExtensionPagesDuringWindow: " + s.maxExtensionPagesDuringWindow);
  lines.push("  finalSwCountBeforeRead: " + s.finalSwCountBeforeRead + " urls=" + JSON.stringify(s.finalSwUrls));
  lines.push("  server close events: " + JSON.stringify(s.serverCloseEvents));
  lines.push("  pagesAfterStart: " + JSON.stringify(result.pagesAfterStart) + "; pagesAtEnd: " + JSON.stringify(result.pagesAtEnd));
  lines.push("  uiLanguage page/worker: " + JSON.stringify(result.pageInitial) + " / " + JSON.stringify(result.workerInitial));
  lines.push("  uiLanguage page2/workerFinal: " + JSON.stringify(result.pageFinal) + " / " + JSON.stringify(result.workerFinal));
  lines.push("  textLength: " + result.textLength + "; logEntries: " + s.logEntryCount);
  lines.push("  results file: results/" + result.tag + ".json");
  console.log(lines.join('\n'));
}

function writeResult(tag, result) {
  fs.mkdirSync(RESULTS_DIR, { recursive: true });
  const file = path.join(RESULTS_DIR, tag + '.json');
  fs.writeFileSync(file, JSON.stringify(result, null, 2));
  return file;
}

function ensureDirs() {
  fs.mkdirSync(RESULTS_DIR, { recursive: true });
  fs.mkdirSync(PROFILES_DIR, { recursive: true });
}

module.exports = {
  HERE: HERE,
  EXT_DIR: EXT_DIR,
  RESULTS_DIR: RESULTS_DIR,
  PROFILES_DIR: PROFILES_DIR,
  SERVER_LOG: SERVER_LOG,
  PLAYWRIGHT_DIR: PLAYWRIGHT_DIR,
  VARIANTS: VARIANTS,
  parseArgs: parseArgs,
  buildStartUrl: buildStartUrl,
  readServerLog: readServerLog,
  iso: iso,
  short: short,
  analyze: analyze,
  printResult: printResult,
  writeResult: writeResult,
  ensureDirs: ensureDirs,
};
