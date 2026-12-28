"use strict";

(async () => {
  const q = new URLSearchParams(location.search);
  const ctx = q.get("ctx");
  const run = q.get("run") || "";
  const report = {
    ctx: ctx || null,
    run,
    href: location.href,
    isTop: window.top === window,
    referrer: document.referrer || null,
    visibility: document.visibilityState,
    title: document.title,
    hasBrowserApi: typeof browser !== "undefined",
    hasChromeApi: typeof chrome !== "undefined",
    ua: navigator.userAgent,
    secureContext: window.isSecureContext,
    indexedDBType: typeof indexedDB,
    at: Date.now(),
  };

  try {
    if (typeof browser === "undefined" || !browser.runtime) {
      report.extApis = false;
    } else {
      report.extApis = true;
      report.extId = browser.runtime.id;
      try {
        report.incognitoAllowed = await browser.extension.isAllowedIncognitoAccess();
      } catch (e) {
        report.incognitoAllowedError = String((e && e.message) || e);
      }
      try {
        const tab = await browser.tabs.getCurrent();
        if (tab) {
          report.tabId = tab.id;
          report.tabIncognito = tab.incognito;
          report.windowId = tab.windowId;
          const win = await browser.windows.get(tab.windowId);
          report.windowType = win.type;
          report.windowIncognito = win.incognito;
        } else {
          report.tabId = null;
        }
      } catch (e) {
        report.tabError = String((e && e.message) || e);
      }
      try {
        const sess = await browser.storage.session.get(null);
        report.sessionKeys = Object.keys(sess);
        report.seesNormalMarker = !!sess.s7_marker_normal;
        report.seesNormalDraft = !!sess["fs:drafts"];
        report.seesPrivateMarker = !!sess.s7_marker_private;
        report.normalMarker = sess.s7_marker_normal || null;
        report.privateMarker = sess.s7_marker_private || null;
        report.draftKeys = sess["fs:drafts"] ? Object.keys(sess["fs:drafts"]) : null;
      } catch (e) {
        report.sessionError = String((e && e.message) || e);
      }
      try {
        report.idbIds = await spikeIdbGetAllIds();
        report.normalRecord = spikeDescribeRecord(await spikeIdbGet("media-normal-" + run));
        report.privateRecord = spikeDescribeRecord(await spikeIdbGet("media-private-" + run));
      } catch (e) {
        report.idbError = String((e && e.message) || e);
      }

      if (ctx === "private") {
        try {
          const marker = { id: spikeId("marker"), at: Date.now(), ctx: "private-page", tabId: report.tabId };
          await browser.storage.session.set({ s7_marker_private: marker });
          const back = await browser.storage.session.get("s7_marker_private");
          report.privateWrite = { ok: true, readBack: back.s7_marker_private || null };
        } catch (e) {
          report.privateWrite = { ok: false, error: String((e && e.message) || e) };
        }
        try {
          const blob = new Blob([new Uint8Array([9, 8, 7, 6, 5, 4, 3, 2, 1])], { type: "image/png" });
          await spikeIdbPut({ id: "media-private-" + run, tabId: report.tabId || 2, blob, createdAt: Date.now(), note: "private" });
          const rec = await spikeIdbGet("media-private-" + run);
          report.privateIdbWrite = { ok: true, record: spikeDescribeRecord(rec), ids: await spikeIdbGetAllIds() };
        } catch (e) {
          report.privateIdbWrite = { ok: false, error: String((e && e.message) || e) };
        }
      }

      if (ctx === "s8-caller") {
        try {
          await browser.runtime.sendMessage({ type: "s8-snap", label: "pre-open" });
          report.preSnapSent = true;
        } catch (e) {
          report.preSnapError = String((e && e.message) || e);
        }
        await sleep(500);
        try {
          const ret = await browser.runtime.openOptionsPage();
          report.openOptionsPage = { ok: true, returned: ret === undefined ? "undefined" : String(ret), at: Date.now() };
        } catch (e) {
          report.openOptionsPage = { ok: false, error: String((e && e.message) || e) };
        }
      }
    }
  } catch (e) {
    report.error = String((e && e.stack) || e);
  }

  const postRes = await spikePost("probe-" + (ctx || "options-page"), report);
  report.postResult = postRes;
  if (ctx) {
    try {
      await browser.runtime.sendMessage({ type: "probe", ctx, report });
    } catch (e) {
      await spikePost("probe-msg-error", { ctx, error: String((e && e.message) || e), postRes });
    }
  }
  const el = document.getElementById("status");
  if (el) el.textContent = "report sent: " + JSON.stringify(postRes);
})();
