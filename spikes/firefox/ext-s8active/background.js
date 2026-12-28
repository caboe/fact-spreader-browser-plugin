"use strict";

const BG = {
  id: spikeId("bg"),
  startedAt: Date.now(),
  startedIso: new Date().toISOString(),
  href: typeof location !== "undefined" ? location.href : "n/a",
  isTop: typeof window !== "undefined" ? window.top === window : null,
};
const probeWaiters = new Map();
const s8Snaps = {};
const bgLog = [];
let currentRun = null;

let hasOnSuspend = null;
let hasOnSuspendCanceled = null;
try {
  hasOnSuspend = typeof browser.runtime.onSuspend === "object";
  if (browser.runtime.onSuspend) {
    browser.runtime.onSuspend.addListener(() => {
      spikePost("bg-suspend", { bg: BG, run: currentRun, at: Date.now(), note: "onSuspend fired" });
    });
  }
} catch (e) {
  hasOnSuspend = "error: " + e.message;
}
try {
  hasOnSuspendCanceled = typeof browser.runtime.onSuspendCanceled === "object";
  if (browser.runtime.onSuspendCanceled) {
    browser.runtime.onSuspendCanceled.addListener(() => {
      spikePost("bg-suspend-canceled", { bg: BG, run: currentRun, at: Date.now() });
    });
  }
} catch (e) {
  hasOnSuspendCanceled = "error: " + e.message;
}

async function snapshotWindows() {
  const wins = await browser.windows.getAll({ populate: true });
  return wins.map((w) => ({
    id: w.id,
    type: w.type,
    incognito: w.incognito,
    focused: !!w.focused,
    tabs: (w.tabs || []).map((t) => ({ id: t.id, url: t.url, title: t.title, incognito: t.incognito, active: !!t.active })),
  }));
}

async function closeExtensionTabs() {
  const extUrl = browser.runtime.getURL("");
  const tabs = await browser.tabs.query({});
  const ours = tabs.filter((t) => t.url && t.url.startsWith(extUrl));
  for (const t of ours) {
    try { await browser.tabs.remove(t.id); } catch (e) { /* ignore */ }
  }
  const after = await browser.tabs.query({});
  return {
    closedTabIds: ours.map((t) => t.id),
    remainingExtTabs: after.filter((t) => t.url && t.url.startsWith(extUrl)).length,
    totalTabs: after.length,
  };
}

browser.runtime.onMessage.addListener((msg, sender) => {
  if (!msg || typeof msg !== "object") return undefined;
  if (msg.type === "probe") {
    const waiter = probeWaiters.get(msg.ctx);
    if (waiter) {
      probeWaiters.delete(msg.ctx);
      waiter({
        report: msg.report,
        sender: {
          url: (sender && sender.url) || null,
          tab: sender && sender.tab ? { id: sender.tab.id, url: sender.tab.url, incognito: sender.tab.incognito } : null,
        },
      });
    }
    return undefined;
  }
  if (msg.type === "s8-snap") {
    return snapshotWindows().then((snap) => {
      s8Snaps[msg.label] = snap;
      return true;
    });
  }
  if (msg.type === "page-log") {
    bgLog.push(msg);
    return undefined;
  }
  return undefined;
});

async function openProbe({ ctx, incognito, active = false, timeoutMs = 25000 }) {
  const url =
    browser.runtime.getURL("options.html") +
    "?ctx=" + encodeURIComponent(ctx) +
    "&run=" + encodeURIComponent(currentRun || "") +
    "&t=" + Date.now();
  const info = {
    ctx,
    incognito: !!incognito,
    url,
    error: null,
    windowId: null,
    windowType: null,
    windowIncognito: null,
    tabId: null,
    tabUrl: null,
    tabIncognito: null,
    probeReport: null,
    messageFrom: null,
    timedOut: false,
  };
  const waiter = new Promise((resolve) => {
    const timer = setTimeout(() => {
      if (probeWaiters.has(ctx)) {
        probeWaiters.delete(ctx);
        resolve({ timedOut: true });
      }
    }, timeoutMs);
    probeWaiters.set(ctx, (v) => {
      clearTimeout(timer);
      resolve(v);
    });
  });
  try {
    if (incognito) {
      const w = await browser.windows.create({ incognito: true, url: [url], type: "normal", focused: false });
      info.windowId = w.id;
      info.windowType = w.type;
      info.windowIncognito = w.incognito;
      const t = w.tabs && w.tabs[0];
      if (t) {
        info.tabId = t.id;
        info.tabUrl = t.url;
        info.tabIncognito = t.incognito;
      }
    } else {
      const t = await browser.tabs.create({ url, active: !!active });
      info.tabId = t.id;
      info.tabUrl = t.url;
      info.tabIncognito = t.incognito;
      info.windowId = t.windowId;
      const w = await browser.windows.get(t.windowId);
      info.windowType = w.type;
      info.windowIncognito = w.incognito;
    }
  } catch (e) {
    info.error = String((e && e.message) || e);
  }
  const waited = await waiter;
  if (waited && waited.timedOut) {
    info.timedOut = true;
  } else if (waited) {
    info.probeReport = waited.report || null;
    info.messageFrom = waited.sender || null;
  }
  return info;
}

async function probeImageScaling() {
  const out = { steps: [] };
  try {
    out.hasCreateImageBitmap = typeof createImageBitmap === "function";
    out.hasOffscreenCanvas = typeof OffscreenCanvas === "function";
    if (!out.hasOffscreenCanvas || !out.hasCreateImageBitmap) return out;
    const probeCanvas = new OffscreenCanvas(16, 16);
    const ctx2d = probeCanvas.getContext("2d");
    out.has2dContext = !!ctx2d;
    out.hasConvertToBlob = typeof probeCanvas.convertToBlob === "function";
    out.hasToBlobOnOffscreen = typeof probeCanvas.toBlob;
    out.hasToDataURLOnOffscreen = typeof probeCanvas.toDataURL;
    if (!ctx2d) return out;
    const t0 = Date.now();
    const res = await fetch(SPIKE_SERVER + "/png", { cache: "no-store" });
    out.fetchStatus = res.status;
    const srcBlob = await res.blob();
    out.srcBlob = { size: srcBlob.size, type: srcBlob.type };
    const bmp = await createImageBitmap(srcBlob);
    out.bitmap = { width: bmp.width, height: bmp.height };
    const target = new OffscreenCanvas(32, 24);
    const tctx = target.getContext("2d");
    tctx.drawImage(bmp, 0, 0, 32, 24);
    out.drawn = true;
    const outBlob = await target.convertToBlob({ type: "image/jpeg", quality: 0.85 });
    out.outBlob = { size: outBlob.size, type: outBlob.type, isBlob: outBlob instanceof Blob };
    const jpegBitmap = await createImageBitmap(outBlob);
    out.jpegBitmap = { width: jpegBitmap.width, height: jpegBitmap.height };
    const resized = await createImageBitmap(srcBlob, { resizeWidth: 8, resizeHeight: 8, resizeQuality: "high" });
    out.resizedBitmap = { width: resized.width, height: resized.height };
    try { bmp.close(); jpegBitmap.close(); resized.close(); } catch (e) { out.closeError = String(e); }
    out.ms = Date.now() - t0;
    out.ok = true;
  } catch (e) {
    out.error = String((e && e.message) || e);
  }
  return out;
}

async function stepVersion(plan) {
  const out = {
    bg: BG,
    run: plan.run,
    ua: navigator.userAgent,
    appVersion: navigator.appVersion,
    platform: navigator.platform,
    vendor: navigator.vendor,
    href: location.href,
    isTop: window.top === window,
    hasDocument: typeof document !== "undefined",
    docTitle: typeof document !== "undefined" ? document.title : null,
    hasBrowser: typeof browser !== "undefined",
    hasChrome: typeof chrome !== "undefined",
    apis: {
      indexedDB: typeof indexedDB,
      Blob: typeof Blob,
      fetch: typeof fetch,
      createImageBitmap: typeof createImageBitmap,
      OffscreenCanvas: typeof OffscreenCanvas,
      OffscreenCanvasConvertToBlob: typeof OffscreenCanvas !== "undefined" ? typeof OffscreenCanvas.prototype.convertToBlob : "n/a",
      OffscreenCanvasToBlob: typeof OffscreenCanvas !== "undefined" ? typeof OffscreenCanvas.prototype.toBlob : "n/a",
      storageSession: browser.storage && typeof browser.storage.session,
      storageLocal: browser.storage && typeof browser.storage.local,
      runtimeOnSuspend: hasOnSuspend,
      runtimeOnSuspendCanceled: hasOnSuspendCanceled,
      alarms: typeof browser.alarms,
      runtimeOpenOptionsPage: typeof browser.runtime.openOptionsPage,
      windowsCreate: typeof browser.windows.create,
      extensionIsAllowedIncognitoAccess: typeof browser.extension.isAllowedIncognitoAccess,
    },
    manifest: browser.runtime.getManifest(),
    browserInfo: await browser.runtime.getBrowserInfo(),
    platformInfo: await browser.runtime.getPlatformInfo(),
    incognitoAllowedFromBackground: await browser.extension.isAllowedIncognitoAccess(),
    backgroundLog: bgLog.slice(0, 20),
  };
  out.s7b = await probeImageScaling();
  await spikePost("version", out);
}

async function stepS7(plan) {
  const out = { run: plan.run, bg: BG, margin: null };
  const markerKey = "s7_marker_normal";
  const privateMarkerKey = "s7_marker_private";
  const draftKey = "fs:drafts";
  const mediaId = "media-normal-" + plan.run;
  const privateMediaId = "media-private-" + plan.run;

  out.capabilities = {
    storageSession: typeof browser.storage.session,
    storageSessionGet: typeof browser.storage.session.get,
    indexedDB: typeof indexedDB,
    windowsCreate: typeof browser.windows.create,
  };

  const marker = { id: spikeId("marker"), bg: BG.id, at: Date.now(), ctx: "background-normal" };
  const draft = { "1": { id: "draft-1", text: "normal-draft", at: Date.now(), pageUrl: "about:blank" } };
  try {
    await browser.storage.session.set({ [markerKey]: marker, [draftKey]: draft });
    const readBack = await browser.storage.session.get(null);
    out.normalWrite = {
      sessionKeys: Object.keys(readBack),
      markerSeen: !!readBack[markerKey],
      markerMatches: JSON.stringify(readBack[markerKey]) === JSON.stringify(marker),
      draftSeen: !!readBack[draftKey],
      draftKeys: readBack[draftKey] ? Object.keys(readBack[draftKey]) : null,
    };
  } catch (e) {
    out.normalWrite = { error: String((e && e.message) || e) };
  }

  try {
    const blob = new Blob([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3, 4])], { type: "image/png" });
    await spikeIdbPut({ id: mediaId, tabId: 1, blob, createdAt: Date.now(), note: "normal" });
    const rec = await spikeIdbGet(mediaId);
    out.normalIdb = { record: spikeDescribeRecord(rec), allIds: await spikeIdbGetAllIds() };
  } catch (e) {
    out.normalIdb = { error: String((e && e.message) || e) };
  }

  out.windowsBefore = await snapshotWindows();

  const normalProbe = await openProbe({ ctx: "normal", incognito: false });
  out.normalProbe = normalProbe;
  if (normalProbe.tabId != null) {
    try { await browser.tabs.remove(normalProbe.tabId); } catch (e) { out.normalProbeCloseError = String(e); }
  }

  const privateProbe = await openProbe({ ctx: "private", incognito: true });
  out.privateProbe = privateProbe;

  try {
    const sessionAfter = await browser.storage.session.get(null);
    const ids = await spikeIdbGetAllIds();
    out.crossCheck = {
      sessionKeys: Object.keys(sessionAfter),
      bgSeesPrivateMarker: !!sessionAfter[privateMarkerKey],
      privateMarkerValue: sessionAfter[privateMarkerKey] || null,
      bgSeesNormalMarker: !!sessionAfter[markerKey],
      normalMarkerValue: sessionAfter[markerKey] || null,
      idbIds: ids,
      idbHasPrivate: ids.indexOf(privateMediaId) !== -1,
      idbHasNormal: ids.indexOf(mediaId) !== -1,
      privateRecord: spikeDescribeRecord(await spikeIdbGet(privateMediaId)),
    };
  } catch (e) {
    out.crossCheck = { error: String((e && e.message) || e) };
  }
  out.windowsAfterPrivate = await snapshotWindows();

  if (privateProbe.windowId != null) {
    try {
      await browser.windows.remove(privateProbe.windowId);
      out.privateWindowClosed = true;
    } catch (e) {
      out.privateWindowCloseError = String((e && e.message) || e);
    }
  }
  await sleep(1500);
  try {
    const afterClose = await browser.storage.session.get(null);
    const idsAfterClose = await spikeIdbGetAllIds();
    out.afterClose = {
      sessionKeys: Object.keys(afterClose),
      seesPrivateMarker: !!afterClose[privateMarkerKey],
      privateMarkerValue: afterClose[privateMarkerKey] || null,
      seesNormalMarker: !!afterClose[markerKey],
      idbIds: idsAfterClose,
      idbHasPrivate: idsAfterClose.indexOf(privateMediaId) !== -1,
      idbHasNormal: idsAfterClose.indexOf(mediaId) !== -1,
    };
  } catch (e) {
    out.afterClose = { error: String((e && e.message) || e) };
  }

  out.windowsAtEnd = await snapshotWindows();
  await spikePost("s7", out);
}

function analyzeS8(before, after, caller) {
  const beforeTabIds = new Set();
  for (const w of before) for (const t of w.tabs) beforeTabIds.add(t.id);
  const beforeWinIds = new Set(before.map((w) => w.id));
  const optionsUrl = browser.runtime.getURL("options.html");
  const newTabs = [];
  for (const w of after) {
    for (const t of w.tabs) {
      if (!beforeTabIds.has(t.id)) {
        newTabs.push({ id: t.id, url: t.url, title: t.title, windowId: w.id, windowType: w.type, windowIncognito: w.incognito });
      }
    }
  }
  const newWindows = after.filter((w) => !beforeWinIds.has(w.id)).map((w) => ({ id: w.id, type: w.type, incognito: w.incognito, tabCount: w.tabs.length, tabUrls: w.tabs.map((t) => t.url) }));
  const optionsTabs = newTabs.filter((t) => t.url && t.url.indexOf(optionsUrl) === 0);
  const addonTabs = newTabs.filter((t) => t.url && t.url.indexOf("about:addons") === 0);
  const callerTabId = caller && caller.tabId;
  const callerTab = newTabs.filter((t) => t.id === callerTabId);
  const created = optionsTabs.filter((t) => t.id !== callerTabId);
  const addonTabsOther = addonTabs.filter((t) => t.id !== callerTabId);
  let openedAs = "nothing-detected";
  if (created.length) openedAs = created.some((t) => t.windowType === "popup") ? "own-popup-window" : "own-tab";
  else if (addonTabsOther.length) openedAs = "addons-manager-tab";
  else if (callerTab.length && callerTab[0].url && callerTab[0].url.indexOf("about:addons") === 0) openedAs = "caller-was-addons-tab";
  return {
    newTabs: newTabs.map((t) => ({ id: t.id, url: t.url, title: t.title, windowType: t.windowType, isCaller: t.id === callerTabId })),
    newWindows,
    optionsTabs: optionsTabs.map((t) => ({ id: t.id, url: t.url, windowType: t.windowType, isCaller: t.id === callerTabId })),
    addonTabs: addonTabs.map((t) => ({ id: t.id, url: t.url, isCaller: t.id === callerTabId })),
    openedAs,
    optionsUrl,
    extId: browser.runtime.id,
  };
}

async function stepS8(plan) {
  const out = {
    run: plan.run,
    bg: BG,
    manifestOptionsUi: browser.runtime.getManifest().options_ui || null,
    runtimeOpenOptionsPage: typeof browser.runtime.openOptionsPage,
  };
  out.snapBefore = await snapshotWindows();
  const caller = await openProbe({ ctx: "s8-caller", incognito: false, active: true });
  out.caller = caller;
  await sleep(1800);
  out.snapPreOpen = s8Snaps["pre-open"] || null;
  out.snapAfter = await snapshotWindows();
  out.analysis = analyzeS8(out.snapBefore, out.snapAfter, caller);
  await spikePost("s8", out);
  try {
    await closeExtensionTabs();
  } catch (e) {
    out.cleanupError = String(e);
  }
}

async function stepS4(plan, step) {
  const runId = plan.run + "-s4";
  const intervalMs = step.intervalMs || 20000;
  const chunkCount = step.chunks || 6;
  const out = {
    run: runId,
    bgIdStart: BG.id,
    bgStartedAt: BG.startedAt,
    startedAt: Date.now(),
    startedIso: new Date().toISOString(),
    url: SPIKE_SERVER + "/sse?run=" + encodeURIComponent(runId) + "&chunks=" + chunkCount + "&interval=" + intervalMs,
    heartbeat: !!step.heartbeat,
    heartbeatMs: step.heartbeat ? intervalMs : null,
    heartbeatWrites: 0,
    chunks: [],
    done: null,
    error: null,
    httpStatus: null,
    contentType: null,
    abortedByTimeout: false,
    endedAt: null,
    endedIso: null,
    durationMs: null,
    bgIdEnd: null,
    receivedAllChunks: false,
    extTabs: null,
    snapBefore: null,
  };

  try {
    out.extTabs = await closeExtensionTabs();
  } catch (e) {
    out.extTabsError = String((e && e.message) || e);
  }
  try {
    out.snapBefore = (await snapshotWindows()).map((w) => ({ id: w.id, type: w.type, incognito: w.incognito, tabUrls: w.tabs.map((t) => t.url) }));
  } catch (e) {
    out.snapBeforeError = String((e && e.message) || e);
  }

  const activeKey = "s4_active_" + runId;
  try {
    await browser.storage.session.set({ [activeKey]: { bg: BG.id, startedAt: out.startedAt } });
  } catch (e) {
    out.markerError = String((e && e.message) || e);
  }

  let hbTimer = null;
  if (step.heartbeat) {
    hbTimer = setInterval(() => {
      browser.storage.session
        .set({ "fs:activeRun": { heartbeatAt: Date.now(), run: runId, bg: BG.id } })
        .then(
          () => { out.heartbeatWrites++; },
          (e) => { out.heartbeatError = String((e && e.message) || e); }
        );
    }, intervalMs);
  }

  const abortAt = Date.now() + chunkCount * intervalMs + 60000;
  try {
    const res = await fetch(out.url, { cache: "no-store", headers: { accept: "text/event-stream" } });
    out.httpStatus = res.status;
    out.contentType = res.headers.get("content-type");
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buf = "";
    let finished = false;
    while (!finished) {
      if (Date.now() > abortAt) {
        out.abortedByTimeout = true;
        break;
      }
      const { value, done } = await reader.read();
      if (done) {
        finished = true;
        break;
      }
      buf += decoder.decode(value, { stream: true });
      let idx;
      while ((idx = buf.indexOf("\n\n")) !== -1) {
        const raw = buf.slice(0, idx);
        buf = buf.slice(idx + 2);
        let evName = "message";
        let dataStr = "";
        for (const line of raw.split("\n")) {
          if (line.indexOf("event:") === 0) evName = line.slice(6).trim();
          else if (line.indexOf("data:") === 0) dataStr += line.slice(5).trim();
        }
        const receivedAt = Date.now();
        const data = safeJson(dataStr);
        if (evName === "done") {
          out.done = { receivedAt, data };
          finished = true;
          break;
        } else if (dataStr) {
          out.chunks.push({
            seq: data && data.seq,
            sentAt: data && data.sentAt,
            receivedAt,
            lagMs: data && data.sentAt ? receivedAt - data.sentAt : null,
            sinceStartMs: receivedAt - out.startedAt,
          });
        }
      }
    }
  } catch (e) {
    out.error = String((e && e.message) || e);
  }
  out.endedAt = Date.now();
  out.endedIso = new Date().toISOString();
  out.durationMs = out.endedAt - out.startedAt;
  out.bgIdEnd = BG.id;
  out.receivedAllChunks = out.chunks.length === chunkCount;
  if (hbTimer) clearInterval(hbTimer);
  try {
    await browser.storage.session.remove(activeKey);
  } catch (e) {
    out.markerCleanupError = String((e && e.message) || e);
  }
  await spikePost("s4", out);
}

async function main() {
  let plan = null;
  try {
    const res = await fetch(SPIKE_SERVER + "/plan", { cache: "no-store" });
    plan = await res.json();
  } catch (e) {
    await spikePost("plan-error", { error: String((e && e.message) || e) });
    return;
  }
  currentRun = plan.run;

  try {
    const sess = await browser.storage.session.get(null);
    const stale = Object.keys(sess).filter((k) => k.indexOf("s4_active_") === 0);
    if (stale.length) {
      await spikePost("bg-restart", {
        bg: BG,
        run: plan.run,
        staleKeys: stale,
        staleValues: stale.map((k) => ({ key: k, value: sess[k] })),
        note: "background instance started while an s4 run marker was still present",
      });
      for (const k of stale) await browser.storage.session.remove(k);
    }
  } catch (e) {
    await spikePost("bg-restart-error", { error: String((e && e.message) || e) });
  }

  await spikePost("bg-start", {
    bg: BG,
    plan,
    ua: navigator.userAgent,
    href: location.href,
    hasOnSuspend,
    hasOnSuspendCanceled,
  });

  for (const step of plan.steps || []) {
    try {
      if (step.delayMs) await sleep(step.delayMs);
      if (step.cmd === "version") await stepVersion(plan);
      else if (step.cmd === "s7") await stepS7(plan);
      else if (step.cmd === "s8") await stepS8(plan);
      else if (step.cmd === "s4") await stepS4(plan, step);
      else await spikePost("step-unknown", { step });
    } catch (e) {
      await spikePost("step-error", { cmd: step.cmd, error: String((e && e.stack) || e) });
    }
  }
  await spikePost("plan-done", { bg: BG, run: plan.run, at: Date.now(), atIso: new Date().toISOString() });
}

main();
