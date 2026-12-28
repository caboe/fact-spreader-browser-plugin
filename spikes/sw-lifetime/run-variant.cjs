#!/usr/bin/env node
'use strict';
// Runner for the SW-lifetime spike. Launches Chromium (Playwright, persistent context)
// with the spike extension, starts a run from an extension page, closes the page
// immediately and lets the variant run with no extension page open.
//
// Requires: Playwright that matches the installed browser rev, resolved by absolute
// path from ../work/node_modules (read-only use).

const fs = require('fs');
const path = require('path');
const { chromium } = require('/Users/caboe/project/browser-fact/work/node_modules/playwright');

const HERE = __dirname;
const EXT_DIR = path.join(HERE, 'extension');
const RESULTS_DIR = path.join(HERE, 'results');
const PROFILES_DIR = path.join(HERE, '.profiles');
const SERVER_LOG = path.join(HERE, 'server-log.jsonl');

const argv = process.argv.slice(2);
function arg(name, def) {
  const i = argv.indexOf(name);
  return i >= 0 && i + 1 < argv.length ? argv[i + 1] : def;
}
function flag(name) {
  return argv.indexOf(name) >= 0;
}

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

function readServerLog(rid) {
  if (!fs.existsSync(SERVER_LOG)) return [];
  const lines = fs.readFileSync(SERVER_LOG, "utf8").split("\n");
  const out = [];
  for (const line of lines) {
    if (!line.trim()) continue;
    try {
      const obj = JSON.parse(line);
      if (!rid || obj.rid === rid) out.push(obj);
    } catch (e) {
      /* ignore */
    }
  }
  return out;
}

function iso(at) {
  return at ? new Date(at).toISOString() : null;
}

async function main() {
  const name = arg('--variant', 'A');
  const spec = VARIANTS[name];
  if (!spec) {
    throw new Error('unknown variant: ' + name);
  }
  const lang = arg('--lang', null);
  const port = Number(arg('--port', '8791'));
  const headless = flag("--headless");
  const durationSec = Number(arg('--durationSec', String(spec.durationSec)));
  const serverSpec = Object.assign({}, spec.server || {});
  if (arg('--totalSec')) serverSpec.totalSec = Number(arg('--totalSec'));
  if (arg('--gapSec')) serverSpec.gapSec = Number(arg('--gapSec'));
  if (arg('--longGapSec')) serverSpec.longGapSec = Number(arg('--longGapSec'));
  const tag = name + (lang ? "-lang-" + lang : "");
  const runId = "run-" + tag + "-" + Date.now();

  fs.mkdirSync(RESULTS_DIR, { recursive: true });
  fs.mkdirSync(PROFILES_DIR, { recursive: true });
  const userDataDir = path.join(PROFILES_DIR, tag + '-' + Date.now());
  fs.mkdirSync(userDataDir, { recursive: true });

  const args = [
    '--disable-extensions-except=' + EXT_DIR,
    '--load-extension=' + EXT_DIR,
  ];
  if (lang) args.push('--lang=' + lang);

  const launchOpts = headless
    ? { channel: "chromium", headless: true, args: args }
    : { headless: false, args: args };

  const result = {
    variant: name,
    tag: tag,
    note: spec.note,
    runId: runId,
    durationSec: durationSec,
    serverSpec: serverSpec,
    launch: {
      headless: headless,
      channel: headless ? "chromium" : null,
      lang: lang,
      args: args,
      userDataDir: userDataDir,
      playwrightVersion: require("/Users/caboe/project/browser-fact/work/node_modules/playwright/package.json").version,
    },
  };

  const launchedAt = Date.now();
  const context = await chromium.launchPersistentContext(userDataDir, launchOpts);
  result.timeline = { launchedAt: launchedAt, launchedAtIso: iso(launchedAt) };

  const swEvents = [];
  context.on("serviceworker", function (sw) {
    swEvents.push({ at: Date.now(), type: "serviceworker-event", url: sw.url() });
  });

  let sw = context.serviceWorkers()[0];
  if (!sw) {
    try {
      sw = await context.waitForEvent("serviceworker", { timeout: 30000 });
    } catch (e) {
      sw = null;
    }
  }
  if (!sw) {
    result.failure = "no service worker appeared within 30 s (extension did not load?)";
    result.swEvents = swEvents;
    fs.writeFileSync(path.join(RESULTS_DIR, tag + '.json'), JSON.stringify(result, null, 2));
    await context.close();
    console.log("FAILED " + tag + ": " + result.failure);
    process.exitCode = 2;
    return;
  }

  const extensionId = new URL(sw.url()).host;
  result.extensionId = extensionId;
  result.timeline.swFirstSeenAt = Date.now();

  const pollEvents = [];
  let lastSwCount = context.serviceWorkers().length;
  let lastPages = context.pages().map(function (p) { return p.url(); });
  const pollTimer = setInterval(function () {
    const now = Date.now();
    const curSws = context.serviceWorkers();
    if (curSws.length !== lastSwCount) {
      pollEvents.push({
        at: now,
        type: "swCount",
        from: lastSwCount,
        to: curSws.length,
        urls: curSws.map(function (s) { return s.url(); }),
      });
      lastSwCount = curSws.length;
    }
    const pageUrls = context.pages().map(function (p) { return p.url(); });
    if (JSON.stringify(pageUrls) !== JSON.stringify(lastPages)) {
      pollEvents.push({ at: now, type: "pages", urls: pageUrls });
      lastPages = pageUrls;
    }
  }, 500);

  // --- start the run from an extension page, then close it immediately ---
  const page = await context.newPage();
  await page.goto("chrome-extension://" + extensionId + "/popup.html");
  result.userAgent = await page.evaluate(function () { return navigator.userAgent; });
  result.pageInitial = await page.evaluate(function () {
    return {
      uiLanguage: chrome.i18n.getUILanguage(),
      navigatorLanguage: navigator.language,
      languages: navigator.languages,
      extensionVersion: chrome.runtime.getManifest().version,
    };
  });
  try {
    result.workerInitial = await sw.evaluate(function () {
      return {
        uiLanguage: chrome.i18n.getUILanguage(),
        navigatorLanguage: navigator.language,
      };
    });
  } catch (e) {
    result.workerInitialError = String((e && e.message) || e);
  }

  let startResponse = null;
  let startUrl = null;
  if (!spec.noRun) {
    if (spec.fetch) {
      const params = new URLSearchParams();
      params.set("mode", serverSpec.mode);
      params.set("rid", runId);
      if (serverSpec.totalSec) params.set("totalSec", String(serverSpec.totalSec));
      if (serverSpec.gapSec) params.set("gapSec", String(serverSpec.gapSec));
      if (serverSpec.longGapSec) params.set("longGapSec", String(serverSpec.longGapSec));
      startUrl =
        "http://127.0.0.1:" + port + "/v1/chat/completions?" + params.toString();
    }
    const msg = { type: "startRun", variant: name, runId: runId };
    if (startUrl) msg.url = startUrl;
    result.timeline.startSentAt = Date.now();
    startResponse = await page.evaluate(function (m) {
      return chrome.runtime.sendMessage(m);
    }, msg);
    result.timeline.startAckAt = Date.now();
    result.startUrl = startUrl;
    result.startResponse = startResponse;
  }

  const pageClosedAt = Date.now();
  await page.close();
  result.timeline.pageClosedAt = pageClosedAt;
  result.pagesAfterStart = context.pages().map(function (p) { return p.url(); });

  // --- let it run with no extension page open ---
  await new Promise(function (resolve) {
    setTimeout(resolve, durationSec * 1000);
  });

  const readAt = Date.now();
  const swsBeforeRead = context.serviceWorkers();
  const finalSwUrls = swsBeforeRead.map(function (s) { return s.url(); });
  const finalSwCount = swsBeforeRead.length;
  let workerFinal = null;
  if (swsBeforeRead[0]) {
    try {
      workerFinal = await swsBeforeRead[0].evaluate(function () {
        return {
          uiLanguage: chrome.i18n.getUILanguage(),
          navigatorLanguage: navigator.language,
        };
      });
    } catch (e) {
      result.workerFinalError = String((e && e.message) || e);
    }
  }

  const page2 = await context.newPage();
  const readPageOpenedAt = Date.now();
  await page2.goto("chrome-extension://" + extensionId + "/popup.html");
  const session = await page2.evaluate(function () {
    return chrome.storage.session.get(null);
  });
  result.pageFinal = await page2.evaluate(function () {
    return {
      uiLanguage: chrome.i18n.getUILanguage(),
      navigatorLanguage: navigator.language,
      languages: navigator.languages,
    };
  });
  result.pagesAtEnd = context.pages().map(function (p) { return p.url(); });
  await page2.close();
  clearInterval(pollTimer);
  result.swCountAfterRead = context.serviceWorkers().length;
  await context.close();

  // --- analysis ---
  const log = Array.isArray(session.spikeLog) ? session.spikeLog : [];
  const workerStarts = log
    .filter(function (e) { return e.event === "workerStart"; })
    .map(function (e) { return { at: e.at, iso: iso(e.at), workerInstanceId: e.workerInstanceId }; });
  const chunks = log.filter(function (e) { return e.event === "chunk"; });
  const heartbeats = log.filter(function (e) { return e.event === "heartbeat"; });
  const runStarts = log.filter(function (e) { return e.event === "runStart"; });
  const streamEnds = log.filter(function (e) { return e.event === "streamEnd"; });
  const fetchErrors = log.filter(function (e) { return e.event === "fetchError"; });
  const workerErrors = log.filter(function (e) {
    return e.event === "workerError" || e.event === "unhandledRejection" || e.event === "parseError";
  });
  const serverLines = readServerLog(runId);
  const sentChunks = serverLines.filter(function (l) { return l.event === "chunkSent"; });
  const clientClosed = serverLines.filter(function (l) {
    return l.event === "clientClosed" || l.event === "responseClosed";
  });
  const serverRequest = serverLines.filter(function (l) { return l.event === "request"; })[0] || null;

  const receivedIdx = chunks
    .map(function (c) { return c.chunkIndex; })
    .filter(function (i) { return typeof i === "number"; });
  const sentIdx = sentChunks.map(function (c) { return c.chunkIndex; });
  const missing = sentIdx.filter(function (i) { return receivedIdx.indexOf(i) < 0; });
  const tb = result.timeline.startAckAt || result.timeline.pageClosedAt;

  const summary = {
    workerStartCount: workerStarts.length,
    workerStarts: workerStarts,
    // Only restarts that happened while the run window was open count; opening the
    // read page at the end wakes the worker again and adds a workerStart entry.
    readPageOpenedAt: readPageOpenedAt,
    workerStartsBeforeRead: workerStarts.filter(function (w) { return w.at < readPageOpenedAt; }),
    workerStartsAfterRead: workerStarts.filter(function (w) { return w.at >= readPageOpenedAt; }),
    restartDuringRun: workerStarts.filter(function (w) { return w.at < readPageOpenedAt; }).length > 1,
    chunksSentByServer: sentIdx.length,
    chunksReceivedByWorker: receivedIdx.length,
    missingChunkIndices: missing,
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
    serverClientClosedAt: clientClosed.length ? clientClosed[0].at : null,
    serverClientClosedEvent: clientClosed.length ? clientClosed[0] : null,
    externalSwCountEvents: pollEvents.filter(function (e) { return e.type === "swCount"; }),
    externalServiceWorkerEvents: swEvents,
    finalSwCountBeforeRead: finalSwCount,
    finalSwUrls: finalSwUrls,
    readAt: readAt,
    workerAliveAtRead: finalSwCount > 0,
  };
  result.summary = summary;
  result.log = log;
  result.runRecord = session.spikeRun || null;
  result.textLength = typeof session.spikeText === "string" ? session.spikeText.length : null;
  result.serverLines = serverLines;
  result.pollEvents = pollEvents;
  result.workerInitial = result.workerInitial || null;
  result.workerFinal = workerFinal;

  fs.writeFileSync(path.join(RESULTS_DIR, tag + '.json'), JSON.stringify(result, null, 2));

  // --- human readable output ---
  const lines = [];
  lines.push("=== variant " + tag + " (" + spec.note + ") ===");
  lines.push("  chromium: " + result.userAgent);
  lines.push("  launch: " + JSON.stringify({ headless: headless, channel: headless ? "chromium" : null, lang: lang }));
  lines.push("  startResponse: " + JSON.stringify(startResponse));
  lines.push("  workerStartCount: " + summary.workerStartCount + " -> " + JSON.stringify(workerStarts));
  lines.push("  workerStarts before read (in run window): " + JSON.stringify(summary.workerStartsBeforeRead));
  lines.push("  workerStarts after read (caused by read page): " + JSON.stringify(summary.workerStartsAfterRead));
  lines.push("  restartDuringRun: " + summary.restartDuringRun);
  if (runStarts.length) {
    lines.push("  runStart at " + iso(runStarts[0].at) + " (" + (runStarts[0].at - tb) + " ms rel. startAck)");
  }
  lines.push("  chunks sent by server: " + summary.chunksSentByServer + "; received by worker: " + summary.chunksReceivedByWorker + "; missing: " + JSON.stringify(missing));
  lines.push("  heartbeats: " + summary.heartbeatCount + " at " + JSON.stringify(summary.heartbeatAts.map(function (a) { return new Date(a).toISOString().slice(11, 23); })));
  lines.push("  streamEnd: " + summary.streamEndSeen + (summary.streamEndSeen ? " at " + iso(summary.streamEndAt) : "") + "; fetchError: " + JSON.stringify(summary.fetchError));
  lines.push("  workerErrors: " + JSON.stringify(workerErrors));
  lines.push("  lastLogAt: " + iso(summary.lastLogAt) + "; readAt: " + iso(readAt));
  lines.push("  external sw count events: " + JSON.stringify(summary.externalSwCountEvents));
  lines.push("  external serviceworker events: " + JSON.stringify(swEvents));
  lines.push("  finalSwCountBeforeRead: " + finalSwCount + " urls=" + JSON.stringify(finalSwUrls));
  lines.push("  server clientClosed: " + JSON.stringify(summary.serverClientClosedEvent));
  lines.push("  pagesAfterStart: " + JSON.stringify(result.pagesAfterStart) + "; pagesAtEnd: " + JSON.stringify(result.pagesAtEnd));
  lines.push("  uiLanguage page/worker: " + JSON.stringify(result.pageInitial) + " / " + JSON.stringify(result.workerInitial));
  lines.push("  uiLanguage page2/workerFinal: " + JSON.stringify(result.pageFinal) + " / " + JSON.stringify(result.workerFinal));
  lines.push("  results file: results/" + tag + ".json");
  console.log(lines.join("\n"));
}

main().catch(function (e) {
  console.error("RUNNER ERROR: " + String((e && e.stack) || e));
  process.exitCode = 1;
});
