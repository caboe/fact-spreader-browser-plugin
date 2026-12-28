#!/usr/bin/env node
'use strict';
// Raw-CDP runner for the SW-lifetime spike.
//
// Playwright's Chromium driver auto-attaches a DevTools session to every
// service_worker target, and an attached DevTools session keeps an MV3 service
// worker alive indefinitely. That is why run-variant.cjs cannot observe
// termination. This runner launches the same Chromium binary by hand and talks
// raw CDP over Node's built-in WebSocket:
//
//   * Target.setAutoAttach is NEVER called.
//   * The service worker target is never attached during the measured window;
//     liveness is read passively from Target.getTargets (listing only).
//   * Only extension *page* targets get attached, and only while the popup page
//     is open (start of run, and the final storage read).
//
// Same variant catalogue and result shape as run-variant.cjs.
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const lib = require('./spike-lib.cjs');
const { chromium } = require(lib.PLAYWRIGHT_DIR);
const argv = process.argv.slice(2);
const DEBUG = !!process.env.RAW_DEBUG;
function dbg(msg) {
  if (DEBUG) {
    try { fs.writeSync(2, '[dbg ' + Date.now() + '] ' + msg + '\n'); } catch (e) { /* ignore */ }
  }
}
function flag(name) {
  return argv.indexOf(name) >= 0;
}
function sleep(ms) {
  return new Promise(function (resolve) { setTimeout(resolve, ms); });
}
function urlsOf(list) {
  return list.map(function (t) { return t.url; });
}
class Cdp {
  constructor(url) {
    this.url = url;
    this.ws = null;
    this.nextId = 0;
    this.pending = new Map();
  }
  connect() {
    const self = this;
    return new Promise(function (resolve, reject) {
      const ws = new WebSocket(self.url);
      self.ws = ws;
      ws.addEventListener('open', function () { resolve(); }, { once: true });
      ws.addEventListener('error', function () { reject(new Error('websocket error')); }, { once: true });
      ws.addEventListener('close', function (ev) {
        dbg('websocket closed code=' + ev.code + ' reason=' + ev.reason);
        const pending = Array.from(self.pending.values());
        self.pending.clear();
        for (const p of pending) {
          p.reject(new Error('websocket closed (code ' + ev.code + ') while awaiting a CDP reply'));
        }
      });
      ws.addEventListener('message', function (ev) {
        let msg = null;
        try {
          msg = JSON.parse(typeof ev.data === 'string' ? ev.data : Buffer.from(ev.data).toString());
        } catch (e) {
          return;
        }
        if (msg.id && self.pending.has(msg.id)) {
          const p = self.pending.get(msg.id);
          self.pending.delete(msg.id);
          if (msg.error) {
            p.reject(new Error(msg.error.message + (msg.error.data ? ' ' + msg.error.data : '')));
          } else {
            p.resolve(msg.result);
          }
        }
      });
    });
  }
  send(method, params, sessionId) {
    const id = ++this.nextId;
    const payload = { id: id, method: method, params: params || {} };
    if (sessionId) payload.sessionId = sessionId;
    const self = this;
    return new Promise(function (resolve, reject) {
      self.pending.set(id, { resolve: resolve, reject: reject });
      try {
        self.ws.send(JSON.stringify(payload));
      } catch (e) {
        self.pending.delete(id);
        reject(e);
      }
    });
  }
  close() {
    try {
      this.ws.close();
    } catch (e) {
      /* ignore */
    }
  }
}
const PAGE_LANG_EXPR =
  '(function(){return {uiLanguage: chrome.i18n.getUILanguage(),' +
  ' navigatorLanguage: navigator.language, languages: navigator.languages,' +
  ' manifestVersion: chrome.runtime.getManifest().version};})()';
const WORKER_LANG_EXPR =
  '(function(){return {uiLanguage: chrome.i18n.getUILanguage(),' +
  ' navigatorLanguage: navigator.language, languages: navigator.languages};})()';
const READY_EXPR =
  "(typeof chrome !== 'undefined' && !!(chrome.runtime && chrome.runtime.id && chrome.storage && chrome.storage.session))";
async function main() {
  const cfg = lib.parseArgs(argv);
  const spec = cfg.spec;
  const headed = flag('--headed');
  const pollMs = Number(argv.indexOf('--pollMs') >= 0 ? argv[argv.indexOf('--pollMs') + 1] : 500);
  lib.ensureDirs();
  const exe = chromium.executablePath();
  const userDataDir = path.join(lib.PROFILES_DIR, cfg.tag + '-raw-' + Date.now());
  fs.mkdirSync(userDataDir, { recursive: true });
  const args = [
    '--user-data-dir=' + userDataDir,
    '--remote-debugging-port=0',
    '--no-first-run',
    '--no-default-browser-check',
    // Mirror Playwright: without --disable-extensions the built-in component
    // extensions keep their own service workers around, which would pollute the
    // passive service_worker target list we use as a liveness signal.
    '--disable-extensions',
    '--disable-component-extensions-with-background-pages',
    '--disable-extensions-except=' + lib.EXT_DIR,
    '--load-extension=' + lib.EXT_DIR,
  ];
  // Required in this DSH workspace: Chromium cannot initialise its own sandbox here
  // ("sandbox initialization failed: Operation not permitted"), the GPU process dies and
  // the browser aborts with SIGTRAP within ~300 ms. Playwright launches with the same
  // flag by default (chromiumSandbox: false). The remaining flags only stop outbound
  // Google traffic and keychain/system prompts; none of them touch service-worker lifetime.
  args.push(
    '--no-sandbox',
    '--disable-breakpad',
    '--disable-background-networking',
    '--disable-component-update',
    '--disable-default-apps',
    '--disable-sync',
    '--password-store=basic',
    '--use-mock-keychain'
  );
  if (!headed) args.push('--headless=new');
  if (cfg.lang) args.push('--lang=' + cfg.lang);
  // Keep one plain tab open so the browser does not close when the popup closes.
  args.push('about:blank');
  const timeline = { browserLaunchedAt: Date.now() };
  const result = {
    runner: 'raw-cdp',
    variant: cfg.name,
    tag: 'raw-' + cfg.tag,
    rawTag: cfg.tag,
    note: spec.note,
    runId: cfg.runId,
    durationSec: cfg.durationSec,
    serverSpec: cfg.serverSpec,
    launch: {
      runner: 'raw-cdp',
      headless: !headed,
      lang: cfg.lang,
      args: args,
      userDataDir: userDataDir,
      executable: exe,
      pollMs: pollMs,
      neverCallsSetAutoAttach: true,
      attachesServiceWorkerDuringWindow: false,
      playwrightVersion: require(path.join(lib.PLAYWRIGHT_DIR, 'package.json')).version,
    },
    timeline: timeline,
  };
  const child = spawn(exe, args, { stdio: ['ignore', 'ignore', 'pipe'] });
  dbg('spawned pid=' + child.pid + ' exe=' + exe);
  let childExited = false;
  let childExitInfo = { code: null, signal: null };
  child.on('exit', function (code, sig) {
    childExited = true;
    childExitInfo = { code: code, signal: sig };
    dbg('chromium exited code=' + code + ' signal=' + sig);
  });
  child.on('error', function (e) { dbg('chromium spawn error: ' + (e && e.message)); });
  let stderr = '';
  const wsUrl = await new Promise(function (resolve, reject) {
    const timer = setTimeout(function () {
      reject(new Error('no DevTools endpoint within 30 s. stderr:\n' + stderr));
    }, 30000);
    child.stderr.on('data', function (d) {
      stderr += d.toString();
      const m = stderr.match(/DevTools listening on (ws:\/\/\S+)/);
      if (m) {
        clearTimeout(timer);
        resolve(m[1]);
      }
    });
    child.on('exit', function (code, sig) {
      clearTimeout(timer);
      reject(new Error('chromium exited before DevTools was ready (code ' + code + ', signal ' + sig + ')\n' + stderr));
    });
  });
  const cdp = new Cdp(wsUrl);
  dbg('devtools endpoint ready');
  result.launch.devtoolsUrl = wsUrl.replace(/\/devtools\/browser\/.*$/, '');
  function getTargets() {
    return cdp.send('Target.getTargets').then(function (r) { return r.targetInfos; });
  }
  function swTargets(infos) {
    return infos.filter(function (t) { return t.type === 'service_worker'; });
  }
  function extPageTargets(infos) {
    return infos.filter(function (t) {
      return t.type === 'page' && t.url.indexOf('chrome-extension://') === 0;
    });
  }
  function allPages(infos) {
    return infos.filter(function (t) { return t.type === 'page'; }).map(function (t) { return t.url; });
  }
  async function evaluate(sessionId, expression) {
    const res = await cdp.send('Runtime.evaluate', {
      expression: expression,
      awaitPromise: true,
      returnByValue: true,
    }, sessionId);
    if (res.exceptionDetails) {
      const d = res.exceptionDetails;
      throw new Error('evaluate failed: ' + ((d.exception && d.exception.description) || d.text));
    }
    return res.result.value;
  }
  async function openPopup(extId, timeoutMs) {
    const created = await cdp.send('Target.createTarget', { url: 'chrome-extension://' + extId + '/popup.html' });
    const attached = await cdp.send('Target.attachToTarget', { targetId: created.targetId, flatten: true });
    const deadline = Date.now() + (timeoutMs || 15000);
    for (;;) {
      let ok = false;
      try {
        ok = await evaluate(attached.sessionId, READY_EXPR);
      } catch (e) {
        ok = false;
      }
      if (ok) break;
      if (Date.now() > deadline) throw new Error('popup page never became ready');
      await sleep(200);
    }
    return { targetId: created.targetId, sessionId: attached.sessionId };
  }
  async function closePopup(page) {
    try {
      await cdp.send('Target.closeTarget', { targetId: page.targetId });
    } catch (e) {
      /* already gone */
    }
  }
  // Passive liveness polling. Listing targets does not attach anything.
  const pollEvents = [];
  const swEvents = [];
  let polling = false;
  let maxSwCount = 0;
  let maxExtPages = 0;
  let lastSwKey = null;
  let lastExtKey = null;
  async function pollOnce() {
    const infos = await getTargets();
    const at = Date.now();
    const sws = swTargets(infos);
    const ext = extPageTargets(infos);
    const swKey = sws.map(function (t) { return t.targetId + ' ' + t.url; }).join('|');
    const extKey = ext.map(function (t) { return t.targetId + ' ' + t.url; }).join('|');
    if (swKey !== lastSwKey) {
      lastSwKey = swKey;
      pollEvents.push({ at: at, type: 'swCount', count: sws.length, urls: urlsOf(sws) });
    }
    if (extKey !== lastExtKey) {
      lastExtKey = extKey;
      pollEvents.push({ at: at, type: 'extPages', count: ext.length, urls: urlsOf(ext) });
    }
    if (sws.length > maxSwCount) maxSwCount = sws.length;
    if (polling && ext.length > maxExtPages) maxExtPages = ext.length;
    return { infos: infos, sws: sws, ext: ext, at: at };
  }
  async function pollFor(ms) {
    const deadline = Date.now() + ms;
    for (;;) {
      await pollOnce();
      const remaining = deadline - Date.now();
      if (remaining <= 0) break;
      await sleep(Math.min(pollMs, remaining));
    }
  }
  let exitCode = 0;
  try {
    await cdp.connect();
    dbg('cdp connected');
    timeline.connectedAt = Date.now();
    // Extension id: the profile entry whose path is this extension dir is the
    // reliable source (service_worker urls alone can belong to component
    // extensions). The candidate is verified against manifest.json through the
    // popup, so we can never measure something else by accident.
    const ourManifest = JSON.parse(fs.readFileSync(path.join(lib.EXT_DIR, 'manifest.json'), 'utf8'));
    function prefsId() {
      const prefsFile = path.join(userDataDir, 'Default', 'Preferences');
      if (!fs.existsSync(prefsFile)) return null;
      try {
        const prefs = JSON.parse(fs.readFileSync(prefsFile, 'utf8'));
        const settings = (prefs.extensions && prefs.extensions.settings) || {};
        const want = path.normalize(lib.EXT_DIR);
        for (const id of Object.keys(settings)) {
          const p = settings[id].path || '';
          if (p && path.normalize(p) === want) return id;
        }
      } catch (e) {
        /* preferences still being written */
      }
      return null;
    }
    let extId = null;
    const fallbackIds = [];
    const discoverDeadline = Date.now() + 30000;
    while (!extId && Date.now() <= discoverDeadline) {
      extId = prefsId();
      if (extId) break;
      const infos = await getTargets();
      if (DEBUG) {
        dbg('targets: ' + infos.map(function (t) { return t.type + ' ' + t.url; }).join(' || '));
      }
      result.launch.targetsAtDiscovery = infos.map(function (t) { return { type: t.type, url: t.url }; });
      for (const t of swTargets(infos)) {
        if (t.url.indexOf('chrome-extension://') !== 0) continue;
        const id = new URL(t.url).host;
        if (fallbackIds.indexOf(id) < 0) fallbackIds.push(id);
      }
      await sleep(250);
    }
    async function openVerifiedPopup() {
      const order = [];
      if (extId) order.push(extId);
      for (const id of fallbackIds) if (order.indexOf(id) < 0) order.push(id);
      let lastErr = null;
      for (const id of order) {
        let page = null;
        try {
          page = await openPopup(id, 5000);
          const m = await evaluate(page.sessionId, 'chrome.runtime.getManifest()');
          if (m && m.name === ourManifest.name) return { id: id, page: page, manifest: m };
          lastErr = 'candidate ' + id + ' is "' + (m && m.name) + '", not "' + ourManifest.name + '"';
        } catch (e) {
          lastErr = String((e && e.message) || e);
        }
        if (page) await closePopup(page);
      }
      throw new Error('no popup candidate matched this extension: ' + lastErr);
    }
    // ---- popup page #1: read language facts, start the run, then close it ----
    const firstInfo = await openVerifiedPopup();
    extId = firstInfo.id;
    const first = firstInfo.page;
    result.extensionId = extId;
    result.launch.extensionIdSource = extId && fallbackIds.length === 0 ? 'profile-preferences' : 'verified-popup';
    dbg('extension id ' + extId + ' (' + JSON.stringify(firstInfo.manifest.name) + ')');
    timeline.extensionIdAt = Date.now();
    dbg('popup #1 open target=' + first.targetId);
    timeline.pageOpenedAt = Date.now();
    result.userAgent = await evaluate(first.sessionId, 'navigator.userAgent');
    result.pageInitial = await evaluate(first.sessionId, PAGE_LANG_EXPR);
    if (spec.noRun) {
      // No lifetime question in this variant: attaching the worker is harmless.
      const infos = await getTargets();
      const sw = swTargets(infos).filter(function (t) { return t.url.indexOf('chrome-extension://' + extId) === 0; })[0];
      if (sw) {
        const att = await cdp.send('Target.attachToTarget', { targetId: sw.targetId, flatten: true });
        result.workerInitial = await evaluate(att.sessionId, WORKER_LANG_EXPR);
        await cdp.send('Target.detachFromTarget', { sessionId: att.sessionId });
      }
    }
    if (spec.fetch || !spec.noRun) {
      const url = lib.buildStartUrl(cfg.port, cfg.serverSpec, cfg.runId);
      const msg = { type: 'startRun', variant: cfg.name, url: url, runId: cfg.runId };
      timeline.startMsgAt = Date.now();
      result.startResponse = await evaluate(first.sessionId, 'chrome.runtime.sendMessage(' + JSON.stringify(msg) + ')');
      timeline.startAckAt = Date.now();
    }
    await closePopup(first);
    dbg('popup #1 closed');
    timeline.pageClosedAt = Date.now();
    {
      const infos = await getTargets();
      result.pagesAfterStart = allPages(infos);
      result.extPagesAfterStart = urlsOf(extPageTargets(infos));
    }
    // ---- measured window: no extension page, no worker attachment ----
    polling = true;
    await pollFor(cfg.durationSec * 1000);
    polling = false;
    dbg('window done');
    const endState = await pollOnce();
    timeline.windowEndAt = endState.at;
    result.pagesAtEnd = allPages(endState.infos);
    const finalSwCount = endState.sws.length;
    const finalSwUrls = urlsOf(endState.sws);
    for (const p of pollEvents) {
      if (p.type === 'swCount' || p.type === 'extPages') swEvents.push(p);
    }
    // ---- read page: wake/create the page, read chrome.storage.session ----
    const readPageOpenedAt = Date.now();
    timeline.readPageOpenedAt = readPageOpenedAt;
    const second = await openPopup(extId);
    const session = await evaluate(second.sessionId, 'chrome.storage.session.get(null)');
    timeline.storageReadAt = Date.now();
    result.pageFinal = await evaluate(second.sessionId, PAGE_LANG_EXPR);
    {
      const infos = await getTargets();
      const sw = swTargets(infos).filter(function (t) { return t.url.indexOf('chrome-extension://' + extId) === 0; })[0];
      if (sw) {
        const att = await cdp.send('Target.attachToTarget', { targetId: sw.targetId, flatten: true });
        try {
          result.workerFinal = await evaluate(att.sessionId, WORKER_LANG_EXPR);
        } catch (e) {
          result.workerFinal = { error: String((e && e.message) || e) };
        }
        try {
          await cdp.send('Target.detachFromTarget', { sessionId: att.sessionId });
        } catch (e) {
          /* ignore */
        }
      } else {
        result.workerFinal = null;
      }
    }
    await closePopup(second);
    lib.analyze(result, session, {
      readPageOpenedAt: readPageOpenedAt,
      pollEvents: pollEvents,
      swEvents: swEvents,
      finalSwCount: finalSwCount,
      finalSwUrls: finalSwUrls,
      readAt: timeline.storageReadAt,
      maxSwCount: maxSwCount,
      maxExtPages: maxExtPages,
    });
    lib.writeResult(cfg.tag, result);
    lib.printResult(result, spec);
  } catch (e) {
    exitCode = 1;
    process.exitCode = 1;
    console.error('RUNNER ERROR: ' + String((e && e.stack) || e));
    console.error('--- chromium stderr (tail) ---');
    console.error(String(stderr || '').slice(-4000));
    console.error('--- chromium exit: ' + JSON.stringify(childExitInfo) + ' ---');
  } finally {
    try {
      await cdp.send('Browser.close');
    } catch (e) {
      /* ignore */
    }
    cdp.close();
    const exited = new Promise(function (resolve) {
      if (childExited || child.exitCode !== null || child.signalCode !== null) { resolve(); return; }
      child.once('exit', resolve);
      setTimeout(function () {
        try { child.kill('SIGKILL'); } catch (e) { /* ignore */ }
        resolve();
      }, 5000);
    });
    await exited;
    timeline.browserClosedAt = Date.now();
    try {
      fs.writeFileSync(path.join(lib.RESULTS_DIR, 'raw-' + cfg.tag + '.timeline.json'), JSON.stringify(timeline, null, 2));
    } catch (e) {
      /* ignore */
    }
  }
  process.exitCode = exitCode;
}
main().catch(function (e) {
  console.error('RUNNER ERROR: ' + String((e && e.stack) || e));
  process.exitCode = 1;
});
