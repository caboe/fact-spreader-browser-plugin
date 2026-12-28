import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { startServer } from "./server.mjs";
import { MarionetteClient } from "./marionette.mjs";

const ROOT = "/Users/caboe/project/browser-fact/spikes/firefox";
const FIREFOX = "/Applications/Firefox.app/Contents/MacOS/firefox";
const argv = process.argv.slice(2);
const arg = (name, def) => { const i = argv.indexOf("--" + name); return i >= 0 && i + 1 < argv.length ? argv[i + 1] : def; };

const run = arg("run", "A");
const PORT = Number(arg("port", 8731));
const MPORT = Number(arg("marionette-port", 2828));
const stepList = String(arg("steps", "version,s7,s8")).split(",").map((s) => s.trim()).filter(Boolean);
const extDirArg = arg("extdir", "ext");
const headless = arg("headless", "true") === "true";
const pbdefault = arg("pbdefault", "unset");
const heartbeat = arg("heartbeat", "false") === "true";
const chunks = Number(arg("chunks", 6));
const interval = Number(arg("interval", 20000));
const timeoutMs = Number(arg("timeout", 240000));
const rawPath = path.join(ROOT, arg("raw", "RESULT-raw.json"));
const keepProfile = arg("keep-profile", "false") === "true";

fs.mkdirSync(path.join(ROOT, ".tmp"), { recursive: true });
const profileDir = fs.mkdtempSync(path.join(ROOT, ".tmp", "profile-" + run + "-"));

let extDir = path.join(ROOT, extDirArg);
if (extDirArg === "ext-embedded") {
  extDir = path.join(ROOT, "ext-embedded");
  fs.rmSync(extDir, { recursive: true, force: true });
  fs.cpSync(path.join(ROOT, "ext"), extDir, { recursive: true });
  const mpath = path.join(extDir, "manifest.json");
  const m = JSON.parse(fs.readFileSync(mpath, "utf8"));
  if (m.options_ui) delete m.options_ui.open_in_tab;
  fs.writeFileSync(mpath, JSON.stringify(m, null, 2) + "\n");
}

const prefs = [
  ["marionette.port", MPORT],
  ["browser.shell.checkDefaultBrowser", false],
  ["browser.startup.homepage", "about:blank"],
  ["browser.startup.page", 0],
  ["browser.aboutwelcome.enabled", false],
  ["browser.tabs.warnOnClose", false],
  ["browser.sessionstore.resume_from_crash", false],
  ["datareporting.policy.dataSubmissionEnabled", false],
  ["datareporting.healthreport.uploadEnabled", false],
  ["toolkit.telemetry.reportingpolicy.firstRun", false],
  ["toolkit.telemetry.unified", false],
  ["extensions.autoDisableScopes", 0],
  ["xpinstall.signatures.required", false],
  ["browser.dom.window.dump.enabled", true],
  ["network.proxy.type", 0],
  ["security.sandbox.content.level", 0],
  ["devtools.console.stdout.content", arg("console", "false") === "true"],
];
if (pbdefault !== "unset") prefs.push(["extensions.allowPrivateBrowsingByDefault", pbdefault === "true"]);
fs.writeFileSync(path.join(profileDir, "user.js"), prefs.map(([k, v]) => `user_pref(${JSON.stringify(k)}, ${JSON.stringify(v)});`).join("\n") + "\n");

const plan = {
  run,
  headless,
  extDir,
  pbdefault,
  steps: stepList.map((s) => (s === "s4" ? { cmd: "s4", delayMs: 1500, chunks, intervalMs: interval, heartbeat } : { cmd: s, delayMs: 800 })),
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const logFile = path.join(ROOT, ".tmp", "firefox-" + run + ".log");
const logFd = fs.openSync(logFile, "a");

const srv = await startServer({ port: PORT, host: "127.0.0.1", rawPath, plan });
const state = srv.state;

const ffArgs = [];
if (headless) ffArgs.push("--headless");
ffArgs.push("--marionette", "--no-remote", "--profile", profileDir, "--window-size", "1280,900", "about:blank");
const ff = spawn(FIREFOX, ffArgs, {
  detached: true,
  stdio: ["ignore", logFd, logFd],
  env: {
    ...process.env,
    TMPDIR: path.join(ROOT, ".tmp"),
    MOZ_DISABLE_CONTENT_SANDBOX: "1",
    MOZ_DISABLE_GMP_SANDBOX: "1",
    MOZ_DISABLE_GPU_SANDBOX: "1",
    MOZ_DISABLE_RDD_SANDBOX: "1",
    MOZ_DISABLE_SOCKET_PROCESS_SANDBOX: "1",
    MOZ_CRASHREPORTER_DISABLE: "1",
  },
});
let ffExited = false;
ff.on("exit", (code, sig) => { ffExited = true; console.log("[harness] firefox exited code=" + code + " signal=" + sig); });
ff.on("error", (e) => console.log("[harness] firefox spawn error: " + e.message));
console.log("[harness] firefox pid=" + ff.pid + " headless=" + headless + " profile=" + profileDir + " ext=" + extDir);

const client = new MarionetteClient({ port: MPORT });
let installResult = null;
let sessionResult = null;
let harnessError = null;
try {
  const hello = await client.connect(90000);
  console.log("[harness] marionette hello " + JSON.stringify(hello));
  sessionResult = await client.send("WebDriver:NewSession", { capabilities: {} });
  console.log("[harness] session ok");
  const navUrl = arg("nav", "");
  if (navUrl) {
    try {
      const handles = await client.send("WebDriver:GetWindowHandles", {});
      const list = handles && handles.value ? handles.value : handles;
      const handle = Array.isArray(list) && list.length ? list[0] : null;
      console.log("[harness] window handles=" + JSON.stringify(list));
      if (handle) {
        await client.send("WebDriver:SwitchToWindow", { handle, focus: false });
        await client.send("WebDriver:Navigate", { url: navUrl }, 30000);
        console.log("[harness] navigated content tab to " + navUrl);
      }
    } catch (e) {
      console.log("[harness] nav error: " + e.message);
    }
    await sleep(2000);
  }
  installResult = await client.send("Addon:Install", { path: extDir, temporary: true });
  console.log("[harness] Addon:Install -> " + JSON.stringify(installResult));
} catch (e) {
  harnessError = String(e && e.message || e);
  console.log("[harness] marionette/install error: " + harnessError);
}

const started = Date.now();
let doneKind = null;
while (Date.now() - started < timeoutMs) {
  const kinds = state.results.map((r) => r.kind);
  if (kinds.includes("plan-done")) { doneKind = "plan-done"; break; }
  if (ffExited) { doneKind = "firefox-exited"; break; }
  const sse = state.sseLog[state.sseLog.length - 1];
  if (sse && sse.closedAt && Date.now() - Date.parse(sse.closedAt) > 30000 && !kinds.includes("s4")) { doneKind = "sse-client-gone"; break; }
  await sleep(1000);
}
console.log("[harness] loop finished reason=" + doneKind + " results=" + state.results.length + " elapsedMs=" + (Date.now() - started));

try { await client.send("Marionette:Quit", { flags: ["eForceQuit"] }, 10000); } catch (e) { console.log("[harness] Marionette:Quit failed: " + e.message); }
client.close();
await sleep(2500);

const killTree = (sig) => {
  try { process.kill(-ff.pid, sig); return true; } catch (e) {
    try { process.kill(ff.pid, sig); return true; } catch (e2) { return false; }
  }
};
if (!ffExited) { console.log("[harness] SIGTERM tree: " + killTree("SIGTERM")); await sleep(2000); }
if (!ffExited) { console.log("[harness] SIGKILL tree: " + killTree("SIGKILL")); await sleep(1500); }
let waited = 0;
while (!ffExited && waited < 8000) { await sleep(500); waited += 500; }
console.log("[harness] firefox exited=" + ffExited + " exitCode=" + ff.exitCode + " signal=" + ff.signalName);

let portStillOpen = null;
try {
  const net = await import("node:net");
  portStillOpen = await new Promise((resolve) => {
    const s = net.createConnection({ host: "127.0.0.1", port: MPORT });
    const t = setTimeout(() => { try { s.destroy(); } catch {} resolve("timeout"); }, 2500);
    s.on("connect", () => { clearTimeout(t); s.destroy(); resolve("open"); });
    s.on("error", (e) => { clearTimeout(t); resolve("closed: " + e.code); });
  });
} catch (e) { portStillOpen = "check-failed: " + e.message; }
console.log("[harness] marionette port after shutdown: " + portStillOpen);

await srv.close();
srv.flush();
if (!keepProfile) { try { fs.rmSync(profileDir, { recursive: true, force: true }); } catch (e) { console.log("[harness] profile cleanup failed: " + e.message); } }

const summary = {
  run, steps: stepList, headless, pbdefault, heartbeat, chunks, interval,
  installResult, harnessError,
  resultKinds: state.results.map((r) => r.kind),
  sseRuns: state.sseLog.map((l) => ({ run: l.run, openedAt: l.openedAt, closedAt: l.closedAt, doneAt: l.doneAt, sentCount: l.sent.length })),
  marionettePortAfterShutdown: portStillOpen,
  firefoxExited: ffExited,
  rawPath,
};
fs.writeFileSync(path.join(ROOT, ".tmp", "summary-" + run + ".json"), JSON.stringify(summary, null, 2));
console.log("[harness] SUMMARY " + JSON.stringify(summary));
process.exitCode = harnessError ? 1 : 0;
