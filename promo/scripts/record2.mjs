/**
 * Deterministic frame-by-frame recording of Fact Spreader Video 2 (Installation & Configuration).
 *
 * - Real extension work/dist-chrome in a fresh Playwright Chromium profile.
 * - Real options.html UI for S1–S9; first saved endpoint becomes active; real S10 check on Pulse.
 * - Service-worker fetch interception so real provider URLs stay visible while /models, endpoint
 *   test and chat streams are answered locally (no real API keys, no external traffic).
 * - Stage compositor (stage2.html) for dropdown overlays, callouts, rings, cursor, subtitles, end card.
 *
 * Usage:
 *   node scripts/record2.mjs --stills
 *   node scripts/record2.mjs
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const require = createRequire('/Users/caboe/project/browser-fact/work/package.json')
const { chromium } = require('playwright')

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url))
const PROMO = path.resolve(SCRIPT_DIR, '..')
const WORK = path.resolve(PROMO, '..', 'work')
const EXT_PATH = path.join(WORK, 'dist-chrome')
const BUILD = path.join(PROMO, 'build')
const FRAMES_DIR = path.join(BUILD, 'frames-v2')
const STILLS_DIR = path.join(BUILD, 'stills-v2')
const TIMELINE_PATH = path.join(BUILD, 'timeline-v2.json')

const STILLS_ONLY = process.argv.includes('--stills')

const FPS = 30
const CLAIM_TEXT =
	'Greenland is called Greenland because it used to be completely green. So much for man-made climate change.'
const RESULT =
	'Verdict: Misleading.\n\n' +
	'Erik the Red named it "Greenland" around 985 AD, according to the sagas partly to attract settlers. ' +
	'Most of the island has been covered by ice for hundreds of thousands of years, so it was never completely green. ' +
	"Today's rapid warming is driven by human CO2, not natural cycles."
const DEMO_KEY = 'sk-demo-1234567890abcdefghij'
const MODEL_PICK = 'gpt-4o-mini'

const PLAT_URL = 'http://pulse.example:4173/'
const POPUP_X = 1200
const POPUP_Y = 44
const POPUP_W = 388

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

function easeInOutCubic(x) {
	const t = Math.max(0, Math.min(1, x))
	return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2
}
function easeOutCubic(x) {
	const t = Math.max(0, Math.min(1, x))
	return 1 - Math.pow(1 - t, 3)
}
const lerp = (a, b, k) => a + (b - a) * k

function makeCam(z, px, py, sx, sy) {
	return { z, tx: sx - z * px, ty: sy - z * py }
}
function lerpCam(a, b, k) {
	return { z: lerp(a.z, b.z, k), tx: lerp(a.tx, b.tx, k), ty: lerp(a.ty, b.ty, k) }
}
function p2s(cam, px, py) {
	return { x: cam.z * px + cam.tx, y: cam.z * py + cam.ty }
}
function lerpPt(a, b, k) {
	return { x: lerp(a.x, b.x, k), y: lerp(a.y, b.y, k) }
}

// Split RESULT into deterministic stream chunks
const FIRST_PIECE = 'Verdict: Misleading.\n\n'
const restTokens = RESULT.slice(FIRST_PIECE.length).match(/\S+\s*/g) || []
const STREAM_PIECES = [FIRST_PIECE]
for (let i = 0; i < restTokens.length; i += 3) STREAM_PIECES.push(restTokens.slice(i, i + 3).join(''))
const CUM_CHARS = []
let cumAcc = 0
for (const p of STREAM_PIECES) {
	cumAcc += p.length
	CUM_CHARS.push(cumAcc)
}

function buildSelectHtml(items) {
	return items
		.map((it) => {
			if (it.type === 'group') return `<div class="sg">${escapeHtml(it.label)}</div>`
			return `<div class="si${it.selected ? ' sel' : ''}" data-idx="${it.idx}">${escapeHtml(it.label)}</div>`
		})
		.join('')
}
function escapeHtml(s) {
	return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

// ---------------------------------------------------------------------------
// Service worker fetch mock (installed on extension service worker)
// ---------------------------------------------------------------------------
async function installFetchMockRobust(worker, streamPieces) {
	await worker.evaluate((pieces) => {
		globalThis.__fsPieces = pieces
		if (!globalThis.__fsCredits) globalThis.__fsCredits = 0
		globalThis.__fsReleases = globalThis.__fsReleases || []
		globalThis.__fsReleaseNext = () => {
			globalThis.__fsCredits++
			for (const fn of globalThis.__fsReleases.splice(0)) {
				if (!fn()) break
			}
		}
		if (globalThis.__fsMockV2Robust) return
		globalThis.__fsMockV2Robust = true

		const origFetch = globalThis.fetch.bind(globalThis)
		globalThis.fetch = async (input, init) => {
			const url = String(typeof input === 'string' ? input : input && input.url ? input.url : '')
			if (!url.includes('api.openai.com')) return origFetch(input, init)
			let rawBody = ''
			if (init && typeof init.body === 'string') rawBody = init.body
			else if (typeof input?.text === 'function') rawBody = await input.clone().text()
			const enc = new TextEncoder()

			if (url.includes('/models')) {
				const ids = ['gpt-4o-mini', 'gpt-5-mini', 'gpt-5', 'gpt-4.1-mini', 'gpt-4.1', 'gpt-4o']
				return new Response(JSON.stringify({ object: 'list', data: ids.map((id) => ({ id })) }), {
					status: 200,
					headers: { 'content-type': 'application/json' },
				})
			}

			if (rawBody.includes('Sag kurz Hallo')) {
				await new Promise((r) => setTimeout(r, 850))
				const line = 'data: ' + JSON.stringify({ choices: [{ delta: { content: 'Hello!' } }] }) + '\n\n'
				const bodyStream = new ReadableStream({
					start(c) {
						c.enqueue(enc.encode(line))
						c.enqueue(enc.encode('data: [DONE]\n\n'))
						c.close()
					},
				})
				return new Response(bodyStream, { status: 200, headers: { 'content-type': 'text/event-stream' } })
			}

			// Gated chunk stream with credits + pending resolvers (never drops early releases)
			let idx = 0
			const stream = new ReadableStream({
				pull(controller) {
					if (idx >= pieces.length) return
					const pump = () => {
						if (idx >= pieces.length || globalThis.__fsCredits <= 0) return false
						globalThis.__fsCredits--
						const piece = pieces[idx++]
						controller.enqueue(
							enc.encode('data: ' + JSON.stringify({ choices: [{ delta: { content: piece } }] }) + '\n\n'),
						)
						if (idx >= pieces.length) {
							controller.enqueue(enc.encode('data: [DONE]\n\n'))
							controller.close()
						}
						return true
					}
					if (!pump()) {
						globalThis.__fsReleases.push(pump)
					}
				},
			})
			return new Response(stream, {
				status: 200,
				headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' },
			})
		}
	}, streamPieces)
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------
async function main() {
	const timeline = JSON.parse(fs.readFileSync(TIMELINE_PATH, 'utf8'))
	const scenes = timeline.scenes
	const S = Object.fromEntries(scenes.map((s) => [s.scene, s]))
	const localVE = (n) => {
		const s = S[n]
		return s.audioStartAbs - s.start + s.audioDuration
	}

	const udd = fs.mkdtempSync(path.join(os.tmpdir(), 'fs-promo2-prof-'))
	const ctx = await chromium.launchPersistentContext(udd, {
		headless: true,
		channel: 'chromium',
		viewport: { width: 1920, height: 1080 },
		deviceScaleFactor: 1,
		locale: 'en-US',
		permissions: ['clipboard-read', 'clipboard-write'],
		args: [
			'--disable-extensions-except=' + EXT_PATH,
			'--load-extension=' + EXT_PATH,
			'--lang=en-US',
			'--host-resolver-rules=MAP pulse.example 127.0.0.1',
		],
	})

	const stageHolder = { browser: null }
	const cleanup = async () => {
		if (stageHolder.browser) await stageHolder.browser.close().catch(() => {})
		await ctx.close().catch(() => {})
	}
	process.on('SIGINT', async () => {
		await cleanup()
		process.exit(1)
	})

	try {
		let worker = ctx.serviceWorkers().find((w) => w.url().includes('background.js'))
		if (!worker) worker = await ctx.waitForEvent('serviceworker', { timeout: 30000 })
		const extId = new URL(worker.url()).host
		await installFetchMockRobust(worker, STREAM_PIECES)
		const ensureMock = () => installFetchMockRobust(worker, STREAM_PIECES)
		const releaseStream = async () => {
			await ensureMock()
			await worker.evaluate(() => globalThis.__fsReleaseNext && globalThis.__fsReleaseNext())
		}

		// Options page (auto-opened on install or opened explicitly)
		let options = ctx.pages().find((p) => p.url().includes('options.html'))
		if (!options) options = await ctx.newPage()
		await options.bringToFront()
		await options.setViewportSize({ width: 1920, height: 1080 })
		await options.goto(`chrome-extension://${extId}/options.html#intro`, { waitUntil: 'load' })
		await options.waitForSelector('[data-testid="intro"]')
		await options.evaluate(() => {
			// Prevent native smooth scrolling from racing our frame-driven scroll
			Element.prototype.scrollIntoView = function () {}
		})
		const optCdp = await ctx.newCDPSession(options)
		await optCdp.send('Emulation.setDeviceMetricsOverride', {
			width: 1920,
			height: 1080,
			deviceScaleFactor: 1.5,
			mobile: false,
		})

		// Pulse feed tab prepared in background for scene 10
		const feed = await ctx.newPage()
		await feed.setViewportSize({ width: 1920, height: 1080 })
		await feed.goto(PLAT_URL, { waitUntil: 'load' })
		await feed.waitForSelector('[data-testid="target-claim"]')
		const feedCdp = await ctx.newCDPSession(feed)
		await feedCdp.send('Emulation.setDeviceMetricsOverride', {
			width: 1920,
			height: 1080,
			deviceScaleFactor: 1.5,
			mobile: false,
		})
		const feedTabId = await worker.evaluate(async (u) => {
			const tabs = await chrome.tabs.query({})
			return tabs.find((t) => (t.url || '').startsWith(u))?.id ?? null
		}, PLAT_URL)
		const claimBox0 = await feed.locator('[data-testid="target-claim"]').boundingBox()
		const TARGET_SCROLL = Math.round(claimBox0.y - 298)
		const claimBox = { ...claimBox0, y: claimBox0.y - TARGET_SCROLL }
		const claimStartPage = { x: claimBox.x + 4, y: claimBox.y + 22 }
		const claimEndPage = { x: claimBox.x + claimBox.width - 6, y: claimBox.y + claimBox.height - 12 }
		await feed.bringToFront()
		await options.bringToFront()

		let popup = null
		let popupCdp = null

		// Stage browser
		const stageBrowser = await chromium.launch({ headless: true })
		stageHolder.browser = stageBrowser
		const stagePage = await stageBrowser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 })
		const stageCdp = await stagePage.context().newCDPSession(stagePage)

		const b64 = (p) => fs.readFileSync(p).toString('base64')
		const fontCss = `
@font-face { font-family: 'Noto Sans'; src: url('data:font/woff2;base64,${b64(path.join(WORK, 'dist-chrome/fonts/noto-sans-latin.woff2'))}') format('woff2'); font-weight: 100 900; }
@font-face { font-family: 'Noto Serif Display'; src: url('data:font/woff2;base64,${b64(path.join(WORK, 'dist-chrome/fonts/noto-serif-display-latin.woff2'))}') format('woff2'); font-weight: 400 800; }
@font-face { font-family: 'DejaVu Serif'; src: url('data:font/woff2;base64,${b64(path.join(WORK, 'dist-chrome/fonts/dejavu-serif-bold-latin.woff2'))}') format('woff2'); font-weight: 700; }
`
		let html = fs.readFileSync(path.join(SCRIPT_DIR, 'stage2.html'), 'utf8')
		html = html
			.replace('/*__FONT_CSS__*/', fontCss)
			.replaceAll('__LOGO_DATA_URI__', () => 'data:image/svg+xml;base64,' + b64(path.join(WORK, 'dist-chrome/brand/Fact-Spreader_Logo_RGB-Haken.svg')))
			.replaceAll('__ICON_DATA_URI__', () => 'data:image/png;base64,' + b64(path.join(WORK, 'dist-chrome/favicon-128.png')))
		await stagePage.setContent(html, { waitUntil: 'load' })

		// -------------------------------------------------------------------
		// Pure scroll controller (deterministic given action timeline)
		// -------------------------------------------------------------------
		const scrollAnims = [] // {t0, dur, y0, y1}
		function scrollYAt(t) {
			let y = 0
			for (const a of scrollAnims) {
				if (t < a.t0) break
				if (t >= a.t0 + a.dur) y = a.y1
				else y = lerp(a.y0, a.y1, easeInOutCubic((t - a.t0) / a.dur))
			}
			return y
		}

		// Document coords of element: {x, y(doc), w, h}
		async function docRectOf(sel) {
			return await options.evaluate((s) => {
				const el = document.querySelector(s)
				if (!el) return null
				const r = el.getBoundingClientRect()
				return { x: r.x, y: r.top + window.scrollY, w: r.width, h: r.height }
			}, sel)
		}
		async function docRectByText(selector, text) {
			return await options.evaluate(
				({ selector, text }) => {
					const els = Array.from(document.querySelectorAll(selector))
					const el = els.find((e) => (e.textContent || '').trim() === text || (e.textContent || '').trim().startsWith(text))
					if (!el) return null
					const r = el.getBoundingClientRect()
					return { x: r.x, y: r.top + window.scrollY, w: r.width, h: r.height }
				},
				{ selector, text },
			)
		}
		const d2s = (docR, t) => {
			const cam = camAt(t)
			return p2s(cam, docR.x, docR.y - scrollYAt(t))
		}
		const dCenter = (docR, t, fx = 0.5, fy = 0.5) => {
			const cam = camAt(t)
			return p2s(cam, docR.x + docR.w * fx, docR.y + docR.h * fy - scrollYAt(t))
		}
		function docBoxScreen(docR, t) {
			const cam = camAt(t)
			const p = p2s(cam, docR.x, docR.y - scrollYAt(t))
			return { x: p.x, y: p.y, w: docR.w * cam.z, h: docR.h * cam.z }
		}

		const actions = []
		const addAction = (t, fn, label = '') => actions.push({ t, fn, label })
		const scheduleScroll = (t, selector, viewportY, dur) => {
			addAction(
				t,
				async () => {
					const r = await docRectOf(selector)
					if (!r) throw new Error('Scroll target missing: ' + selector)
					const maxY = await options.evaluate(() => document.documentElement.scrollHeight - window.innerHeight)
					const y0 = scrollYAt(t)
					const y1 = Math.max(0, Math.min(maxY, r.y - viewportY))
					scrollAnims.push({ t0: t, dur, y0, y1 })
					scrollAnims.sort((a, b) => a.t0 - b.t0)
				},
				`scroll ${selector}`,
			)
		}

		// Store camera (identity for options, feed cam for S10 bridge)
		const camIdentity = makeCam(1, 960, 540, 960, 540)
		const camFeed = makeCam(1.08, 960, 330, 960, 330)
		const camSide = makeCam(1.06, 850, 330, 610, 340)
		function camAt(t) {
			if (t < S[10].start) return camIdentity
			const lt = t - S[10].start
			if (lt < 4.3) return camFeed
			return lerpCam(camFeed, camSide, easeInOutCubic((lt - 4.3) / 1.1))
		}

		// -------------------------------------------------------------------
		// Geometry measurements collected during choreography
		// -------------------------------------------------------------------
		const m = {
			introStartBtn: null, // doc rect
			navEndpointsBtn: null,
			addBtn: null,
			tplSelect: null,
			keyInput: null,
			keyHint: null,
			loadBtn: null,
			modelSelect: null,
			testBtn: null,
			testMsg: null,
			saveBtn: null,
			selectedBadge: null,
			endCard: null,
			localHint: null,
			langSelect: null,
			roleSelect: null,
			wordInput: null,
			sampSave: null,
			checkBtnPopup: null,
			popupH: 565,
			copyBtnPopup: null,
		}

		// Dropdown sessions appended chronologically by actions
		const ddSessions = []
		async function openDropdown(t, selector, keyPrefix, targetRowFilter = null) {
			await options.evaluate((s) => document.querySelector(s)?.focus(), selector)
			const docR = await docRectOf(selector)
			const data = await options.evaluate((s) => {
				const sel = document.querySelector(s)
				const items = []
				let idx = 0
				for (const child of Array.from(sel.children)) {
					if (child.tagName === 'OPTGROUP') {
						items.push({ type: 'group', label: child.label })
						for (const o of Array.from(child.children)) {
							items.push({ type: 'option', value: o.value, label: o.textContent, idx: idx++, selected: o.selected })
						}
					} else if (child.tagName === 'OPTION') {
						items.push({ type: 'option', value: child.value, label: child.textContent, idx: idx++, selected: child.selected })
					}
				}
				return { items }
			}, selector)
			const html = buildSelectHtml(data.items)
			const openKey = ddSessions.length + 1
			// Render offscreen to measure offsets
			await stagePage.evaluate(([h, k]) => window.__renderSelect({ visible: true, html: h, openKey: k, x: -2000, y: 0, width: 460, opacity: 0, scrollTop: 0, hoverItem: -1 }), [html, openKey])
			const rowOffsets = await stagePage.evaluate(() => window.__selectRowOffsets())
			const groupOffsets = await stagePage.evaluate(() => {
				const out = {}
				const so = document.getElementById('selectOverlay')
				so.style.display = 'block'
				so.querySelectorAll('.sg').forEach((n) => {
					out[n.textContent] = n.offsetTop
				})
				so.style.display = 'none'
				return out
			})
			await stagePage.evaluate(() => window.__renderSelect({ visible: false }))

			const docViewportTop = docR.y - scrollYAt(t)
			const cam = camAt(t)
			const sp = p2s(cam, docR.x, docViewportTop)
			const ddW = Math.max(440, Math.round(docR.w * cam.z))
			const ddX = Math.max(40, Math.min(1920 - ddW - 40, sp.x))
			const approxH = Math.min(370, (html.match(/<div/g) || []).length * 36 + 40)
			const selectScreenY = docR.y - scrollYAt(t)
			const ddY = selectScreenY + docR.h + 6 + approxH > 915 ? Math.max(64, selectScreenY - approxH - 6) : selectScreenY + docR.h + 6

			const sess = {
				keyPrefix,
				openKey,
				openT: t,
				closeT: t + 3,
				docR,
				ddX,
				ddY,
				ddW,
				html,
				items: data.items,
				rowOffsets,
				groupOffsets,
				cfg: null, // animation descriptor function registered by scene code
			}
			ddSessions.push(sess)
			return sess
		}

		function itemIndexByLabel(sess, label, exact = true) {
			const it = sess.items.find((i) => i.type === 'option' && i.value === label) || sess.items.find((i) => i.type === 'option' && (exact ? i.label === label : i.label.includes(label)))
			if (!it) throw new Error('Option not found: ' + label + ' in ' + sess.items.map((x) => x.label).join(', '))
			return it.idx
		}

		function ddStateAt(t) {
			let cur = null
			for (const s of ddSessions) {
				if (t < s.openT) break
				cur = s
			}
			if (!cur || t < cur.openT || t >= cur.closeT) return { visible: false }
			if (!cur.cfg) return { visible: false }
			const c = cur.cfg(t - cur.openT)
			return {
				visible: c.opacity > 0.01,
				html: cur.html,
				openKey: cur.openKey,
				x: cur.ddX,
				y: cur.ddY,
				width: cur.ddW,
				opacity: c.opacity,
				scrollTop: c.scrollTop || 0,
				hoverItem: c.hoverItem ?? -1,
			}
		}
		function ddRowScreen(t, label) {
			let cur = null
			for (const s of ddSessions) {
				if (t < s.openT) break
				cur = s
			}
			const idx = itemIndexByLabel(cur, label)
			const d = cur.cfg(t - cur.openT)
			const ro = cur.rowOffsets[idx]
			return { x: cur.ddX + cur.ddW * 0.42, y: cur.ddY + ro.top - (d.scrollTop || 0) + ro.h / 2 }
		}

		// General smooth cursor helper between timed waypoints
		function makeWaypointCursor(waypoints) {
			// waypoints: sorted [{t, x, y, style?, pressed?, opacity?}] (absolute video time or local? use local per scene externally)
			return (t) => {
				if (t <= waypoints[0].t) return { ...waypoints[0], pressed: waypoints[0].pressed || false, opacity: waypoints[0].opacity ?? 1 }
				for (let i = 0; i < waypoints.length - 1; i++) {
					const a = waypoints[i]
					const b = waypoints[i + 1]
					if (t >= a.t && t <= b.t) {
						const k = b.t === a.t ? 1 : easeInOutCubic((t - a.t) / (b.t - a.t))
						return {
							x: lerp(a.x, b.x, k),
							y: lerp(a.y, b.y, k),
							style: a.style || 'arrow',
							pressed: Boolean(b.pressedWindow && t >= b.pressedWindow[0] && t <= b.pressedWindow[1]),
							opacity: lerp(a.opacity ?? 1, b.opacity ?? 1, k),
						}
					}
				}
				const last = waypoints[waypoints.length - 1]
				return { ...last, style: last.style || 'arrow', pressed: false, opacity: last.opacity ?? 1 }
			}
		}

		// Dynamic cursor segments defined per scene as functions of local time (return screen coords)
		const sceneCursorFns = {}

		// -------------------------------------------------------------------
		// Ring & callout schedules (pure functions of t using stored docRects)
		// -------------------------------------------------------------------
		const ringSchedule = [] // {t0, t1, getBox(t), fade}
		const addRing = (t0, t1, getBox) => ringSchedule.push({ t0, t1, getBox })
		const ringAt = (t) => {
			const r = ringSchedule.find((r) => t >= r.t0 && t < r.t1)
			if (!r) return { opacity: 0 }
			const box = r.getBox(t)
			if (!box) return { opacity: 0 }
			const op = Math.min(1, (t - r.t0) / 0.3, (r.t1 - t) / 0.35)
			return { x: box.x - 8, y: box.y - 6, w: box.w + 16, h: box.h + 12, opacity: Math.max(0, op) * 0.95 }
		}

		const calloutSchedule = [] // {t0, t1, x, y, html}
		const addCallout = (t0, t1, x, y, html) => calloutSchedule.push({ t0, t1, x, y, html })
		const calloutAt = (t) => {
			const c = calloutSchedule.find((c) => t >= c.t0 && t < c.t1)
			if (!c) return { opacity: 0 }
			const op = Math.min(1, (t - c.t0) / 0.35, (c.t1 - t) / 0.35)
			return { opacity: Math.max(0, op), x: c.x, y: c.y, ty: (1 - easeOutCubic(Math.min(1, (t - c.t0) / 0.4))) * 12, html: c.html }
		}

		// Click ripples
		const ripples = []
		const addRippleAction = (t, posFn) => {
			addAction(t, async () => {
				const p = posFn ? posFn(t) : cursorAt(t)
				ripples.push({ x: p.x, y: p.y, t })
			}, 'ripple')
		}

		// -------------------------------------------------------------------
		// SCENE 1: Store intro -> auto-opened Welcome tab
		// -------------------------------------------------------------------
		m.introStartBtn = await docRectOf('[data-testid="intro-start"]')
		sceneCursorFns[1] = (lt, t) => {
			const end = dCenter(m.introStartBtn, t, 0.35, 0.4)
			const startP = { x: end.x - 120, y: end.y + 40 }
			const k = easeInOutCubic((lt - 2.4) / 2.4)
			return { ...lerpPt(startP, end, k), style: 'arrow', pressed: false, opacity: lt < 2.4 ? 0 : Math.min(1, (lt - 2.4) / 0.5) }
		}

		// -------------------------------------------------------------------
		// SCENE 2: Welcome & privacy -> click "Let's get started"
		// -------------------------------------------------------------------
		const s2ClickT = Math.min(S[2].duration - 1.2, localVE(2) - 0.15)
		addCallout(S[2].start + 0.5, S[2].start + s2ClickT - 0.4, 28, 170, 'Your own AI endpoint<span class="sub">No Fact Spreader account. Keys stay in your browser.</span>')
		addAction(S[2].start + s2ClickT, async () => {
			m.introStartBtn = await docRectOf('[data-testid="intro-start"]')
			const pos = dCenter(m.introStartBtn, S[2].start + s2ClickT)
			ripples.push({ x: pos.x, y: pos.y, t: S[2].start + s2ClickT })
			// Compute screen pos from pre-click scrollY; element sits in upper part
			const curY = await options.evaluate(() => window.scrollY)
			const sx = m.introStartBtn.x + m.introStartBtn.w / 2
			const sy = m.introStartBtn.y - curY + m.introStartBtn.h / 2
			await options.mouse.click(sx, sy)
			await options.waitForSelector('[data-testid="intro"]', { state: 'detached', timeout: 5000 })
		}, 'dismiss intro')
		sceneCursorFns[2] = (lt, t) => {
			// Before click: gentle hover on welcome card; after click: hover over new header area
			const ltAbs = S[2].start + lt
			const btnScreen = dCenter(m.introStartBtn, S[2].start, 0.5, 0.5) // pre-click position
			const beforeStart = { x: btnScreen.x - 220, y: btnScreen.y + 50 }
			const postStart = { ...btnScreen }
			if (lt < s2ClickT - 1.4) {
				const k = easeInOutCubic(lt / (s2ClickT - 1.4))
				return { ...lerpPt(beforeStart, lerpPt(beforeStart, btnScreen, 0.75), k), style: 'arrow', pressed: false, opacity: 1 }
			}
			if (lt < s2ClickT) {
				const k = easeInOutCubic((lt - (s2ClickT - 1.4)) / 1.4)
				return { ...lerpPt(lerpPt(beforeStart, btnScreen, 0.75), btnScreen, k), style: 'arrow', pressed: lt >= s2ClickT - 0.07, opacity: 1 }
			}
			const afterP = { x: postStart.x + 90, y: postStart.y + 60 }
			return { ...lerpPt(postStart, afterP, easeInOutCubic((lt - s2ClickT) / 1.2)), style: 'arrow', pressed: false, opacity: 1 }
		}

		// -------------------------------------------------------------------
		// SCENE 3: Endpoints -> New endpoint -> Template overlay -> ChatGPT
		// -------------------------------------------------------------------
		scheduleScroll(S[3].start + 0.15, '#endpoints', 130, 1.5)
		addAction(S[3].start + 0.05, async () => {
			m.navEndpointsBtn = await docRectByText('button.fs-nav-btn', 'Endpoints')
		}, 'measure nav endpoints')
		addAction(S[3].start + 1.75, async () => {
			await options.evaluate(() => {
				const b = Array.from(document.querySelectorAll('button.fs-nav-btn')).find((x) => x.textContent.trim() === 'Endpoints')
				if (b) {
					history.replaceState(null, '', '#endpoints')
					b.focus()
				}
			})
		}, 'nav endpoints highlight')
		addAction(S[3].start + 3.9, async () => {
			m.addBtn = await docRectOf('[data-testid="endpoint-add"]')
			const curY = await options.evaluate(() => window.scrollY)
			await options.mouse.click(m.addBtn.x + m.addBtn.w / 2, m.addBtn.y - curY + m.addBtn.h / 2)
			await options.waitForSelector('[data-testid="endpoint-form"]')
			m.tplSelect = await docRectOf('[data-testid="endpoint-template"]')
			m.keyInput = await docRectOf('[data-testid="endpoint-api-key"]')
		}, 'click New endpoint')
		scheduleScroll(S[3].start + 4.2, '[data-testid="endpoint-template"]', 250, 1.1)

		let tplS3 = null
		let tplIdxChatGPT = -1
		addAction(
			S[3].start + 5.45,
			async () => {
				tplS3 = await openDropdown(S[3].start + 5.45, '[data-testid="endpoint-template"]', 'tpl3')
				tplS3.closeT = S[3].start + 8.35
				tplIdxChatGPT = itemIndexByLabel(tplS3, 'ChatGPT')
				const chatTop = tplS3.rowOffsets[tplIdxChatGPT].top
				const scrollTarget = Math.max(0, chatTop - 215)
				tplS3.cfg = (lt) => {
					const openK = Math.min(1, lt / 0.18)
					const closeK = lt > 2.7 ? Math.max(0, (lt - 2.7) / 0.2) : 0
					const scK = easeInOutCubic((lt - 0.5) / 0.85)
					const hover = lt >= 2.05 ? tplIdxChatGPT : -1
					return { opacity: openK * (1 - closeK), scrollTop: lerp(0, scrollTarget, scK), hoverItem: hover }
				}
				tplS3.chatScrollTarget = scrollTarget
			},
			'open template dropdown S3',
		)
		addAction(
			S[3].start + 8.25,
			async () => {
				await options.selectOption('[data-testid="endpoint-template"]', 'openAi')
				// Verify auto-filled URL
				const urlVal = await options.locator('[data-testid="endpoint-url"]').inputValue()
				if (!urlVal.includes('api.openai.com')) throw new Error('Template URL not filled: ' + urlVal)
				m.keyInput = await docRectOf('[data-testid="endpoint-api-key"]')
				m.keyHint = await docRectOf('.fs-field [class*="keyHint"], #endpoint-key + p') || await docRectOf('p.fs-muted')
				// Precise hint paragraph directly after key input
				m.keyHint = await options.evaluate(() => {
					const inp = document.querySelector('[data-testid="endpoint-api-key"]')
					const p = inp.parentElement.querySelector('p')
					if (!p) return null
					const r = p.getBoundingClientRect()
					return { x: r.x, y: r.top + window.scrollY, w: r.width, h: r.height }
				})
				const urlDoc = await docRectOf('[data-testid="endpoint-url"]')
				const typeDoc = await docRectOf('[data-testid="endpoint-api-type"]')
				addRing(S[3].start + 8.45, S[3].start + 10.3, (t) => {
					const a = docBoxScreen(urlDoc, t)
					const b = docBoxScreen(typeDoc, t)
					return { x: Math.min(a.x, b.x), y: a.y, w: Math.max(a.x + a.w, b.x + b.w) - Math.min(a.x, b.x), h: b.y + b.h - a.y }
				})
			},
			'select ChatGPT template',
		)
		addRippleAction(S[3].start + 8.25, (t) => ({ ...ddRowScreen(t, 'ChatGPT') }))
		addCallout(S[3].start + 8.6, S[3].start + 10.6, 28, 420, 'Auto-filled<span class="sub">URL, API type and model from template</span>')

		sceneCursorFns[3] = (lt, t) => {
			const endPrev = dCenter(m.introStartBtn, S[2].start, 0.5, 0.5)
			const navPos = m.navEndpointsBtn ? dCenter(m.navEndpointsBtn, t) : { x: 1185, y: 26 }
			const addPos = m.addBtn ? dCenter(m.addBtn, t) : navPos
			const tplSelectPos = m.tplSelect ? dCenter(m.tplSelect, t, 0.8, 0.5) : addPos
			const keyPos = m.keyInput ? dCenter(m.keyInput, t, 0.25, 0.5) : tplSelectPos
			if (lt < 1.4) return { ...lerpPt(endPrev, navPos, easeInOutCubic(lt / 1.4)), style: 'arrow', pressed: lt > 1.7 && lt < 1.9, opacity: 1 }
			if (lt < 2.8) return { ...lerpPt(navPos, addPos, easeInOutCubic((lt - 1.4) / 1.4)), style: 'arrow', pressed: lt > 3.82 && lt < 4.0, opacity: 1 }
			if (lt < 4.9) return { ...lerpPt(addPos, tplSelectPos, easeInOutCubic((lt - 2.8) / 2.1)), style: 'arrow', pressed: false, opacity: 1 }
			// Dropdown phase
			const tplBox = m.tplSelect ? dCenter(m.tplSelect, t, 0.35, 0.5) : tplSelectPos
			if (lt < 5.45) return { ...lerpPt(tplSelectPos, tplBox, easeInOutCubic((lt - 4.9) / 0.55)), style: 'arrow', pressed: false, opacity: 1 }
			const chatPos = tplS3 && lt >= 5.45 ? ddRowScreen(t, 'ChatGPT') : tplBox
			if (lt < 7.95) {
				const fromP = tplBox
				const k = easeInOutCubic((lt - 6.3) / 1.65)
				const blended = lerpPt(fromP, chatPos, k)
				return { ...blended, style: 'arrow', pressed: false, opacity: 1 }
			}
			if (lt < 8.9) return { ...chatPos, style: 'arrow', pressed: lt >= 8.18 && lt <= 8.34, opacity: 1 }
			return { ...lerpPt(chatPos, keyPos, easeInOutCubic((lt - 8.9) / 2.0)), style: 'arrow', pressed: false, opacity: 1 }
		}

		// -------------------------------------------------------------------
		// SCENE 4: API key
		// -------------------------------------------------------------------
		scheduleScroll(S[4].start + 0.05, '[data-testid="endpoint-api-key"]', 330, 1.1)
		const keyChunks = DEMO_KEY.match(/.{1,4}/g) || []
		keyChunks.forEach((part, i) => {
			const t = S[4].start + 1.85 + (i * 2.35) / keyChunks.length
			addAction(t, async () => {
				await options.locator('[data-testid="endpoint-api-key"]').pressSequentially(part)
			}, `type key chunk ${i}`)
		})
		addAction(S[4].start + 1.8, async () => {
			await options.locator('[data-testid="endpoint-api-key"]').focus()
		}, 'focus key input')
		addRing(S[4].start + 4.35, S[4].start + S[4].duration - 0.1, (t) => (m.keyHint ? docBoxScreen(m.keyHint, t) : null))
		addCallout(S[4].start + 0.5, S[4].start + S[4].duration - 0.2, 28, 200, 'Stored in your browser<span class="sub">Sent only to your chosen endpoint</span>')
		sceneCursorFns[4] = (lt, t) => {
			const keyBox = m.keyInput || { x: 450, y: 400, w: 1000, h: 44 }
			const kp = dCenter(keyBox, t, 0.3, 0.5)
			if (lt < 1.6) return { ...lerpPt(kp, kp, 1), style: 'arrow', pressed: lt >= 1.72 && lt <= 1.88, opacity: 1 }
			return { ...kp, style: 'arrow', pressed: false, opacity: 1 }
		}

		// -------------------------------------------------------------------
		// SCENE 5: Models auto-load -> pick a fast model from model picker
		// -------------------------------------------------------------------
		scheduleScroll(S[5].start + 0.05, '#model-picker-select', 320, 1.1)
		addAction(S[5].start + 0.05, async () => {
			await options.waitForSelector('#model-picker-select', { timeout: 5000 })
			m.modelSelect = await docRectOf('#model-picker-select')
		}, 'ensure model picker visible')
		let mdlSess = null
		addAction(
			S[5].start + 2.0,
			async () => {
				mdlSess = await openDropdown(S[5].start + 2.0, '#model-picker-select', 'mdl')
				mdlSess.closeT = S[5].start + 5.65
				mdlSess.cfg = (lt) => {
					const openK = Math.min(1, lt / 0.16)
					const closeK = lt > 3.4 ? Math.max(0, (lt - 3.4) / 0.2) : 0
					const hov = lt < 1.3 ? -1 : itemIndexByLabel(mdlSess, MODEL_PICK)
					return { opacity: openK * (1 - closeK), scrollTop: 0, hoverItem: hov }
				}
			},
			'open model dropdown S5',
		)
		addAction(
			S[5].start + 5.55,
			async () => {
				await options.selectOption('#model-picker-select', MODEL_PICK)
				m.modelSelect = await docRectOf('#model-picker-select')
			},
			'select model gpt-4o-mini',
		)
		addRippleAction(S[5].start + 5.55, (t) => ddRowScreen(t, MODEL_PICK))
		addRing(S[5].start + 5.75, S[5].start + S[5].duration - 0.05, (t) => (m.modelSelect ? docBoxScreen(m.modelSelect, t) : null))
		addCallout(S[5].start + 5.8, S[5].start + S[5].duration - 0.05, 28, 460, 'Fast everyday model<span class="sub">Picked from your key\'s model list</span>')
		sceneCursorFns[5] = (lt, t) => {
			const kp = m.keyInput ? dCenter(m.keyInput, t, 0.3, 0.5) : { x: 800, y: 500 }
			const sp = m.modelSelect ? dCenter(m.modelSelect, t, 0.4, 0.5) : kp
			if (lt < 1.8) return { ...lerpPt(kp, sp, easeInOutCubic(lt / 1.6)), style: 'arrow', pressed: false, opacity: 1 }
			if (lt < 5.65) {
				const rowP = lt >= 2.0 ? ddRowScreen(t, MODEL_PICK) : sp
				return { ...lerpPt(sp, rowP, easeInOutCubic((lt - 2.4) / 0.9)), style: 'arrow', pressed: lt >= 5.48 && lt <= 5.64, opacity: 1 }
			}
			return { ...sp, style: 'arrow', pressed: false, opacity: 1 }
		}

		// -------------------------------------------------------------------
		// SCENE 6: Test endpoint & Save -> Selected
		// -------------------------------------------------------------------
		scheduleScroll(S[6].start + 0.05, '[data-testid="endpoint-test"]', 430, 1.05)
		addAction(S[6].start + 0.05, async () => {
			m.testBtn = await docRectOf('[data-testid="endpoint-test"]')
			m.saveBtn = await docRectOf('[data-testid="endpoint-save"]')
		}, 'measure test & save')
		addAction(
			S[6].start + 1.85,
			async () => {
				await ensureMock()
				m.testBtn = await docRectOf('[data-testid="endpoint-test"]')
				const curY = await options.evaluate(() => window.scrollY)
				await options.mouse.click(m.testBtn.x + m.testBtn.w / 2, m.testBtn.y - curY + m.testBtn.h / 2)
				// Capture Testing... message doc rect
				const msgRect = await options.evaluate(() => {
					const p = document.querySelector('[data-testid="endpoint-form"] p[role="status"]')
					if (!p) return null
					const r = p.getBoundingClientRect()
					return { x: r.x, y: r.top + window.scrollY, w: r.width, h: r.height }
				})
				if (msgRect) m.testMsg = msgRect
			},
			'click Test endpoint',
		)
		addRippleAction(S[6].start + 1.85, (t) => dCenter(m.testBtn, t))
		addAction(
			S[6].start + 3.1,
			async () => {
				await options.waitForFunction(
					() => document.querySelector('[data-testid="endpoint-form"] p[role="status"]')?.textContent?.startsWith('Answered in'),
					null,
					{ timeout: 10000 },
				)
				m.testMsg = await options.evaluate(() => {
					const p = document.querySelector('[data-testid="endpoint-form"] p[role="status"]')
					const r = p.getBoundingClientRect()
					return { x: r.x, y: r.top + window.scrollY, w: r.width, h: r.height }
				})
			},
			'wait for Answered in ms',
		)
		addRing(S[6].start + 3.2, S[6].start + 4.7, (t) => (m.testMsg ? docBoxScreen(m.testMsg, t) : null))

		addAction(
			S[6].start + 5.65,
			async () => {
				await options.evaluate(() => {
					const inp = document.querySelector('[data-testid="endpoint-api-key"]')
					if (inp) inp.blur()
				})
				m.saveBtn = await docRectOf('[data-testid="endpoint-save"]')
				const curY = await options.evaluate(() => window.scrollY)
				await options.mouse.click(m.saveBtn.x + m.saveBtn.w / 2, m.saveBtn.y - curY + m.saveBtn.h / 2)
				await options.waitForSelector('[data-testid="endpoint-card"]', { timeout: 5000 })
				await options.waitForFunction(
					() => document.querySelector('[data-testid="endpoint-card"]')?.textContent?.includes('Selected'),
					null,
					{ timeout: 5000 },
				)
				m.endCard = await docRectOf('[data-testid="endpoint-card"]')
				m.selectedBadge = await options.evaluate(() => {
					const s = document.querySelector('[data-testid="endpoint-card"] .fs-status')
					if (!s) return null
					const r = s.getBoundingClientRect()
					return { x: r.x, y: r.top + window.scrollY, w: r.width, h: r.height }
				})
				// Smooth scroll card into center
				const maxY = await options.evaluate(() => document.documentElement.scrollHeight - window.innerHeight)
				scrollAnims.push({
					t0: S[6].start + 5.85,
					dur: 0.9,
					y0: scrollYAt(S[6].start + 5.85),
					y1: Math.max(0, Math.min(maxY, m.endCard.y - 230)),
				})
				scrollAnims.sort((a, b) => a.t0 - b.t0)
			},
			'click Save endpoint',
		)
		addRippleAction(S[6].start + 5.65, (t) => dCenter(m.saveBtn, t))
		addRing(S[6].start + 6.9, S[6].start + S[6].duration - 0.05, (t) => (m.selectedBadge ? docBoxScreen(m.selectedBadge, t) : null))
		addCallout(S[6].start + 7.0, S[6].start + S[6].duration - 0.1, 28, 220, 'Saved and active<span class="sub">Your first endpoint is Selected</span>')

		sceneCursorFns[6] = (lt, t) => {
			const tp = m.testBtn ? dCenter(m.testBtn, t, 0.5, 0.5) : { x: 900, y: 500 }
			const sv = m.saveBtn ? dCenter(m.saveBtn, t, 0.5, 0.5) : tp
			const startP = dCenter(m.modelSelect || m.loadBtn, t, 0.4, 0.5)
			if (lt < 1.75) return { ...lerpPt(startP, tp, easeInOutCubic(lt / 1.5)), style: 'arrow', pressed: lt >= 1.78 && lt <= 1.94, opacity: 1 }
			if (lt < 4.6) return { ...lerpPt(tp, lerpPt(tp, m.testMsg ? dCenter(m.testMsg, t, 0.2, 0.5) : tp, 0.55), Math.min(1, (lt - 2.5) / 1)), style: 'arrow', pressed: false, opacity: 1 }
			if (lt < 5.55) return { ...lerpPt(lerpPt(tp, m.testMsg ? dCenter(m.testMsg, t, 0.2, 0.5) : tp, 0.55), sv, easeInOutCubic((lt - 4.6) / 0.95)), style: 'arrow', pressed: false, opacity: 1 }
			const after = { x: sv.x + 40, y: sv.y - 120 }
			return { ...lerpPt(sv, after, easeInOutCubic((lt - 5.9) / 1.5)), style: 'arrow', pressed: lt >= 5.57 && lt <= 5.72, opacity: 1 }
		}

		// -------------------------------------------------------------------
		// SCENE 7: Local models & CORS hint
		// -------------------------------------------------------------------
		addCallout(S[7].start + 0.15, S[7].start + S[7].duration - 0.1, 28, 100, 'Prefer local models?<span class="sub">Ollama · LM Studio · llama.cpp</span>')
		scheduleScroll(S[7].start + 0.05, '#endpoints', 120, 0.9)
		addAction(S[7].start + 0.05, async () => {
			m.addBtn = await docRectOf('[data-testid="endpoint-add"]')
		}, 'measure add btn S7')
		addAction(
			S[7].start + 1.35,
			async () => {
				m.addBtn = await docRectOf('[data-testid="endpoint-add"]')
				const curY = await options.evaluate(() => window.scrollY)
				await options.mouse.click(m.addBtn.x + m.addBtn.w / 2, m.addBtn.y - curY + m.addBtn.h / 2)
				await options.waitForSelector('[data-testid="endpoint-form"]')
			},
			'open New endpoint S7',
		)
		scheduleScroll(S[7].start + 1.5, '[data-testid="endpoint-template"]', 230, 0.8)

		let tplS7 = null
		addAction(
			S[7].start + 2.4,
			async () => {
				tplS7 = await openDropdown(S[7].start + 2.4, '[data-testid="endpoint-template"]', 'tpl7')
				tplS7.closeT = S[7].start + 4.75
				const ollamaIdx = itemIndexByLabel(tplS7, 'Ollama (Local)')
				const localHeaderTop = tplS7.groupOffsets['Local inference engines'] || 0
				tplS7.cfg = (lt) => {
					const openK = Math.min(1, lt / 0.16)
					const closeK = lt > 2.1 ? Math.max(0, (lt - 2.1) / 0.2) : 0
					return { opacity: openK * (1 - closeK), scrollTop: localHeaderTop, hoverItem: lt >= 0.85 ? ollamaIdx : -1 }
				}
			},
			'open template dropdown S7 local',
		)
		addAction(S[7].start + 4.65, async () => {
			await options.selectOption('[data-testid="endpoint-template"]', 'ollama')
			await options.evaluate(() => {
				const d = document.querySelector('[data-testid="local-access-hint"]')
				if (d && !d.open) d.querySelector('summary').click()
			})
			await sleep(80)
			m.localHint = await docRectOf('[data-testid="local-access-hint"]')
			m.cancelBtn = await docRectByText('[data-testid="endpoint-form"] button', 'Cancel')
			const maxY = await options.evaluate(() => document.documentElement.scrollHeight - window.innerHeight)
			scrollAnims.push({
				t0: S[7].start + 4.9,
				dur: 1.0,
				y0: scrollYAt(S[7].start + 4.9),
				y1: Math.max(0, Math.min(maxY, m.localHint.y - 210)),
			})
			scrollAnims.sort((a, b) => a.t0 - b.t0)
		}, 'select Ollama and open CORS hint')
		addRippleAction(S[7].start + 4.65, (t) => ddRowScreen(t, 'Ollama (Local)'))
		addRing(S[7].start + 6.1, S[7].start + S[7].duration - 1.35, (t) => (m.localHint ? docBoxScreen(m.localHint, t) : null))
		addAction(S[7].start + S[7].duration - 0.45, async () => {
			m.cancelBtn = await docRectByText('[data-testid="endpoint-form"] button', 'Cancel')
			const curY = await options.evaluate(() => window.scrollY)
			await options.mouse.click(m.cancelBtn.x + m.cancelBtn.w / 2, m.cancelBtn.y - curY + m.cancelBtn.h / 2)
			await options.waitForSelector('[data-testid="endpoint-form"]', { state: 'detached', timeout: 5000 })
		}, 'cancel unsaved local form')

		sceneCursorFns[7] = (lt, t) => {
			const prevStart = dCenter(m.selectedBadge || m.endCard, t, 0.3, 0.5)
			const addPos = m.addBtn ? dCenter(m.addBtn, t) : prevStart
			const tplPos = m.tplSelect ? dCenter(m.tplSelect, t, 0.3, 0.5) : addPos
			const ddRow = (label) => (tplS7 && lt >= 2.4 ? ddRowScreen(t, label) : tplPos)
			if (lt < 1.25) return { ...lerpPt(prevStart, addPos, easeInOutCubic(lt / 1.25)), style: 'arrow', pressed: lt >= 1.27 && lt <= 1.43, opacity: 1 }
			if (lt < 2.4) return { ...lerpPt(addPos, tplPos, easeInOutCubic((lt - 1.5) / 0.9)), style: 'arrow', pressed: false, opacity: 1 }
			if (lt < 4.75) {
				const rPos = ddRow('Ollama (Local)')
				return { ...lerpPt(tplPos, rPos, easeInOutCubic((lt - 2.7) / 0.85)), style: 'arrow', pressed: lt >= 4.58 && lt <= 4.74, opacity: 1 }
			}
			const lp = m.localHint ? dCenter(m.localHint, t, 0.35, 0.2) : tplPos
			const base = lerpPt(ddRow('Ollama (Local)'), lp, easeInOutCubic((lt - 4.9) / 1.5))
			const cancelStart = S[7].duration - 1.3
			if (lt > cancelStart && m.cancelBtn) {
				const cp = dCenter(m.cancelBtn, t, 0.5, 0.5)
				return { ...lerpPt(lp, cp, easeInOutCubic((lt - cancelStart) / 0.85)), style: 'arrow', pressed: lt >= S[7].duration - 0.52, opacity: 1 }
			}
			return { ...base, style: 'arrow', pressed: false, opacity: 1 }
		}

		// -------------------------------------------------------------------
		// SCENE 8: Language (five languages)
		// -------------------------------------------------------------------
		addCallout(S[8].start + 0.15, S[8].start + S[8].duration - 0.05, 28, 120, 'Five interface languages<span class="sub">Follows your browser by default</span>')
		scheduleScroll(S[8].start + 0.05, '[data-testid="ui-language-select"]', 310, 1.4)
		let langSess = null
		addAction(
			S[8].start + 1.55,
			async () => {
				langSess = await openDropdown(S[8].start + 1.55, '[data-testid="ui-language-select"]', 'lang')
				langSess.closeT = S[8].start + 5.35
				const enIdx = langSess.items.find((i) => i.type === 'option' && i.value === 'en')?.idx ?? 1
				langSess.cfg = (lt) => {
					const openK = Math.min(1, lt / 0.16)
					const closeK = lt > 3.55 ? Math.max(0, (lt - 3.55) / 0.2) : 0
					return { opacity: openK * (1 - closeK), scrollTop: 0, hoverItem: lt >= 0.7 ? enIdx : -1 }
				}
			},
			'open language dropdown',
		)
		sceneCursorFns[8] = (lt, t) => {
			const prev = m.localHint ? dCenter(m.localHint, t, 0.3, 0.3) : { x: 900, y: 500 }
			const ls = m.langSelect || (m.langSelect = { x: 437, y: 0, w: 1046, h: 44 })
			const lPos = { x: 960, y: p2s(camAt(t), 960, scrollYAt(t) + 310).y } // after scroll target Y=310
			const curBox = m.langSelectLive || ls
			const realPos = m.langSelectLive ? dCenter(m.langSelectLive, t, 0.4, 0.5) : lPos
			if (lt < 1.55) return { ...lerpPt(prev, realPos, easeInOutCubic(lt / 1.4)), style: 'arrow', pressed: false, opacity: 1 }
			const rowPos = lt >= 1.55 ? ddRowScreen(t, 'English') : realPos
			const endPos = lt >= 5.35 ? realPos : rowPos
			if (lt < 5.35) {
				return { ...lerpPt(realPos, rowPos, easeInOutCubic((lt - 1.8) / 0.8)), style: 'arrow', pressed: false, opacity: 1 }
			}
			return { ...lerpPt(rowPos, realPos, easeInOutCubic((lt - 5.35) / 0.85)), style: 'arrow', pressed: false, opacity: 1 }
		}
		addAction(S[8].start + 0.05, async () => {
			m.langSelectLive = await docRectOf('[data-testid="ui-language-select"]')
		}, 'measure lang select')

		// -------------------------------------------------------------------
		// SCENE 9: Default role (scientist) & answer length (80 words) + Save
		// -------------------------------------------------------------------
		addCallout(S[9].start + 0.1, S[9].start + S[9].duration - 0.05, 28, 110, 'Make it yours<span class="sub">Default role &amp; answer length</span>')
		scheduleScroll(S[9].start + 0.05, '[data-testid="default-role-select"]', 290, 1.25)
		let roleSess = null
		addAction(S[9].start + 1.4, async () => {
			roleSess = await openDropdown(S[9].start + 1.4, '[data-testid="default-role-select"]', 'role')
			roleSess.closeT = S[9].start + 3.45
			const scIdx = itemIndexByLabel(roleSess, 'scientist')
			roleSess.cfg = (lt) => {
				const openK = Math.min(1, lt / 0.15)
				const closeK = lt > 1.85 ? Math.max(0, (lt - 1.85) / 0.2) : 0
				return { opacity: openK * (1 - closeK), scrollTop: 0, hoverItem: lt >= 0.45 ? scIdx : -1 }
			}
		}, 'open default role dropdown')
		addAction(
			S[9].start + 3.35,
			async () => {
				const val = roleSess.items.find((i) => i.type === 'option' && i.label === 'scientist')?.value
				await options.selectOption('[data-testid="default-role-select"]', val || 'scientist')
			},
			'select scientist default role',
		)
		addAction(S[9].start + 0.05, async () => {
			m.roleSelectDoc = await docRectOf('[data-testid="default-role-select"]')
			m.wordInput = await docRectOf('[data-testid="word-count-input"]')
		}, 'measure role & word fields')
		addAction(S[9].start + 4.15, async () => {
			m.wordInput = await docRectOf('[data-testid="word-count-input"]')
			await options.locator('[data-testid="word-count-input"]').fill('80')
			m.sampSave = await docRectOf('[data-testid="sampling-save"]')
			// Smooth scroll down slightly so save button is nicely visible
			const maxY = await options.evaluate(() => document.documentElement.scrollHeight - window.innerHeight)
			scrollAnims.push({
				t0: S[9].start + 4.3,
				dur: 0.85,
				y0: scrollYAt(S[9].start + 4.3),
				y1: Math.max(0, Math.min(maxY, m.sampSave.y - 430)),
			})
			scrollAnims.sort((a, b) => a.t0 - b.t0)
		}, 'set answer length 80 words')
		addAction(
			S[9].start + 5.7,
			async () => {
				m.sampSave = await docRectOf('[data-testid="sampling-save"]')
				const curY = await options.evaluate(() => window.scrollY)
				await options.mouse.click(m.sampSave.x + m.sampSave.w / 2, m.sampSave.y - curY + m.sampSave.h / 2)
				await sleep(250)
			},
			'save defaults',
		)
		addRippleAction(S[9].start + 5.7, (t) => dCenter(m.sampSave, t))
		addRing(S[9].start + 6.0, S[9].start + S[9].duration - 0.05, (t) => {
			if (!m.wordInput || !m.roleSelectDoc) return null
			const a = docBoxScreen(m.wordInput, t)
			const b = docBoxScreen(m.roleSelectDoc, t)
			return { x: a.x - 10, y: Math.min(a.y, b.y) - 10, w: a.w + 20, h: Math.max(a.y + a.h, b.y + b.h) - Math.min(a.y, b.y) + 20 }
		})
		sceneCursorFns[9] = (lt, t) => {
			const prev = m.langSelectLive ? dCenter(m.langSelectLive, t, 0.4, 0.5) : { x: 800, y: 400 }
			const rSel = m.roleSelectDoc || { x: 437, y: 600, w: 1046, h: 44 }
			const rCenter = dCenter(rSel, t, 0.5, 0.5)
			const rRow = (lt >= 1.4 && lt < 3.35) ? ddRowScreen(t, 'scientist') : rCenter
			const wp = m.wordInput ? dCenter(m.wordInput, t, 0.5, 0.5) : prev
			const sv = m.sampSave ? dCenter(m.sampSave, t, 0.35, 0.5) : wp
			if (lt < 1.4) return { ...lerpPt(prev, rCenter, easeInOutCubic(lt / 1.3)), style: 'arrow', pressed: false, opacity: 1 }
			if (lt < 3.35) {
				const startR = rCenter
				return { ...lerpPt(startR, rRow, easeInOutCubic((lt - 1.7) / 0.8)), style: 'arrow', pressed: lt >= 3.28 && lt <= 3.43, opacity: 1 }
			}
			if (lt < 4.15) return { ...lerpPt(rCenter, wp, easeInOutCubic((lt - 3.35) / 0.8)), style: 'arrow', pressed: false, opacity: 1 }
			if (lt < 4.9) return { ...wp, style: 'arrow', pressed: false, opacity: 1 }
			if (lt < 5.65) return { ...lerpPt(wp, sv, easeInOutCubic((lt - 4.9) / 0.75)), style: 'arrow', pressed: lt >= 5.62 && lt <= 5.8, opacity: 1 }
			return { ...lerpPt(sv, { x: sv.x - 70, y: sv.y - 45 }, easeInOutCubic((lt - 5.65) / 1.2)), style: 'arrow', pressed: false, opacity: 1 }
		}

		// -------------------------------------------------------------------
		// SCENE 10: Bridge to Pulse check with the just-configured endpoint
		// -------------------------------------------------------------------
		addAction(S[10].start, async () => {
			await ensureMock()
			await feed.bringToFront()
			await feed.evaluate((y) => window.scrollTo(0, y), TARGET_SCROLL)
			await options.evaluate(() => {})
		}, 'switch to Pulse for bridge')

		// Context menu geometry on feed for S10 (same DOM as stage)
		const pRc10 = p2s(camFeed, claimBox.x + 170, claimBox.y + 24)
		const menuPos10 = { x: Math.min(1920 - 620, pRc10.x - 10), y: Math.min(620, pRc10.y - 10) }
		await stagePage.evaluate(({ x, y }) => {
			const m = document.getElementById('menu')
			m.style.display = 'block'
			m.style.left = x + 'px'
			m.style.top = y + 'px'
			m.style.opacity = '1'
			const item = document.getElementById('extParentItem')
			const sm = document.getElementById('submenu')
			sm.style.display = 'block'
			sm.style.left = (x + m.offsetWidth) + 'px'
			sm.style.top = (y + item.offsetTop - 5) + 'px'
			sm.style.opacity = '1'
		}, menuPos10)
		const menuGeo10 = await stagePage.evaluate(() => {
			const m = document.getElementById('menu')
			const sm = document.getElementById('submenu')
			const p = document.getElementById('extParentItem')
			const s0 = sm.querySelector('[data-smi="0"]')
			return { menuW: m.offsetWidth, parentTop: p.offsetTop, parentH: p.offsetHeight, subTop: s0.offsetTop, subH: s0.offsetHeight }
		})
		const subPos10 = { x: menuPos10.x + menuGeo10.menuW, y: menuPos10.y + menuGeo10.parentTop - 5 }
		const parentCenter10 = { x: menuPos10.x + menuGeo10.menuW * 0.45, y: menuPos10.y + menuGeo10.parentTop + menuGeo10.parentH / 2 }
		const subItemCenter10 = { x: subPos10.x + 110, y: subPos10.y + menuGeo10.subTop + menuGeo10.subH / 2 }

		addAction(S[10].start + 1.58, async () => {
			ripples.push({ x: subItemCenter10.x, y: subItemCenter10.y, t: S[10].start + 1.58 })
		}, 'menu ripple S10')
		addAction(S[10].start + 1.85, async () => {
			await ensureMock()
			await feed.bringToFront()
			await options.evaluate(async (tabId) => chrome.runtime.sendMessage({ type: 'startRegionPick', tabId, role: 'input' }), feedTabId)
			await feed.waitForFunction(() => document.documentElement.classList.contains('fs-content-region-picking'))
		}, 'startRegionPick S10')
		addAction(S[10].start + 2.55, async () => {
			await feed.mouse.move(claimStartPage.x, claimStartPage.y)
			await feed.mouse.down()
		}, 'region down S10')
		addAction(
			S[10].start + 3.85,
			async () => {
				await feed.mouse.move(claimEndPage.x, claimEndPage.y)
				await feed.mouse.up()
				let ok = false
				for (let i = 0; i < 100; i++) {
					const snap = await options.evaluate(
						async (tabId) => chrome.runtime.sendMessage({ type: 'getSnapshot', tabId }),
						feedTabId,
					)
					if (snap?.draft?.input?.text?.trim() === CLAIM_TEXT) {
						ok = true
						break
					}
					await sleep(50)
				}
				if (!ok) throw new Error('S10 draft not filled')
				// Open real popup page for feed tab
				popup = await ctx.newPage()
				await popup.goto(`chrome-extension://${extId}/popup.html?tabId=${feedTabId}`, { waitUntil: 'load' })
				popupCdp = await ctx.newCDPSession(popup)
				await popupCdp.send('Emulation.setDeviceMetricsOverride', {
					width: 400,
					height: 1000,
					deviceScaleFactor: 2,
					mobile: false,
				})
				await popup.setViewportSize({ width: 400, height: 1000 })
				await popup.waitForSelector('[data-testid="popup-page-text"]')
				const txt = (await popup.locator('[data-testid="popup-page-text"]').innerText()).trim()
				if (txt !== CLAIM_TEXT) throw new Error('S10 popup claim mismatch')
				m.checkBtnPopup = await popup.evaluate(() => {
					const r = document.querySelector('[data-testid="popup-check-btn"]').getBoundingClientRect()
					return { x: r.x, y: r.y, w: r.width, h: r.height }
				})
				m.popupClipX = 0
				m.popupClipY = 0
				m.popupH = await popup.evaluate(() => Math.ceil(document.querySelector('.fs-popup').getBoundingClientRect().height))
				await feed.bringToFront()
			},
			'finish region pick & open popup S10',
		)
		addAction(
			S[10].start + 6.65,
			async () => {
				await popup.bringToFront()
				const c = { x: m.checkBtnPopup.x + m.checkBtnPopup.w / 2, y: m.checkBtnPopup.y + m.checkBtnPopup.h / 2 }
				await popup.mouse.move(c.x, c.y)
			},
			'hover Check S10',
		)
		addAction(
			S[10].start + 6.95,
			async () => {
				await popup.bringToFront()
				const c = { x: m.checkBtnPopup.x + m.checkBtnPopup.w / 2, y: m.checkBtnPopup.y + m.checkBtnPopup.h / 2 }
				await popup.mouse.click(c.x, c.y)
				// First chunk immediately so verdict appears
				await releaseStream()
				const expectedFirst = CUM_CHARS[0]
				const t0 = Date.now()
				while (Date.now() - t0 < 3000) {
					const len = await popup.evaluate(() => document.querySelector('[data-testid="popup-result"]')?.textContent?.length || 0)
					if (len >= expectedFirst) break
					await sleep(25)
				}
			},
			'click Check S10',
		)
		const s10Chunks = STREAM_PIECES.length - 1
		for (let i = 0; i < s10Chunks; i++) {
			const frac = i / Math.max(1, s10Chunks - 1)
			const lt = 7.35 + frac * (10.35 - 7.35)
			const isLast = i === s10Chunks - 1
			addAction(
				S[10].start + lt,
				async () => {
					await releaseStream()
					const wantChars = CUM_CHARS[i + 1]
					const t0 = Date.now()
					while (Date.now() - t0 < (isLast ? 8000 : 600)) {
						const len = await popup.evaluate(() => document.querySelector('[data-testid="popup-result"]')?.textContent?.length || 0)
						if (len >= wantChars) break
						await sleep(20)
					}
					if (isLast) {
						await popup.waitForFunction(
							() => {
								const txt = document.querySelector('[data-testid="popup-result"]')?.textContent || ''
								const hasFin = Array.from(document.querySelectorAll('body *')).some((e) => e.children.length === 0 && e.textContent?.trim() === 'Finished')
								return hasFin && txt.length > 100
							},
							null,
							{ timeout: 8000 },
						)
						m.popupH = await popup.evaluate(() => Math.ceil(document.querySelector('.fs-popup').getBoundingClientRect().height))
					}
				},
				isLast ? 'S10 stream finish' : `S10 stream chunk ${i + 2}`,
			)
		}

		const menuAt10 = (t) => {
			const lt = t - S[10].start
			const hidden = { visible: false, x: menuPos10.x, y: menuPos10.y, opacity: 0, scale: 0.97, hoverIndex: -1 }
			if (lt < 0.15 || lt >= 1.85) return hidden
			const op = Math.min(1, (lt - 0.15) / 0.15) * (lt > 1.62 ? Math.max(0, 1 - (lt - 1.62) / 0.23) : 1)
			return { visible: op > 0.01, x: menuPos10.x, y: menuPos10.y, opacity: op, scale: 1, hoverIndex: lt >= 0.58 ? 6 : -1 }
		}
		const submenuAt10 = (t) => {
			const lt = t - S[10].start
			const hidden = { visible: false, x: subPos10.x, y: subPos10.y, opacity: 0, scale: 0.97, hoverIndex: -1 }
			if (lt < 0.8 || lt >= 1.85) return hidden
			const op = Math.min(1, (lt - 0.8) / 0.15) * (lt > 1.62 ? Math.max(0, 1 - (lt - 1.62) / 0.23) : 1)
			return { visible: op > 0.01, x: subPos10.x, y: subPos10.y, opacity: op, scale: 1, hoverIndex: lt >= 1.3 ? 0 : -1 }
		}
		const popupCard10 = (t) => {
			const lt = t - S[10].start
			const imgH = m.capturedClipH ? m.capturedClipH * (POPUP_W / 400) : m.popupH * (POPUP_W / 400)
			if (lt < 4.3 || t >= S[11].start + 0.6) return { visible: false, x: POPUP_X, y: POPUP_Y, width: POPUP_W, height: imgH, imgHeight: imgH, opacity: 0, tx: 80 }
			const k = easeOutCubic((lt - 4.3) / 0.6)
			return { visible: true, x: POPUP_X, y: POPUP_Y, width: POPUP_W, height: imgH, imgHeight: imgH, opacity: k, tx: (1 - k) * 80, ty: 0, scale: 1 }
		}

		sceneCursorFns[10] = (lt, t) => {
			if (lt < 0.2) return { ...pRc10, style: 'arrow', pressed: false, opacity: 0 }
			const op = Math.min(1, (lt - 0.2) / 0.2)
			if (lt < 0.85) return { ...lerpPt(pRc10, parentCenter10, easeInOutCubic((lt - 0.2) / 0.65)), style: 'arrow', pressed: false, opacity: op }
			if (lt < 1.55) return { ...lerpPt(parentCenter10, subItemCenter10, easeInOutCubic((lt - 1.0) / 0.5)), style: 'arrow', pressed: lt >= 1.5 && lt <= 1.65, opacity: 1 }
			if (lt < 2.5) return { ...lerpPt(subItemCenter10, p2s(camAt(t), claimStartPage.x, claimStartPage.y), easeInOutCubic((lt - 1.75) / 0.75)), style: 'crosshair', pressed: false, opacity: 1 }
			if (lt < 3.85) {
				const k = easeInOutCubic((lt - 2.55) / 1.25)
				const pp = lerpPt(claimStartPage, claimEndPage, k)
				return { ...p2s(camAt(t), pp.x, pp.y), style: 'crosshair', pressed: true, opacity: 1 }
			}
			const pAfter = p2s(camAt(t), claimEndPage.x, claimEndPage.y)
			const cp = m.checkBtnPopup ? popupBoxCenterStage(m.checkBtnPopup) : pAfter
			const parked = { x: 1125, y: 890 }
			if (lt < 5.3) return { ...pAfter, style: 'arrow', pressed: false, opacity: 1 }
			if (lt < 6.55) return { ...lerpPt(pAfter, cp, easeInOutCubic((lt - 5.3) / 1.25)), style: 'arrow', pressed: false, opacity: 1 }
			if (lt < 7.35) return { ...cp, style: 'arrow', pressed: lt >= 6.88 && lt <= 7.05, opacity: 1 }
			return { ...lerpPt(cp, parked, easeInOutCubic((lt - 7.35) / 0.8)), style: 'arrow', pressed: false, opacity: 0.9 }
		}
		function popupBoxCenterStage(box) {
			const k = POPUP_W / 400
			return { x: POPUP_X + (box.x - (m.popupClipX || 0)) * k + (box.w * k) / 2, y: POPUP_Y + (box.y - (m.popupClipY || 0)) * k + (box.h * k) / 2 }
		}

		// -------------------------------------------------------------------
		// SCENE 11: End card (uses same endcard DOM, fade-in animation)
		// -------------------------------------------------------------------
		// Ensure endcard cards animate immediately on S11 (stage endcard uses localT = lt)

		function cursorAt(t) {
			for (let n = 1; n <= 10; n++) {
				if (t >= S[n].start && t < S[n + 1].start) {
					return sceneCursorFns[n](t - S[n].start, t)
				}
			}
			return { x: 0, y: 0, style: 'arrow', pressed: false, opacity: 0 }
		}

		const storeOverlayAt = (t) => {
			if (t >= S[1].end) return { opacity: 0 }
			const lt = t - S[1].start
			return { opacity: lt < 2.0 ? 1 : Math.max(0, 1 - (lt - 2.0) / 0.9) }
		}

		const subtitleAt = (t) => {
			const lastScene = Math.max(...timeline.subtitles.map((c) => c.scene))
			const cue = timeline.subtitles.find((c) => c.scene !== lastScene && t >= c.start && t < c.end)
			if (!cue) return { text: '', opacity: 0 }
			const op = Math.min(1, (t - cue.start) / 0.09, (cue.end - t) / 0.09)
			return { text: cue.text, opacity: Math.max(0, op) }
		}

		// Menu wrapper for stage (S10 only; hidden for S1–S9)
		const menuStage = (t) => (t >= S[10].start && t < S[11].start ? menuAt10(t) : { visible: false, x: 0, y: 0, opacity: 0, scale: 1, hoverIndex: -1 })
		const subStage = (t) => (t >= S[10].start && t < S[11].start ? submenuAt10(t) : { visible: false, x: 0, y: 0, opacity: 0, scale: 1, hoverIndex: -1 })

		actions.sort((a, b) => a.t - b.t)

		// -------------------------------------------------------------------
		// Screenshot & dirty-version bookkeeping
		// -------------------------------------------------------------------
		let frontPage = options
		const bringFront = async (page) => {
			if (frontPage !== page) {
				await page.bringToFront()
				frontPage = page
				await sleep(25)
			}
		}
		const shootCdp = async (page, cdp, clip) => {
			await bringFront(page)
			const args = { format: 'jpeg', quality: 93, captureBeyondViewport: false }
			if (clip) {
				args.clip = { ...clip, scale: 1 }
				args.captureBeyondViewport = true
			}
			const { data } = await cdp.send('Page.captureScreenshot', args)
			return 'data:image/jpeg;base64,' + data
		}

		let lastScrollY = -999
		let mainRev = 0
		let popupRev = 0
		let lastMainImg = null
		let lastMainCam = null
		let lastPopupRev = -1
		let lastPopupH = -1
		let feedSeq = 0
		let popupSeq = 0
		let lastAppliedScroll = -999

		const applyScroll = async (t) => {
			const targetY = Math.round(scrollYAt(t) * 100) / 100
			if (Math.abs(targetY - lastAppliedScroll) > 0.05) {
				const activePage = t >= S[10].start ? feed : options
				await activePage.evaluate((y) => window.scrollTo(0, y), targetY)
				lastAppliedScroll = targetY
				mainRev++
			}
		}

		const beforeCapture = async (t) => {
			if (t >= S[10].start + 1.9 && t <= S[10].start + 3.95) {
				const cur = cursorAt(t)
				// map screen back to page coords
				const cam = camAt(t)
				const px = (cur.x - cam.tx) / cam.z
				const py = (cur.y - cam.ty) / cam.z
				await feed.bringToFront()
				frontPage = feed
				await feed.mouse.move(px, py)
				mainRev++
			}
		}

		let lastCapturedMainRev = -1
		const needsMainRevRefresh = () => lastCapturedMainRev !== mainRev

		const renderFrame = async (t, frameIndex) => {
			await beforeCapture(t)
			const isBridge = t >= S[10].start && t < S[11].start
			const camNow = camAt(t)
			const camCh =
				!lastMainCam ||
				Math.abs(camNow.z - lastMainCam.z) > 1e-5 ||
				Math.abs(camNow.tx - lastMainCam.tx) > 0.05 ||
				Math.abs(camNow.ty - lastMainCam.ty) > 0.05
			if (lastMainImg === null || camCh || lastCapturedMainRev !== mainRev) {
				if (t >= S[11].start) {
					// end card covers everything -> reuse last feed image if available
					if (lastMainImg) {
						await stagePage.evaluate(([u, seq]) => window.__setFeedImage(u, seq), [lastMainImg, ++feedSeq])
					}
				} else {
					const activePage = isBridge ? feed : options
					const cdp = isBridge ? feedCdp : optCdp
					const url = await shootCdp(activePage, cdp)
					await stagePage.evaluate(([u, seq]) => window.__setFeedImage(u, seq), [url, ++feedSeq])
					lastMainImg = url
				}
				lastCapturedMainRev = mainRev
				lastMainCam = { ...camNow }
			}

			// Popup layer for S10 bridge
			if (popup && t >= S[10].start + 4.3 && t < S[11].start + 0.5) {
				const pc = popupCard10(t)
				// Grow card height as result streams
				if (t < S[10].start + 10.5) {
					const fsH = await popup.evaluate(() => document.querySelector('.fs-popup')?.getBoundingClientRect().height || 600)
					if (Math.ceil(fsH) > m.popupH) {
						m.popupH = Math.ceil(fsH)
						popupRev++
					}
				}
				if (popupRev !== lastPopupRev || lastPopupH !== m.popupH || lastPopupImgUrl === null) {
					// Continuous streaming window: always re-shoot while streaming active
					if (t <= S[10].start + 10.5) popupRev++
					await bringFront(popup)
					const clipH = Math.ceil(m.popupH)
					const { data } = await popupCdp.send('Page.captureScreenshot', {
						format: 'jpeg',
						quality: 95,
						clip: { x: m.popupClipX, y: m.popupClipY, width: 400, height: clipH, scale: 1 },
						captureBeyondViewport: true,
					})
					m.capturedClipH = clipH
					await stagePage.evaluate(([u, seq]) => window.__setPopupImage(u, seq), ['data:image/jpeg;base64,' + data, ++popupSeq])
					lastPopupImgUrl = 'x'
					lastPopupRev = popupRev
					lastPopupH = m.popupH
				}
			}

			const state = {
				t,
				cam: camNow,
				menu: menuStage(t),
				submenu: subStage(t),
				popup: popupCard10(t),
				selectOverlay: ddStateAt(t),
				storeOverlay: storeOverlayAt(t),
				ring: t < S[10].start ? ringAt(t) : { opacity: 0 },
				callout: t < S[10].start ? calloutAt(t) : { opacity: 0 },
				subtitle: subtitleAt(t),
				cursor: cursorAt(t),
				ripples: ripples.filter((r) => t >= r.t && t - r.t < 0.5).map((r) => ({ x: r.x, y: r.y, age: t - r.t })),
				endcard: (() => {
					if (t < S[11].start) return { opacity: 0, localT: 0 }
					const lt = t - S[11].start
					return { opacity: easeInOutCubic(lt / 0.45), localT: lt }
				})(),
			}
			if (m.capturedClipH) {
				state.popup.imgHeight = m.capturedClipH * (POPUP_W / 400)
				state.popup.height = state.popup.imgHeight
			}
			await stagePage.evaluate((s) => window.__renderFrame(s), state)
			const { data } = await stageCdp.send('Page.captureScreenshot', {
				format: 'jpeg',
				quality: 95,
				captureBeyondViewport: false,
			})
			const buf = Buffer.from(data, 'base64')
			if (STILLS_ONLY) {
				fs.mkdirSync(STILLS_DIR, { recursive: true })
				const sceneNum = timeline.scenes.find((s) => t >= s.start && t <= s.end)?.scene ?? 0
				fs.writeFileSync(path.join(STILLS_DIR, `still-f${String(frameIndex).padStart(5, '0')}-s${sceneNum}-t${t.toFixed(2)}.jpg`), buf)
			} else {
				fs.writeFileSync(path.join(FRAMES_DIR, `frame_${String(frameIndex).padStart(5, '0')}.jpg`), buf)
			}
		}
		let lastPopupImgUrl = null

		const actionIdxRef = { i: 0 }
		if (STILLS_ONLY) {
			const targets = [
				[1, 1.2], [1, 4.6],
				[2, 3.0], [2, 9.0],
				[3, 3.2], [3, 5.3], [3, 7.6], [3, 9.5],
				[4, 5.4],
				[5, 4.6], [5, 6.8],
				[6, 3.8], [6, 7.8],
				[7, 3.4], [7, 7.8],
				[8, 3.4],
				[9, 3.0], [9, 7.0],
				[10, 1.15], [10, 5.6], [10, 11.0],
				[11, 3.2],
			]
			const stillFrames = Array.from(new Set(targets.map(([sc, lt]) => Math.round((S[sc].start + lt) * FPS)))).sort((a, b) => a - b)
			const stillSet = new Set(stillFrames)
			const eventSet = new Set(stillFrames)
			for (const a of actions) eventSet.add(Math.floor(a.t * FPS))
			const ordered = Array.from(eventSet).sort((a, b) => a - b)
			const tStart = Date.now()
			for (const f of ordered) {
				const t = f / FPS
				await applyScroll(t)
				while (actionIdxRef.i < actions.length && actions[actionIdxRef.i].t <= t + 1e-9) {
					await actions[actionIdxRef.i].fn()
					actionIdxRef.i++
					mainRev++
					popupRev++
				}
				if (stillSet.has(f)) {
					// Apply exact frame scroll right before capture
					await applyScroll(t)
					await renderFrame(t, f)
				}
			}
			console.log(`Stills pass finished in ${((Date.now() - tStart) / 1000).toFixed(1)}s`)
		} else {
			fs.rmSync(FRAMES_DIR, { recursive: true, force: true })
			fs.mkdirSync(FRAMES_DIR, { recursive: true })
			let actionIdx = 0
			const tStart = Date.now()
			for (let f = 0; f < timeline.totalFrames; f++) {
				const t = f / FPS
				await applyScroll(t)
				while (actionIdx < actions.length && actions[actionIdx].t <= t + 1e-9) {
					await actions[actionIdx].fn()
					actionIdx++
					mainRev++
					popupRev++
				}
				// Re-apply scroll in case action changed DOM layout (e.g. form open/close)
				await applyScroll(t)
				await renderFrame(t, f)
				if (f % 180 === 0 || f === timeline.totalFrames - 1) {
					const elapsed = (Date.now() - tStart) / 1000
					const doneFrac = (f + 1) / timeline.totalFrames
					const eta = doneFrac > 0 ? (elapsed / doneFrac - elapsed).toFixed(0) : '?'
					console.log(`[frame] ${f + 1}/${timeline.totalFrames} (${(t).toFixed(1)}s video) — elapsed ${elapsed.toFixed(0)}s, ETA ~${eta}s`)
				}
			}
		}

		await stageBrowser.close()
		await cleanup()
		console.log('Video 2 recording pass complete.')
	} catch (err) {
		console.error('Video 2 recording failed:', err)
		await cleanup()
		process.exitCode = 1
	}
}

main()
