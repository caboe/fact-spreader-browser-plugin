/**
 * Generates Chrome Web Store screenshots (1280x800 RGB PNG) from the real v6 extension UI.
 *
 * Usage (from work/):
 *   node scripts/capture-store-screenshots.mjs
 *
 * Optional env:
 *   STORE_OUT_DIR=/absolute/path   Output directory (default: images/store)
 *
 * Requires a fresh build beforehand (uses dist-chrome). All provider network
 * traffic and the demo article are served locally or mocked via Playwright
 * routes; no real API keys or external calls are used.
 *
 * Note: Only features reachable from the current UI are shown. Context menus are
 * "🎯 Select content" and "📌 Select context" (region pick on the page). Video
 * fact-checking and lightRAG toggles have no reachable UI trigger in v6.0.0 and
 * are therefore intentionally not advertised.
 */
import { chromium } from 'playwright'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const EXT_PATH = path.join(ROOT, 'dist-chrome')
const OUT_DIR = process.env.STORE_OUT_DIR
	? path.resolve(process.env.STORE_OUT_DIR)
	: path.join(ROOT, 'images', 'store')
const TMP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'fs-store-shots-'))
fs.mkdirSync(OUT_DIR, { recursive: true })

const W = 1280
const H = 800

function pngDataUrl(file) {
	return 'data:image/png;base64,' + fs.readFileSync(file).toString('base64')
}

const fonts = {
	sans:
		'data:font/woff2;base64,' +
		fs.readFileSync(path.join(ROOT, 'dist-chrome/fonts/noto-sans-latin.woff2')).toString('base64'),
	display:
		'data:font/woff2;base64,' +
		fs
			.readFileSync(path.join(ROOT, 'dist-chrome/fonts/noto-serif-display-latin.woff2'))
			.toString('base64'),
	brand:
		'data:font/woff2;base64,' +
		fs
			.readFileSync(path.join(ROOT, 'dist-chrome/fonts/dejavu-serif-bold-latin.woff2'))
			.toString('base64'),
}
const logoSvg =
	'data:image/svg+xml;base64,' +
	fs
		.readFileSync(path.join(ROOT, 'dist-chrome/brand/Fact-Spreader_Logo_RGB-Haken.svg'))
		.toString('base64')
const icon128 =
	'data:image/png;base64,' +
	fs.readFileSync(path.join(ROOT, 'dist-chrome/favicon-128.png')).toString('base64')

// ---------------------------------------------------------------------------
// Local HTTP server for real-time SSE streaming (route.fulfill cannot stream)
// ---------------------------------------------------------------------------
let chatScript = null // (bodyJson) => { chunks: string[], delayMs: number, anthropic?: boolean }
const httpServer = (await import('node:http')).createServer((req, res) => {
	let raw = ''
	req.on('data', (c) => (raw += c))
	req.on('end', () => {
		res.setHeader('access-control-allow-origin', '*')
		res.setHeader('access-control-allow-headers', '*')
		res.setHeader('access-control-allow-methods', '*')
		if (req.method === 'OPTIONS') {
			res.writeHead(204).end()
			return
		}
		if (req.url.startsWith('/v1/chat/completions') || req.url.startsWith('/v1/messages')) {
			const body = raw ? JSON.parse(raw) : {}
			const spec = chatScript ? chatScript(body) : defaultOpenAiSpec()
			res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' })
			if (spec.anthropic) {
				res.write(
					'data: {"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}\n\n',
				)
			}
			let i = 0
			const sendNext = () => {
				if (i >= spec.chunks.length) {
					res.end()
					return
				}
				res.write(spec.chunks[i++])
				if (spec.delayMs > 0) setTimeout(sendNext, spec.delayMs)
				else sendNext()
			}
			sendNext()
			return
		}
		res.writeHead(404).end('{}')
	})
})
await new Promise((resolve) => httpServer.listen(0, '127.0.0.1', resolve))
const localBase = `http://127.0.0.1:${httpServer.address().port}`

function sseLinesOpenAi(parts, reasoning = '') {
	const out = []
	if (reasoning) {
		for (const piece of splitChunks(reasoning, 28)) {
			out.push('data: ' + JSON.stringify({ choices: [{ delta: { reasoning: piece } }] }) + '\n\n')
		}
	}
	for (const part of parts) {
		out.push('data: ' + JSON.stringify({ choices: [{ delta: { content: part } }] }) + '\n\n')
	}
	out.push('data: [DONE]\n\n')
	return out
}

function sseLinesAnthropic(text, thinking = '') {
	const out = []
	if (thinking) {
		for (const piece of splitChunks(thinking, 30)) {
			out.push(
				'data: ' +
					JSON.stringify({
						type: 'content_block_delta',
						delta: { type: 'thinking_delta', thinking: piece },
					}) +
					'\n\n',
			)
		}
	}
	for (const piece of splitChunks(text, 30)) {
		out.push(
			'data: ' +
				JSON.stringify({
					type: 'content_block_delta',
					delta: { type: 'text_delta', text: piece },
				}) +
				'\n\n',
		)
	}
	out.push('data: {"type":"message_stop"}\n\n')
	return out
}

function splitChunks(text, size) {
	const out = []
	for (let i = 0; i < text.length; i += size) out.push(text.slice(i, i + size))
	return out
}

function defaultOpenAiSpec() {
	return {
		chunks: sseLinesOpenAi(['Answer ', 'text.']),
		delayMs: 0,
	}
}

// ---------------------------------------------------------------------------
// Demo content & provider routes
// ---------------------------------------------------------------------------
const CLAIM =
	"CO₂ can't be driving climate change — the Medieval Warm Period was warmer than today, and Earth survived just fine."

const RESULT_TEXT =
	'Mostly false. Medieval warmth was real, but mostly regional — cooler than today’s global average.\n\n' +
	'PAGES 2k / IPCC AR6 reconstructions put medieval global temperatures ~0.3 °C below the late 20th century.'

function articleHtml({ withChart = false, chartDataUrl = '' } = {}) {
	return `<!doctype html><html><head><meta charset="utf-8"><title>The Medieval Warm Period, explained</title>
	<style>
	  body { font-family: Georgia, serif; background: #ffffff; color: #1d2733; margin: 0; padding: 28px 36px; }
	  .kicker { font: 700 12px/1.2 Arial, sans-serif; letter-spacing: .12em; text-transform: uppercase; color: #173f8a; }
	  h1 { font-size: 30px; line-height: 1.18; margin: 10px 0 12px; }
	  .byline { font: 13px Arial, sans-serif; color: #6a7785; margin-bottom: 20px; }
	  p { font-size: 16px; line-height: 1.6; margin: 0 0 14px; }
	  #region-box { padding: 6px 8px; }
	  #ref-box { margin-top: 20px; padding: 10px 12px; border-left: 3px solid #173f8a; background: #f3f7ff; font: 14px/1.5 Arial, sans-serif; max-width: 680px; }
	  #ref-box p { font: 14px/1.5 Arial, sans-serif; margin: 4px 0 0; }
	  #ref-box img { width: 240px; height: auto; margin-top: 8px; }
	  img.chart { display: block; width: 480px; height: auto; margin: 14px 0; border-radius: 6px; }
	</style></head>
	<body>
	  <div class="kicker">Climate Desk · Analysis</div>
	  <h1>Revisiting the Medieval Warm Period — what proxy data actually shows</h1>
	  <div class="byline">By Lena Hoffmann · Updated June 2026</div>
	  <div id="region-box">
	    <p id="claim">${CLAIM}</p>
	    ${withChart ? `<img id="pic" class="chart" src="${chartDataUrl}" width="640" height="360" alt="Global temperature reconstruction chart">` : ''}
	  </div>
	  <p>Regional proxy records vary widely, so historians and climate scientists distinguish local conditions from global mean temperatures.</p>
	  <div id="ref-box">
	    <p id="ref-title"><strong>IPCC AR6 · Summary for Policymakers (SPM.A)</strong></p>
	    <p id="ref-body">Global surface temperature in 2001–2020 was 0.99 °C higher than 1850–1900.</p>
	  </div>
	</body></html>`
}

let chartPngBuf = null

async function mockContext(context) {
	await context.route('https://api.openai.com/**', async (route) => {
		const url = new URL(route.request().url())
		if (url.pathname.endsWith('/models')) {
			return route.fulfill({
				status: 200,
				headers: { 'access-control-allow-origin': '*' },
				contentType: 'application/json',
				body: JSON.stringify({
					data: [{ id: 'gpt-5' }, { id: 'gpt-5-mini' }, { id: 'gpt-4.1' }, { id: 'o4-mini' }],
				}),
			})
		}
		return route.fulfill({
			status: 200,
			headers: { 'content-type': 'text/event-stream', 'access-control-allow-origin': '*' },
			body: 'data: {"choices":[{"delta":{"content":"OK"}}]}\n\ndata: [DONE]\n\n',
		})
	})
	await context.route('https://api.anthropic.com/**', async (route) => {
		const url = new URL(route.request().url())
		if (url.pathname.endsWith('/models')) {
			return route.fulfill({
				status: 200,
				headers: { 'access-control-allow-origin': '*' },
				contentType: 'application/json',
				body: JSON.stringify({
					data: [{ id: 'claude-sonnet-4-5-20250929' }, { id: 'claude-opus-4-5' }],
				}),
			})
		}
		return route.fulfill({
			status: 200,
			headers: { 'content-type': 'text/event-stream', 'access-control-allow-origin': '*' },
			body: 'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"OK"}}\n\ndata: {"type":"message_stop"}\n\n',
		})
	})
	await context.route('http://localhost:11434/**', async (route) => {
		const url = new URL(route.request().url())
		if (url.pathname === '/api/tags' || url.pathname === '/v1/models') {
			return route.fulfill({
				status: 200,
				headers: { 'access-control-allow-origin': '*' },
				contentType: 'application/json',
				body: JSON.stringify({
					models: [{ name: 'mistral-small' }, { name: 'llama3.2' }],
					data: [{ id: 'mistral-small' }],
				}),
			})
		}
		return route.fulfill({
			status: 200,
			headers: { 'content-type': 'text/event-stream', 'access-control-allow-origin': '*' },
			body: 'data: {"message":{"content":"OK"}}\n\ndata: {"done":true}\n\n',
		})
	})
	await context.route('https://daily-atlas.example/**', async (route) => {
		const url = new URL(route.request().url())
		if (url.pathname === '/chart.png') {
			return route.fulfill({ status: 200, contentType: 'image/png', body: chartPngBuf })
		}
		const withChart = url.pathname.includes('mixed')
		let html = articleHtml({ withChart, chartDataUrl: 'https://daily-atlas.example/chart.png' })
		if (url.searchParams.get('compact') === '1') {
			html = html.replace(
				'</style>',
				'body { padding: 16px 20px !important; max-width: 700px; } h1 { font-size: 23px !important; margin: 5px 0 6px !important; } .byline { font-size: 12px !important; margin-bottom: 10px !important; } p { font-size: 14.5px !important; margin: 0 0 8px !important; } img.chart { width: 340px !important; margin: 8px 0 !important; } #ref-box { margin-top: 12px !important; max-width: 640px !important; } #ref-box p { font-size: 13px !important; } </style>',
			)
		}
		return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: html })
	})
}

// ---------------------------------------------------------------------------
// Extension launch & helpers
// ---------------------------------------------------------------------------
async function launchExt() {
	const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fs-store-prof-'))
	const context = await chromium.launchPersistentContext(userDataDir, {
		headless: true,
		channel: 'chromium',
		viewport: { width: 1280, height: 1000 },
		deviceScaleFactor: 2,
		locale: 'en-US',
		args: [
			'--disable-extensions-except=' + EXT_PATH,
			'--load-extension=' + EXT_PATH,
			'--lang=en-US',
		],
	})
	await mockContext(context)
	let worker = context.serviceWorkers().find((w) => w.url().includes('background.js'))
	if (!worker) worker = await context.waitForEvent('serviceworker', { timeout: 30000 })
	const extensionId = new URL(worker.url()).host
	for (const p of context.pages()) {
		if (p.url().includes('options.html')) await p.close()
	}
	return { context, worker, extensionId, userDataDir }
}

async function getTabId(worker, urlPrefix) {
	const id = await worker.evaluate(async (needle) => {
		const tabs = await chrome.tabs.query({})
		return tabs.find((t) => (t.url ?? '').startsWith(needle))?.id ?? null
	}, urlPrefix)
	if (id === null) throw new Error('Tab not found: ' + urlPrefix)
	return id
}

async function openPopup(context, extensionId, tabId) {
	const popup = await context.newPage()
	await popup.goto(`chrome-extension://${extensionId}/popup.html?tabId=${tabId}`)
	await popup.waitForSelector('[data-testid="popup-options-btn"]')
	return popup
}

async function send(page, msg) {
	return page.evaluate((m) => chrome.runtime.sendMessage(m), msg)
}

async function saveEndpoint(page, ep) {
	const r = await send(page, {
		type: 'saveSettings',
		key: 'endpoints',
		value: { selectedId: ep.id, lastUsedId: ep.id, list: [ep] },
	})
	if (!r.ok) throw new Error('saveEndpoint failed: ' + JSON.stringify(r))
}

function makeEp(over) {
	return {
		id: 'e1',
		title: 'GPT-4o',
		url: localBase + '/v1/chat/completions',
		apiKey: 'demo-key',
		model: 'gpt-4o',
		models: null,
		modelMode: 'manual',
		canProcessImages: true,
		canProcessVideo: false,
		rolePlacement: 'system',
		apiType: 'openai',
		...over,
	}
}

async function saveWordCount(page, wordCount) {
	const snap = await send(page, { type: 'getSnapshot', tabId: 0 })
	await send(page, {
		type: 'saveSettings',
		key: 'defaults',
		value: { ...snap.settings.defaults, wordCount },
	})
}

async function startRunAndWait(page, tabId, wantedStates) {
	await page.click('[data-testid="popup-check-btn"]')
	for (let i = 0; i < 300; i++) {
		const snap = await send(page, { type: 'getSnapshot', tabId })
		const state = snap?.draft?.result?.state ?? ''
		if (wantedStates.includes(state)) return snap.draft.result
		await page.waitForTimeout(100)
	}
	throw new Error('Run did not reach ' + wantedStates.join(','))
}

async function snapEl(locator, name) {
	const el = locator.first()
	await el.waitFor({ state: 'visible' })
	const box = await el.boundingBox()
	const file = path.join(TMP_DIR, name + '.png')
	await el.screenshot({ path: file })
	console.log('  captured', name, Math.round(box.width) + 'x' + Math.round(box.height))
	return { file, cssW: box.width, cssH: box.height }
}

function fit(shot, maxW, maxH) {
	const scale = Math.min(1, maxW / shot.cssW, maxH / shot.cssH)
	return {
		w: +(shot.cssW * scale).toFixed(1),
		h: +(shot.cssH * scale).toFixed(1),
		url: pngDataUrl(shot.file),
	}
}

// ---------------------------------------------------------------------------
// Composition helpers (1280x800 HTML)
// ---------------------------------------------------------------------------
const BASE_CSS = `
@font-face { font-family: 'Noto Sans'; src: url('${fonts.sans}') format('woff2'); font-weight: 100 900; }
@font-face { font-family: 'Noto Serif Display'; src: url('${fonts.display}') format('woff2'); font-weight: 400 800; }
@font-face { font-family: 'DejaVu Serif'; src: url('${fonts.brand}') format('woff2'); font-weight: 700; }
* { box-sizing: border-box; margin: 0; padding: 0; }
html, body { width: ${W}px; height: ${H}px; overflow: hidden; }
body {
  font-family: 'Noto Sans', sans-serif; color: #14263e;
  background:
    radial-gradient(circle at 12% 8%, rgba(255,255,255,0.95) 0, rgba(255,255,255,0) 42%),
    radial-gradient(circle at 94% 92%, rgba(23,63,138,0.10) 0, rgba(23,63,138,0) 45%),
    linear-gradient(135deg, #f6f9ff 0%, #edf3fd 60%, #e7effc 100%);
}
.slide { position: relative; width: ${W}px; height: ${H}px; overflow: hidden; }
.brand { display: flex; align-items: center; gap: 11px; font-family: 'DejaVu Serif', serif; font-weight: 700; font-size: 23px; color: #14263e; }
.brand img { height: 36px; width: 36px; }
.brand .dots { display: inline-flex; gap: 5px; margin-left: 6px; }
.brand .dots i { width: 8px; height: 8px; border-radius: 50%; display: block; }
h1 { font-family: 'Noto Serif Display', Georgia, serif; font-weight: 700; font-size: 44px; line-height: 1.13; letter-spacing: -0.01em; color: #10233f; margin-top: 16px; }
.sub { font-size: 19.5px; line-height: 1.45; color: #42566f; margin-top: 12px; }
.popup-frame {
  background: #f7f9fc; border: 1px solid #d6e0ee; border-radius: 12px; overflow: hidden;
  box-shadow: 0 26px 60px rgba(16, 35, 63, 0.18), 0 4px 14px rgba(16, 35, 63, 0.08);
}
.popup-frame img, .card-frame img { display: block; }
.card-frame {
  background: #ffffff; border: 1px solid #d6e0ee; border-radius: 12px; overflow: hidden;
  box-shadow: 0 18px 42px rgba(16, 35, 63, 0.12);
}
.browser {
  background: #fff; border: 1px solid #cfd9e8; border-radius: 12px; overflow: hidden;
  box-shadow: 0 20px 48px rgba(16, 35, 63, 0.12); position: relative;
}
.browser-bar {
  height: 42px; background: #e9eef6; border-bottom: 1px solid #d4dce9;
  display: flex; align-items: center; padding: 0 14px; gap: 12px; font-size: 12.5px; color: #4b5b70;
}
.lights { display: flex; gap: 6px; }
.lights i { width: 11px; height: 11px; border-radius: 50%; display: block; }
.urlbar { flex: 1; background: #fff; border-radius: 16px; height: 28px; display: flex; align-items: center; padding: 0 12px; gap: 7px; color: #35465c; }
.cmenu {
  position: absolute; width: 268px; background: #fff; border-radius: 8px; padding: 5px 0;
  box-shadow: 0 10px 30px rgba(0,0,0,0.22), 0 0 0 1px rgba(0,0,0,0.1);
  font-family: -apple-system, 'Segoe UI', Arial, sans-serif; font-size: 13.5px; color: #202124; z-index: 5;
}
.cmenu .item { padding: 7px 16px; display: flex; align-items: center; gap: 9px; line-height: 1.2; }
.cmenu .item.active { background: #e8f0fe; color: #174ea6; font-weight: 600; }
.cmenu .sep { height: 1px; background: #e6e8ec; margin: 4px 0; }
.cmenu .dim { color: #9aa0a6; }
`

const brandHtml = `<div class="brand"><img src="${logoSvg}" alt="">Fact Spreader<span class="dots"><i style="background:#A91F35"></i><i style="background:#087443"></i><i style="background:#173F8A"></i></span></div>`

function browserBar(url) {
	return `<div class="browser-bar">
		<div class="lights"><i style="background:#ec6a5e"></i><i style="background:#f4bf4f"></i><i style="background:#61c454"></i></div>
		<div class="urlbar"><span>🔒</span><span>${url}</span></div>
		<img src="${icon128}" style="width:24px;height:24px;border-radius:5px" alt="">
	</div>`
}

function contextMenuHtml({ active = 'content', left = false } = {}) {
	return `<div class="cmenu" style="${left ? 'left:' : 'right:'}22px;bottom:14px">
		<div class="item">Copy</div>
		<div class="sep"></div>
		<div class="item ${active === 'content' ? 'active' : ''}">🎯 Select content</div>
		<div class="item ${active === 'context' ? 'active' : ''}">📌 Select context</div>
		<div class="sep"></div>
		<div class="item dim">Inspect</div>
	</div>`
}

async function renderSlide(context, html, outName) {
	const plain = await context
		.browser()
		.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1, locale: 'en-US' })
	try {
		const page = await plain.newPage()
		await page.setContent(
			`<!doctype html><html><head><meta charset="utf-8"><style>${BASE_CSS}</style></head><body><div class="slide">${html}</div></body></html>`,
			{ waitUntil: 'load' },
		)
		await page.evaluate(() => document.fonts.ready)
		await page.waitForTimeout(150)
		const outPath = path.join(OUT_DIR, outName)
		await page.screenshot({
			path: outPath,
			clip: { x: 0, y: 0, width: W, height: H },
		})
		console.log('Wrote', outPath)
	} finally {
		await plain.close()
	}
}

async function closeExt(context, userDataDir) {
	await context.close()
	fs.rmSync(userDataDir, { recursive: true, force: true })
}

// ---------------------------------------------------------------------------
// Chart graphic for image selection (rendered once via Playwright)
// ---------------------------------------------------------------------------
async function makeChartPng() {
	const browser = await chromium.launch({ channel: 'chromium' })
	const page = await browser.newPage({
		viewport: { width: 640, height: 360 },
		deviceScaleFactor: 1,
	})
	const bars = [
		4, 3, 5, 2, 4, 6, 3, 4, -2, -3, -1, -4, -3, -2, -4, -5, -3, -2, -4, -3, -1, -2, -4, -3, -5, -4,
		-2, 1, 2, 1, 2, 3, 4, 5, 6, 7, 8, 10, 11, 12, 13, 14, 15, 17,
	]
	const n = bars.length
	const bw = 560 / n
	const rects = bars
		.map((v, i) => {
			const x = 40 + i * bw
			const h = Math.abs(v) * 7
			const y = v >= 0 ? 230 - h : 230
			return `<rect x="${x.toFixed(1)}" y="${y}" width="${(bw - 1.5).toFixed(1)}" height="${h}" rx="1" fill="${v >= 0 ? '#d94b5b' : '#3b82c4'}"/>`
		})
		.join('')
	const html = `<div style="width:640px;height:360px;background:#f8fafc;font-family:Arial,sans-serif;padding:18px 22px;border:1px solid #e2e8f0;border-radius:8px">
		<div style="font-size:16px;font-weight:700;color:#1e293b">Global temperature anomaly (°C vs. 1961–1990)</div>
		<div style="font-size:12px;color:#64748b;margin-top:2px">Reconstruction & instrumental records, last 1,000 years</div>
		<svg width="600" height="270" viewBox="0 0 600 270" style="margin-top:6px">
			<line x1="40" x2="600" y1="230" y2="230" stroke="#64748b" stroke-width="1.2"/>
			<line x1="40" x2="600" y1="118" y2="118" stroke="#cbd5e1" stroke-dasharray="4 4"/>
			${rects}
			<path d="M40 214 C 180 205, 330 212, 430 196 S 540 60, 600 36" fill="none" stroke="#173f8a" stroke-width="3"/>
			<text x="44" y="252" font-size="11" fill="#475569">Year 1000</text>
			<text x="280" y="252" font-size="11" fill="#475569">1500</text>
			<text x="540" y="252" font-size="11" fill="#475569">2025</text>
			<text x="48" y="226" font-size="11" fill="#475569">0 °C</text>
		</svg></div>`
	await page.setContent(html)
	const file = path.join(TMP_DIR, 'chart.png')
	await page.locator('div').first().screenshot({ path: file })
	await browser.close()
	return fs.readFileSync(file)
}

// ---------------------------------------------------------------------------
// Shots
// ---------------------------------------------------------------------------

// 1. Highlight text -> popup with context, role dropdown and finished result.
async function shot1() {
	chatScript = () => ({ chunks: sseLinesOpenAi(splitChunks(RESULT_TEXT, 24)), delayMs: 8 })
	const { context, worker, extensionId, userDataDir } = await launchExt()
	try {
		const article = await context.newPage()
		await article.goto('https://daily-atlas.example/opinion/medieval-warm-period')
		await article.evaluate(() => {
			const r = document.createRange()
			r.selectNodeContents(document.getElementById('claim'))
			const s = window.getSelection()
			s.removeAllRanges()
			s.addRange(r)
		})
		const tabId = await getTabId(worker, 'https://daily-atlas.example')
		const popup = await openPopup(context, extensionId, tabId)
		await saveEndpoint(popup, makeEp({}))
		await saveWordCount(popup, 60)
		await popup.waitForSelector('[data-testid="popup-page-text"]')
		await popup.click('[data-testid="popup-context-details"] summary')
		await popup.fill(
			'[data-testid="popup-context"]',
			'Opinion column, 2026: compare regional proxy records with global mean temperature.',
		)
		await popup.selectOption('[data-testid="popup-role-select"]', 'scientist')
		await popup.click('[data-testid="popup-context-details"] summary')
		await popup.selectOption('[data-testid="popup-role-select"]', 'scientist')
		await popup.waitForTimeout(350)
		await startRunAndWait(popup, tabId, ['FINISHED'])
		await popup.waitForSelector('[data-testid="result-copy-btn"]')
		await popup.waitForTimeout(250)
		const shot = await snapEl(popup.locator('.fs-popup'), 's1-popup')
		const p = fit(shot, 456, 756)
		const x = 806 + (430 - p.w) / 2
		const y = (H - p.h) / 2
		const left = `
			<div style="position:absolute;left:48px;top:32px;width:724px">
				${brandHtml}
				<h1>Fact-check any claim<br>right where you read it</h1>
				<p class="sub" style="width:700px">Highlight text on any page, optionally add background context and get an analysis from the AI model you choose.</p>
			</div>
			<div class="browser" style="position:absolute;left:48px;top:308px;width:724px;height:446px">
				${browserBar('https://daily-atlas.example/opinion/medieval-warm-period')}
				<div style="padding:18px 26px;position:relative">
					<div style="font-size:11px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;color:#173f8a">Climate Desk · Opinion</div>
					<div style="font-family:'Noto Serif Display',serif;font-size:24px;font-weight:700;line-height:1.2;margin-top:5px;color:#182333">"Medieval vineyards prove CO₂ isn't the culprit"</div>
					<div style="font-size:12px;color:#7a8696;margin:5px 0 10px">Guest column · June 2026</div>
					<p style="font-family:Georgia,serif;font-size:14.5px;line-height:1.5;color:#263241;margin-bottom:8px">A viral op-ed is making the rounds again this week, reviving a familiar argument:</p>
					<p style="font-family:Georgia,serif;font-size:15px;line-height:1.5;color:#10233f;background:#cde0ff;padding:4px 6px;margin:0;border-radius:3px;display:inline">CO₂ can't be driving climate change — the Medieval Warm Period was warmer than today, and Earth survived just fine.</p>
					<div style="margin-top:14px;display:inline-flex;align-items:center;gap:8px;font-size:13px;color:#334b6b;background:#eef3fc;border:1px solid #d6e2f5;padding:6px 11px;border-radius:8px">
						<img src="${icon128}" style="width:18px;height:18px"> Or right-click anywhere on the page for region selection
					</div>
				</div>
				${contextMenuHtml({ active: 'content' })}
			</div>`
		const html = `${left}<div class="popup-frame" style="position:absolute;left:${x}px;top:${y}px;width:${p.w}px;height:${p.h}px"><img src="${p.url}" style="width:${p.w}px;height:${p.h}px"></div>`
		await renderSlide(context, html, '1-highlight-and-check-1280x800.png')
	} finally {
		await closeExt(context, userDataDir)
	}
}

// 2. Real on-page region pick (text + image) plus context pick via Select context.
async function shot2() {
	const { context, worker, extensionId, userDataDir } = await launchExt()
	try {
		const article = await context.newPage()
		await article.setViewportSize({ width: 1280, height: 1000 })
		await article.goto('https://daily-atlas.example/mixed/climate-analysis?compact=1')
		await article.bringToFront()
		const tabId = await getTabId(worker, 'https://daily-atlas.example')
		const popup = await openPopup(context, extensionId, tabId)
		await saveEndpoint(popup, makeEp({ title: 'GPT-4o Vision', model: 'gpt-4o' }))
		await article.bringToFront()

		// Real region pick from #claim to #pic -> common parent #region-box (text + image).
		const claimBox = await article.locator('#claim').boundingBox()
		const picBox = await article.locator('#pic').boundingBox()
		await send(popup, { type: 'startRegionPick', tabId, role: 'input' })
		await article.waitForTimeout(200)
		await article.mouse.move(claimBox.x + 40, claimBox.y + 12)
		await article.mouse.down()
		await article.mouse.move(picBox.x + picBox.width * 0.6, picBox.y + picBox.height * 0.5, {
			steps: 8,
		})
		await article.waitForTimeout(150)

		// Capture the REAL page with the extension's region-pick outline.
		const liveShot = path.join(TMP_DIR, 's2-region-pick-live.png')
		await article.screenshot({
			path: liveShot,
			clip: { x: 10, y: 12, width: 730, height: 330 },
		})
		await article.mouse.up()

		// Wait for the picked text + image to arrive in the popup draft.
		await popup.bringToFront()
		await popup.waitForSelector('[data-testid="popup-media-preview"] img', { timeout: 15000 })
		await popup.waitForTimeout(400)

		// Second real region pick targeting context ("📌 Select context").
		const refTitle = await article.locator('#ref-title').boundingBox()
		const refBody = await article.locator('#ref-body').boundingBox()
		await send(popup, { type: 'startRegionPick', tabId, role: 'context' })
		await article.bringToFront()
		await article.waitForTimeout(150)
		await article.mouse.move(refTitle.x + 12, refTitle.y + 8)
		await article.mouse.down()
		await article.mouse.move(refBody.x + refBody.width * 0.8, refBody.y + refBody.height * 0.5, {
			steps: 6,
		})
		await article.mouse.up()
		await popup.bringToFront()
		for (let i = 0; i < 50; i++) {
			const snap = await send(popup, { type: 'getSnapshot', tabId })
			if ((snap?.draft?.context?.mediaIds ?? []).length > 0) break
			await popup.waitForTimeout(100)
		}
		await popup.waitForTimeout(350)
		await popup.evaluate(() => {
			const d = document.querySelector('[data-testid="popup-context-details"]')
			if (d && !d.open) d.open = true
		})
		await popup.waitForTimeout(200)
		const shot = await snapEl(popup.locator('.fs-popup'), 's2-popup')

		const p = fit(shot, 456, 756)
		const px = 812 + (424 - p.w) / 2
		const py = (H - p.h) / 2
		const liveImgUrl = pngDataUrl(liveShot)
		const left = `
			<div style="position:absolute;left:46px;top:28px;width:744px">
				${brandHtml}
				<h1 style="font-size:42px">Text, images &amp; context —<br>picked straight from the page</h1>
			</div>
			<div class="browser" style="position:absolute;left:46px;top:204px;width:744px;height:384px">
				${browserBar('https://daily-atlas.example/mixed/climate-analysis')}
				<div style="position:relative;width:744px;height:341px;overflow:hidden">
					<img src="${liveImgUrl}" style="width:730px;height:330px;display:block;margin-left:7px" alt="">
					${contextMenuHtml({ active: 'content' })}
				</div>
			</div>
			<div style="position:absolute;left:46px;top:606px;width:744px;display:flex;gap:14px">
				<div style="flex:1;background:#fff;border:1px solid #d6e0ee;border-radius:12px;padding:14px 16px;box-shadow:0 10px 26px rgba(16,35,63,0.07)">
					<div style="font-size:16px;font-weight:700;color:#10233f">🎯 Select content</div>
					<div style="font-size:13.5px;line-height:1.4;color:#42566f;margin-top:5px">Click &amp; drag across a paragraph, table or image — checked as your statement.</div>
				</div>
				<div style="flex:1;background:#fff;border:1px solid #d6e0ee;border-radius:12px;padding:14px 16px;box-shadow:0 10px 26px rgba(16,35,63,0.07)">
					<div style="font-size:16px;font-weight:700;color:#10233f">📌 Select context</div>
					<div style="font-size:13.5px;line-height:1.4;color:#42566f;margin-top:5px">Grab reference text and images from elsewhere on the page as extra context.</div>
				</div>
			</div>`
		const html = `${left}<div class="popup-frame" style="position:absolute;left:${px}px;top:${py}px;width:${p.w}px;height:${p.h}px"><img src="${p.url}" style="width:${p.w}px;height:${p.h}px"></div>`
		await renderSlide(context, html, '2-region-pick-images-context-1280x800.png')
	} finally {
		await closeExt(context, userDataDir)
	}
}

// 3. Cloud or local endpoints with template picker, model directory and live test.
async function shot3() {
	chatScript = () => ({ chunks: sseLinesOpenAi(['OK']), delayMs: 0 })
	const { context, extensionId, userDataDir } = await launchExt()
	try {
		const options = await context.newPage()
		await options.setViewportSize({ width: 1200, height: 1700 })
		await options.goto(`chrome-extension://${extensionId}/options.html`)
		await options.waitForSelector('[data-testid="endpoint-add"]')
		await send(options, { type: 'saveSettings', key: 'ui', value: { hasSeenIntroduction: true } })

		await options.addStyleTag({
			content:
				'main.fs-page-inner { max-width: 650px !important; padding: 16px !important; } .fs-options-header { display: none !important; }',
		})

		const epAnthropic = makeEp({
			id: 'e-anthropic',
			title: 'Claude (Anthropic)',
			url: 'https://api.anthropic.com/v1/messages',
			model: 'claude-sonnet-4-5-20250929',
			apiType: 'anthropic',
			apiKey: 'sk-ant-demo',
		})
		const epOllama = makeEp({
			id: 'e-ollama',
			title: 'Ollama (Local)',
			url: 'http://localhost:11434/v1/chat/completions',
			model: 'mistral-small',
			rolePlacement: 'inline',
			apiKey: '',
			canProcessImages: false,
		})
		const epOpenAi = makeEp({
			id: 'e-openai',
			title: 'ChatGPT',
			url: 'https://api.openai.com/v1/chat/completions',
			model: 'gpt-5',
			apiKey: 'sk-demo-key-1234',
		})
		await send(options, {
			type: 'saveSettings',
			key: 'endpoints',
			value: {
				selectedId: 'e-anthropic',
				lastUsedId: 'e-anthropic',
				list: [epOpenAi, epAnthropic, epOllama],
			},
		})
		await options.waitForTimeout(400)
		await options.click('[data-testid="endpoint-add"]')
		await options.selectOption('[data-testid="endpoint-template"]', 'openAi')
		await options.waitForSelector('[data-testid="model-picker"]', { timeout: 10000 })
		await options.fill('[data-testid="endpoint-api-key"]', 'sk-demo-1234567890abcdef')
		await options.check('[data-testid="endpoint-images"]')
		await options.click('[data-testid="endpoint-test"]')
		await options.waitForFunction(
			() => {
				const el = document.querySelector('[data-testid="endpoint-form"]')
				return el && el.textContent.includes('Answered in')
			},
			{ timeout: 10000 },
		)
		const formShot = await snapEl(options.locator('[data-testid="endpoint-form"]'), 's3-form')

		await options.addStyleTag({
			content: '[data-testid="endpoint-form"] { display: none !important; }',
		})
		await options.waitForTimeout(100)
		const cards = options.locator('[data-testid="endpoint-card"]')
		const card1 = await snapEl(cards.nth(1), 's3-card-claude')
		const card2 = await snapEl(cards.nth(2), 's3-card-ollama')

		const f = fit(formShot, 596, 752)
		const c1 = fit(card1, 552, 200)
		const c2 = fit(card2, 552, 200)
		const leftX = 40 + (600 - f.w) / 2
		const leftY = (H - f.h) / 2
		const rightX = 676
		const right = `
			<div style="position:absolute;left:${rightX}px;top:36px;width:560px">
				${brandHtml}
				<h1 style="font-size:40px;margin-top:14px">Cloud or local AI —<br>your choice</h1>
				<p class="sub" style="font-size:17.5px;margin-top:10px">Bring your own API key or run local models. Model directory loading, live latency test and built-in CORS setup helpers.</p>
				<div style="margin-top:14px;background:rgba(255,255,255,0.88);border:1px solid #d6e0ee;border-radius:10px;padding:11px 14px">
					<div style="font-size:11px;font-weight:700;letter-spacing:.09em;text-transform:uppercase;color:#5a6d86">Cloud &amp; native APIs</div>
					<div style="font-size:14.5px;font-weight:600;color:#173f8a;line-height:1.45;margin-top:2px">ChatGPT · Claude · Gemini · OpenRouter · DeepSeek · Mistral · Kimi · Qwen · MiniMax</div>
					<div style="font-size:11px;font-weight:700;letter-spacing:.09em;text-transform:uppercase;color:#5a6d86;margin-top:8px">13 local templates</div>
					<div style="font-size:14.5px;font-weight:600;color:#087443;line-height:1.45;margin-top:2px">Ollama · LM Studio · llama.cpp · vLLM · SGLang · Splash · Jan · GPT4All + more</div>
				</div>
			</div>
			<div class="card-frame" style="position:absolute;left:${rightX}px;top:${Math.min(504, H - 16 - c1.h - 14 - c2.h)}px;width:${c1.w}px;height:${c1.h}px"><img src="${c1.url}" style="width:${c1.w}px;height:${c1.h}px"></div>
			<div class="card-frame" style="position:absolute;left:${rightX}px;top:${Math.min(504, H - 16 - c1.h - 14 - c2.h) + c1.h + 14}px;width:${c2.w}px;height:${c2.h}px"><img src="${c2.url}" style="width:${c2.w}px;height:${c2.h}px"></div>`
		const html = `<div class="card-frame" style="position:absolute;left:${leftX}px;top:${leftY}px;width:${f.w}px;height:${f.h}px"><img src="${f.url}" style="width:${f.w}px;height:${f.h}px"></div>${right}`
		await renderSlide(context, html, '3-cloud-or-local-endpoints-1280x800.png')
	} finally {
		await closeExt(context, userDataDir)
	}
}

// 4. Roles, extended thinking and answer-length control.
async function shot4() {
	const reasoning =
		'Timeline: Medieval Warm Period ~950–1250 CE. Regional North Atlantic proxies vs. PAGES 2k global stacks. Compare with modern global mean.'
	const result =
		'Kant would test the maxim universally: if one warm century disproved greenhouse physics, every cold snap would disprove warming too. Global evidence still points to rising anthropogenic CO₂.'
	chatScript = (body) => {
		if (
			body &&
			Array.isArray(body.messages) &&
			JSON.stringify(body.messages).includes('Sag kurz Hallo')
		) {
			return { chunks: sseLinesAnthropic('OK'), delayMs: 0 }
		}
		return { chunks: sseLinesAnthropic(result, reasoning), delayMs: 5, anthropic: true }
	}
	const { context, worker, extensionId, userDataDir } = await launchExt()
	try {
		const options = await context.newPage()
		await options.setViewportSize({ width: 1200, height: 1100 })
		await options.goto(`chrome-extension://${extensionId}/options.html`)
		await options.waitForSelector('[data-testid="sampling-form"]')
		await send(options, { type: 'saveSettings', key: 'ui', value: { hasSeenIntroduction: true } })
		const rolesVal = {
			custom: [
				{
					id: 'Immanuel Kant',
					role: 'Answer with rigorous, categorical reasoning about duty, evidence and logical consistency.',
				},
			],
			overrides: {},
		}
		await send(options, { type: 'saveSettings', key: 'roles', value: rolesVal })
		const snap0 = await send(options, { type: 'getSnapshot', tabId: 0 })
		await send(options, {
			type: 'saveSettings',
			key: 'defaults',
			value: {
				...snap0.settings.defaults,
				roleId: 'Immanuel Kant',
				wordCount: 90,
				sampling: {
					temperature: { value: 0.3, enabled: true },
					top_p: { value: 0.9, enabled: false },
					frequency_penalty: { value: 0.2, enabled: false },
					presence_penalty: { value: 0.1, enabled: true },
				},
			},
		})
		await options.reload()
		await options.waitForSelector('[data-testid="sampling-form"]')
		await options.addStyleTag({
			content: 'main.fs-page-inner { max-width: 660px !important; padding: 16px !important; }',
		})
		await options.waitForTimeout(200)
		const samplingShot = await snapEl(
			options.locator('[data-testid="sampling-form"]'),
			's4-sampling',
		)

		const article = await context.newPage()
		await article.goto('https://daily-atlas.example/opinion/kant')
		const tabId = await getTabId(worker, 'https://daily-atlas.example')
		const popup = await openPopup(context, extensionId, tabId)
		await saveEndpoint(
			popup,
			makeEp({
				id: 'e-claude',
				title: 'Claude Sonnet',
				url: localBase + '/v1/messages',
				model: 'claude-sonnet-4-5-20250929',
				apiType: 'anthropic',
			}),
		)
		await send(popup, {
			type: 'updateDraft',
			tabId,
			patch: {
				input: {
					kind: 'text',
					text: '"Cities founded on stilts prove that sea levels cannot rise."',
					source: 'typed',
					edited: true,
				},
			},
		})
		await popup.waitForTimeout(300)
		await popup.check('[data-testid="popup-thinking-toggle"]')
		await startRunAndWait(popup, tabId, ['FINISHED'])
		await popup.waitForSelector('[data-testid="popup-thinking-details"]')
		await popup.locator('[data-testid="popup-thinking-details"] summary').click()
		await popup.waitForTimeout(200)
		const popShot = await snapEl(popup.locator('.fs-popup'), 's4-popup')

		const f = fit(samplingShot, 566, 470)
		const p = fit(popShot, 436, 756)
		const left = `
			<div style="position:absolute;left:44px;top:32px;width:616px">
				${brandHtml}
				<h1 style="font-size:42px;margin-top:14px">Roles, reasoning &amp;<br>answer length — your call</h1>
				<p class="sub" style="font-size:18.5px;margin-top:12px">Built-in and custom personas, editable master prompt, extended thinking and fine-tuned sampling parameters.</p>
				<div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:16px">
					<span style="background:#e5edff;color:#173f8a;font-size:13px;font-weight:700;padding:5px 11px;border-radius:999px">satirist</span>
					<span style="background:#e5edff;color:#173f8a;font-size:13px;font-weight:700;padding:5px 11px;border-radius:999px">scientist</span>
					<span style="background:#e5f6ee;color:#087443;font-size:13px;font-weight:700;padding:5px 11px;border-radius:999px">Immanuel Kant (custom)</span>
				</div>
			</div>
			<div class="card-frame" style="position:absolute;left:44px;top:296px;width:${f.w}px;height:${f.h}px"><img src="${f.url}" style="width:${f.w}px;height:${f.h}px"></div>`
		const px = 826 + (412 - p.w) / 2
		const py = (H - p.h) / 2
		const html = `${left}<div class="popup-frame" style="position:absolute;left:${px}px;top:${py}px;width:${p.w}px;height:${p.h}px"><img src="${p.url}" style="width:${p.w}px;height:${p.h}px"></div>`
		await renderSlide(context, html, '4-roles-thinking-length-1280x800.png')
	} finally {
		await closeExt(context, userDataDir)
	}
}

// 5. Privacy, background streaming, toolbar badge and 5 interface languages.
async function shot5() {
	const longParts = [
		'Verdict: False. ',
		'Global mean sea level has ',
		'risen about 20 cm since ',
		'1900 and the rate is ',
		'accelerating as glaciers ',
		'and ice sheets lose mass…',
	]
	chatScript = () => ({ chunks: sseLinesOpenAi(longParts), delayMs: 1400 })

	const { context, worker, extensionId, userDataDir } = await launchExt()
	try {
		const options = await context.newPage()
		await options.setViewportSize({ width: 1200, height: 1100 })
		await options.goto(`chrome-extension://${extensionId}/options.html`)
		await options.waitForSelector('#privacy-panel')
		await send(options, { type: 'saveSettings', key: 'ui', value: { hasSeenIntroduction: true } })
		await options.addStyleTag({
			content: 'main.fs-page-inner { max-width: 650px !important; padding: 16px !important; }',
		})
		await options.waitForTimeout(150)
		const privacyShot = await snapEl(options.locator('section#privacy'), 's5-privacy')
		const langShot = await snapEl(options.locator('section#language'), 's5-language')

		const article = await context.newPage()
		await article.goto('https://daily-atlas.example/opinion/sea-level')
		const tabId = await getTabId(worker, 'https://daily-atlas.example')
		const popup = await openPopup(context, extensionId, tabId)
		await saveEndpoint(popup, makeEp({ title: 'ChatGPT', model: 'gpt-5' }))
		await saveWordCount(popup, 50)
		await popup.fill(
			'[data-testid="popup-input"]',
			'Sea levels cannot be rising because my local harbour looks the same as in 1995.',
		)
		await popup.waitForTimeout(350)
		await popup.click('[data-testid="popup-check-btn"]')
		await popup.waitForSelector('[data-testid="popup-result"]')
		for (let i = 0; i < 60; i++) {
			const snap = await send(popup, { type: 'getSnapshot', tabId })
			const st = snap?.draft?.result?.state
			const txt = snap?.draft?.result?.text ?? ''
			if (st === 'STREAMING' && txt.length > 45) break
			await popup.waitForTimeout(100)
		}
		await popup.waitForTimeout(120)
		const popShot = await snapEl(popup.locator('.fs-popup'), 's5-popup')

		const pv = fit(privacyShot, 604, 999)
		const lv = fit(langShot, 604, 999)
		const p = fit(popShot, 436, 752)
		const pvY = 246
		const badgeY = pvY + pv.h + 14
		const lvY = badgeY + 106 + 14
		const left = `
			<div style="position:absolute;left:44px;top:26px;width:636px">
				${brandHtml}
				<h1 style="font-size:39px;margin-top:12px">Private by design.<br>Runs in the background.</h1>
				<p class="sub" style="font-size:17px;width:625px;margin-top:8px">Close the popup — your check keeps streaming. Cancel anytime and keep the partial answer.</p>
			</div>
			<div class="card-frame" style="position:absolute;left:44px;top:${pvY}px;width:${pv.w}px;height:${pv.h}px"><img src="${pv.url}" style="width:${pv.w}px;height:${pv.h}px"></div>
			<div style="position:absolute;left:44px;top:${badgeY}px;width:${pv.w}px;background:rgba(255,255,255,0.92);border:1px solid #d6e0ee;border-radius:12px;padding:10px 16px;box-shadow:0 10px 26px rgba(16,35,63,0.07)">
				<div style="font-size:11px;font-weight:700;letter-spacing:.09em;text-transform:uppercase;color:#5a6d86;margin-bottom:6px">Toolbar badge &amp; per-tab results</div>
				<div style="display:flex;align-items:center;gap:12px">
					<div style="position:relative;flex-shrink:0"><img src="${icon128}" style="width:34px;height:34px;border-radius:8px;display:block"><span style="position:absolute;bottom:-5px;right:-12px;background:#173f8a;color:#fff;font-size:11px;font-weight:700;padding:0 5px;border-radius:4px;line-height:15px">…</span></div>
					<div style="font-size:13.5px;line-height:1.38;color:#2a3d55">Badge <b>“…”</b> shows an active run or unread result — separate drafts and results per browser tab.</div>
				</div>
			</div>
			<div class="card-frame" style="position:absolute;left:44px;top:${lvY}px;width:${lv.w}px;height:${lv.h}px"><img src="${lv.url}" style="width:${lv.w}px;height:${lv.h}px"></div>`
		const px = 812 + (424 - p.w) / 2
		const py = (H - p.h) / 2
		const html = `${left}<div class="popup-frame" style="position:absolute;left:${px}px;top:${py}px;width:${p.w}px;height:${p.h}px"><img src="${p.url}" style="width:${p.w}px;height:${p.h}px"></div>`
		await renderSlide(context, html, '5-privacy-background-languages-1280x800.png')
	} finally {
		await closeExt(context, userDataDir)
	}
}

try {
	chartPngBuf = await makeChartPng()
	await shot1()
	await shot2()
	await shot3()
	await shot4()
	await shot5()
} finally {
	httpServer.close()
	fs.rmSync(TMP_DIR, { recursive: true, force: true })
}
