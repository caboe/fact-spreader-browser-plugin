/**
 * Deterministic frame-by-frame recording of Fact Spreader Video 1.
 *
 * - Real Chromium extension from work/dist-chrome (loaded via Playwright persistent context).
 * - Real Pulse demo platform at http://pulse.example:4173 (mapped to 127.0.0.1).
 * - Real extension draft, region pick, popup state, streaming UI, Finished badge and clipboard Copy.
 * - LLM response served by local gated SSE server (advance on driver schedule).
 * - Stage HTML compositor: camera zooms, custom cursor, Chrome-like context menu, popup card, subtitles, end card.
 *
 * Usage:
 *   node scripts/record.mjs --stills   # fast dry run: execute choreography, save ~12 still frames
 *   node scripts/record.mjs            # full 30 fps capture into build/frames
 */

import fs from 'node:fs'
import http from 'node:http'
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
const FRAMES_DIR = path.join(BUILD, 'frames')
const STILLS_DIR = path.join(BUILD, 'stills')

const STILLS_ONLY = process.argv.includes('--stills')
const FORCE_CLEAN = process.argv.includes('--clean') || !STILLS_ONLY

const FPS = 30
const CLAIM_FALLBACK =
	'Greenland is called Greenland because it used to be completely green. So much for man-made climate change.'
const RESULT =
	'Verdict: Misleading.\n\n' +
	'Erik the Red named it "Greenland" around 985 AD, according to the sagas partly to attract settlers. ' +
	'Most of the island has been covered by ice for hundreds of thousands of years, so it was never completely green. ' +
	"Today's rapid warming is driven by human CO2, not natural cycles."

const PLAT_HOST = 'pulse.example'
const PLAT_PORT = 4173
const PLAT_URL = `http://${PLAT_HOST}:${PLAT_PORT}/`

const POPUP_X = 1215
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
	return {
		z: lerp(a.z, b.z, k),
		tx: lerp(a.tx, b.tx, k),
		ty: lerp(a.ty, b.ty, k),
	}
}
function p2s(cam, px, py) {
	return { x: cam.z * px + cam.tx, y: cam.z * py + cam.ty }
}
function s2p(cam, sx, sy) {
	return { x: (sx - cam.tx) / cam.z, y: (sy - cam.ty) / cam.z }
}
function lerpPt(a, b, k) {
	return { x: lerp(a.x, b.x, k), y: lerp(a.y, b.y, k) }
}

// ---------------------------------------------------------------------------
// Gated OpenAI-compatible SSE server
// ---------------------------------------------------------------------------
const FIRST_PIECE = 'Verdict: Misleading.\n\n'
const restTokens = RESULT.slice(FIRST_PIECE.length).match(/\S+\s*/g) || []
const STREAM_PIECES = [FIRST_PIECE]
for (let i = 0; i < restTokens.length; i += 3) {
	STREAM_PIECES.push(restTokens.slice(i, i + 3).join(''))
}
if (STREAM_PIECES.join('') !== RESULT) {
	throw new Error('Stream pieces do not reconstruct RESULT')
}

function startSseServer() {
	return new Promise((resolve) => {
		let stream = null // { res, sent, done, expectedChars }
		const server = http.createServer((req, res) => {
			res.setHeader('access-control-allow-origin', '*')
			res.setHeader('access-control-allow-headers', '*')
			res.setHeader('access-control-allow-methods', 'GET, POST, OPTIONS')
			if (req.method === 'OPTIONS') {
				res.writeHead(204)
				res.end()
				return
			}
			if (req.url.startsWith('/__advance')) {
				if (!stream || stream.done) {
					res.writeHead(200, { 'content-type': 'application/json' })
					res.end(JSON.stringify({ ok: false, expectedChars: stream ? RESULT.length : 0, done: true }))
					return
				}
				const piece = STREAM_PIECES[stream.sent++]
				stream.expectedChars += piece.length
				stream.res.write('data: ' + JSON.stringify({ choices: [{ delta: { content: piece } }] }) + '\n\n')
				if (stream.sent >= STREAM_PIECES.length) {
					stream.res.write('data: [DONE]\n\n')
					stream.res.end()
					stream.done = true
				}
				res.writeHead(200, { 'content-type': 'application/json' })
				res.end(JSON.stringify({ ok: true, expectedChars: stream.expectedChars, done: stream.done }))
				return
			}
			let raw = ''
			req.on('data', (c) => (raw += c))
			req.on('end', () => {
				if (req.url.includes('/models')) {
					res.writeHead(200, { 'content-type': 'application/json' })
					res.end(JSON.stringify({ data: [{ id: 'gpt-4o-mini' }] }))
					return
				}
				res.writeHead(200, {
					'content-type': 'text/event-stream',
					'cache-control': 'no-cache',
					connection: 'keep-alive',
				})
				stream = { res, sent: 0, done: false, expectedChars: 0 }
			})
		})
		server.listen(0, '127.0.0.1', () => {
			const base = `http://127.0.0.1:${server.address().port}`
			resolve({
				base,
				advance: async () => {
					const r = await fetch(`${base}/__advance`)
					return r.json()
				},
				close: () => new Promise((r) => server.close(r)),
			})
		})
	})
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------
async function main() {
	const timeline = JSON.parse(fs.readFileSync(path.join(BUILD, 'timeline.json'), 'utf8'))
	const scenes = timeline.scenes
	const S = Object.fromEntries(scenes.map((s) => [s.scene, s]))

	const sse = await startSseServer()
	const udd = fs.mkdtempSync(path.join(os.tmpdir(), 'fs-promo-prof-'))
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
			`--host-resolver-rules=MAP ${PLAT_HOST} 127.0.0.1`,
		],
	})

	// Stage browser holder so error cleanup can also close it
	const stageHolder = { browser: null }

	// Clean close handling
	const cleanup = async () => {
		if (stageHolder.browser) await stageHolder.browser.close().catch(() => {})
		await ctx.close().catch(() => {})
		await sse.close().catch(() => {})
	}
	process.on('SIGINT', async () => {
		await cleanup()
		process.exit(1)
	})

	try {
		let worker = ctx.serviceWorkers().find((w) => w.url().includes('background.js'))
		if (!worker) worker = await ctx.waitForEvent('serviceworker', { timeout: 30000 })
		const extId = new URL(worker.url()).host
		for (const p of ctx.pages()) {
			if (p.url().includes('options.html')) await p.close().catch(() => {})
		}

		const feed = await ctx.newPage()
		await feed.setViewportSize({ width: 1920, height: 1080 })
		await feed.goto(PLAT_URL, { waitUntil: 'load' })
		await feed.waitForSelector('[data-testid="target-claim"]')
		const claimText = await feed.evaluate(() => window.PULSE_DEMO_CONFIG?.claimText)
		if (claimText !== CLAIM_FALLBACK) {
			console.warn('Platform claim differs from script:', claimText)
		}

		// CDP sessions for fast screenshots and high-DPI popup captures
		const feedCdp = await ctx.newCDPSession(feed)
		await feedCdp.send('Emulation.setDeviceMetricsOverride', {
			width: 1920,
			height: 1080,
			deviceScaleFactor: 1.5,
			mobile: false,
		})
		const popupCdpSessionHolder = { cdp: null }

		// Tab id of feed tab
		const feedTabId = await worker.evaluate(async (u) => {
			const tabs = await chrome.tabs.query({})
			return tabs.find((t) => (t.url || '').startsWith(u))?.id ?? null
		}, PLAT_URL)
		if (!feedTabId) throw new Error('Could not determine feed tabId')

		const popup = await ctx.newPage()
		await popup.setViewportSize({ width: 400, height: 1000 })
		await popup.goto(`chrome-extension://${extId}/popup.html?tabId=${feedTabId}`)
		await popup.waitForSelector('body')
		const popupCdp = await ctx.newCDPSession(popup)
		popupCdpSessionHolder.cdp = popupCdp
		await popupCdp.send('Emulation.setDeviceMetricsOverride', {
			width: 400,
			height: 1000,
			deviceScaleFactor: 2,
			mobile: false,
		})

		// Seed endpoint & language via real background saveSettings
		const saveRes = await popup.evaluate(
			async ({ base }) => {
				const ep = {
					id: 'e1',
					title: 'OpenAI',
					url: base + '/v1/chat/completions',
					apiKey: 'demo-key',
					model: 'gpt-4o-mini',
					models: null,
					modelMode: 'manual',
					canProcessImages: true,
					canProcessVideo: false,
					rolePlacement: 'system',
					apiType: 'openai',
				}
				return chrome.runtime.sendMessage({
					type: 'saveSettings',
					key: 'endpoints',
					value: { selectedId: 'e1', lastUsedId: 'e1', list: [ep] },
				})
			},
			{ base: sse.base },
		)
		if (!saveRes?.ok) throw new Error('Failed to save endpoint: ' + JSON.stringify(saveRes))
		// Use the objective scientist role by default and ~50 words answer length
		await popup.evaluate(async (tabId) => {
			const snap = await chrome.runtime.sendMessage({ type: 'getSnapshot', tabId })
			await chrome.runtime.sendMessage({
				type: 'saveSettings',
				key: 'defaults',
				value: { ...snap.settings.defaults, roleId: 'scientist', wordCount: 50 },
			})
		}, feedTabId)
		await popup.reload({ waitUntil: 'load' })
		await feed.bringToFront()
		await feed.reload({ waitUntil: 'load' })
		await feed.waitForSelector('[data-testid="target-claim"]')

		// Measure feed geometry at scrollY = 0
		const claimBox0 = await feed.locator('[data-testid="target-claim"]').boundingBox()
		const TARGET_SCROLL = Math.round(claimBox0.y - 298)
		const claimBox = { ...claimBox0, y: claimBox0.y - TARGET_SCROLL }
		const claimStartPage = { x: claimBox.x + 4, y: claimBox.y + 22 }
		const claimEndPage = {
			x: claimBox.x + claimBox.width - 6,
			y: claimBox.y + claimBox.height - 12,
		}

		// Plain stage browser (no extension loaded)
		const stageBrowser = await chromium.launch({ headless: true })
		stageHolder.browser = stageBrowser
		const stagePage = await stageBrowser.newPage({
			viewport: { width: 1920, height: 1080 },
			deviceScaleFactor: 1,
		})
		const stageCdp = await stagePage.context().newCDPSession(stagePage)

		const b64 = (p) => fs.readFileSync(p).toString('base64')
		const fontCss = `
@font-face { font-family: 'Noto Sans'; src: url('data:font/woff2;base64,${b64(path.join(WORK, 'dist-chrome/fonts/noto-sans-latin.woff2'))}') format('woff2'); font-weight: 100 900; }
@font-face { font-family: 'Noto Serif Display'; src: url('data:font/woff2;base64,${b64(path.join(WORK, 'dist-chrome/fonts/noto-serif-display-latin.woff2'))}') format('woff2'); font-weight: 400 800; }
@font-face { font-family: 'DejaVu Serif'; src: url('data:font/woff2;base64,${b64(path.join(WORK, 'dist-chrome/fonts/dejavu-serif-bold-latin.woff2'))}') format('woff2'); font-weight: 700; }
`
		let html = fs.readFileSync(path.join(SCRIPT_DIR, 'stage.html'), 'utf8')
		html = html
			.replace('/*__FONT_CSS__*/', fontCss)
			.replace('__LOGO_DATA_URI__', () => {
				return (
					'data:image/svg+xml;base64,' +
					b64(path.join(WORK, 'dist-chrome/brand/Fact-Spreader_Logo_RGB-Haken.svg'))
				)
			})
			.replace('__ICON_DATA_URI__', () => {
				return 'data:image/png;base64,' + b64(path.join(WORK, 'dist-chrome/favicon-128.png'))
			})
		await stagePage.setContent(html, { waitUntil: 'load' })

		// Track which page is frontmost for reliable screenshots
		let frontPage = feed
		let lastScrollY = -999
		const rev = { feed: 0, popup: 0, cam: { z: 0, tx: 0, ty: 0 }, lastCapScroll: -999 }
		const applyScroll = async (t) => {
			const y = scrollAt(t)
			if (Math.abs(y - lastScrollY) > 0.01) {
				await feed.evaluate((sy) => window.scrollTo(0, sy), y)
				lastScrollY = y
				rev.feed++
			}
		}
		const bringFront = async (page) => {
			if (frontPage !== page) {
				await page.bringToFront()
				frontPage = page
				await sleep(25)
			}
		}
		const shootFeed = async () => {
			await bringFront(feed)
			const { data } = await feedCdp.send('Page.captureScreenshot', {
				format: 'jpeg',
				quality: 93,
				captureBeyondViewport: false,
			})
			return 'data:image/jpeg;base64,' + data
		}

		const m = {
			claimStartPage,
			claimEndPage,
			popupClipX: 0,
			popupClipY: 0,
			checkBtnBox: null,
			copyBtnBox: null,
			verdictLineBox: null,
			replyBtnBox: null,
			composerBox: null,
			submitBox: null,
			payoffMidY: 500,
			payoffZ: 1.04,
			copiedText: '',
			lastPopupH: 565,
		}

		const measurePopup = async (selector) => {
			return await popup.evaluate((sel) => {
				const el = document.querySelector(sel)
				if (!el) return null
				const r = el.getBoundingClientRect()
				return { x: r.x, y: r.y, width: r.width, height: r.height }
			}, selector)
		}

		const popupToStage = (box) => {
			const k = POPUP_W / 400
			return {
				x: POPUP_X + (box.x - m.popupClipX) * k,
				y: POPUP_Y + (box.y - m.popupClipY) * k,
				w: box.width * k,
				h: box.height * k,
			}
		}
		const popupBoxCenterStage = (box) => {
			const r = popupToStage(box)
			return { x: r.x + r.w / 2, y: r.y + r.h / 2 }
		}

		const scrollAt = (t) => {
			if (t >= S[2].start) return TARGET_SCROLL
			const lt = t - S[1].start
			const k = easeInOutCubic((lt - 0.6) / 4.4)
			return lerp(0, TARGET_SCROLL, k)
		}

		const camS1Start = makeCam(1.0, 960, 540, 960, 540)
		const camFeed = makeCam(1.08, 960, 330, 960, 330)
		const camSide = makeCam(1.06, 850, 330, 610, 340)
		const camReply = makeCam(1.04, 960, 430, 960, 470)

		const camAt = (t) => {
			if (t < S[1].start) return camS1Start
			if (t < S[2].start) {
				const lt = t - S[1].start
				return lerpCam(camS1Start, camFeed, easeInOutCubic((lt - 2.8) / 3.2))
			}
			if (t < S[4].start) return camFeed
			if (t < S[5].start) {
				const lt = t - S[4].start
				return lerpCam(camFeed, camSide, easeInOutCubic(lt / 1.2))
			}
			if (t < S[6].start) return camSide
			if (t < S[7].start) {
				const lt = t - S[6].start
				return lerpCam(camSide, camReply, easeInOutCubic((lt - 1.8) / 1.2))
			}
			if (t < S[8].start) {
				const lt = t - S[7].start
				const camPayoff = makeCam(m.payoffZ, 960, m.payoffMidY, 960, 505)
				return lerpCam(camReply, camPayoff, easeInOutCubic((lt - 1.0) / 1.4))
			}
			const camPayoff = makeCam(m.payoffZ, 960, m.payoffMidY, 960, 505)
			return camPayoff
		}

		// Popup card animation state at time t
		const popupCardAt = (t) => {
			const imgH = m.lastPopupH * (POPUP_W / 400)
			const hidden = { visible: false, x: POPUP_X, y: POPUP_Y, width: POPUP_W, height: imgH, imgHeight: imgH, opacity: 0, tx: 80 }
			if (t < S[4].start || t >= S[6].start + 2.45) return hidden
			if (t < S[6].start) {
				const lt = t - S[4].start
				const k = easeOutCubic((lt - 0.05) / 0.55)
				return {
					visible: true,
					x: POPUP_X,
					y: POPUP_Y,
					width: POPUP_W,
					height: imgH,
					imgHeight: imgH,
					opacity: k,
					tx: (1 - k) * 80,
					ty: 0,
					scale: 1,
				}
			}
			const lt = t - S[6].start
			const k = easeInOutCubic((lt - 1.7) / 0.75)
			return {
				visible: true,
				x: POPUP_X,
				y: POPUP_Y,
				width: POPUP_W,
				height: imgH,
				imgHeight: imgH,
				opacity: 1 - k,
				tx: k * 110,
				ty: 0,
				scale: 1,
			}
		}

		// Context menu geometry (parent group + submenu like Chrome auto-grouping)
		const pRc = p2s(camFeed, claimBox.x + 170, claimBox.y + 24)
		const menuPos = {
			x: Math.min(1920 - 620, pRc.x - 10),
			y: Math.min(620, pRc.y - 10),
		}
		await stagePage.evaluate(({ x, y }) => {
			const m = document.getElementById('menu')
			m.style.display = 'block'
			m.style.left = x + 'px'
			m.style.top = y + 'px'
			m.style.opacity = '1'
			const item = document.getElementById('extParentItem')
			const sm = document.getElementById('submenu')
			sm.style.display = 'block'
			sm.style.left = (x + 300) + 'px'
			sm.style.top = (y + item.offsetTop - 5) + 'px'
			sm.style.opacity = '1'
		}, menuPos)
		const geo = await stagePage.evaluate(() => {
			const m = document.getElementById('menu')
			const sm = document.getElementById('submenu')
			const p = document.getElementById('extParentItem')
			const s0 = sm.querySelector('[data-smi="0"]')
			return {
				menuW: m.offsetWidth,
				parentTop: p.offsetTop,
				parentH: p.offsetHeight,
				subW: sm.offsetWidth,
				subTop: s0.offsetTop,
				subH: s0.offsetHeight,
			}
		})
		const subPos = { x: menuPos.x + geo.menuW, y: menuPos.y + geo.parentTop - 5 }
		const parentCenter = {
			x: menuPos.x + geo.menuW * 0.45,
			y: menuPos.y + geo.parentTop + geo.parentH / 2,
		}
		const subItemCenter = {
			x: subPos.x + geo.subW * 0.46,
			y: subPos.y + geo.subTop + geo.subH / 2,
		}

		// Cursor position (screen coords) per scene — chained continuously
		const cursorS1End = () => p2s(camFeed, claimBox.x + 230, claimBox.y + 28)
		const checkBtnCenter = () => popupBoxCenterStage(m.checkBtnBox)
		const copyBtnCenter = () => popupBoxCenterStage(m.copyBtnBox)
		const parkedCursor = { x: 1125, y: 890 }

		const replyBtnStage = (t) => {
			const cam = camAt(t)
			return p2s(cam, m.replyBtnBox.x + m.replyBtnBox.width / 2, m.replyBtnBox.y + m.replyBtnBox.height / 2)
		}
		const composerStage = (t) => {
			const cam = camAt(t)
			return p2s(cam, m.composerBox.x + m.composerBox.width * 0.45, m.composerBox.y + 34)
		}
		const submitStage = (t) => {
			const cam = camAt(t)
			return p2s(cam, m.submitBox.x + m.submitBox.width / 2, m.submitBox.y + m.submitBox.height / 2)
		}

		// Pre-S4 start point is in page coords mapped through current camera
		const cursorAt = (t) => {
			// Default cursor shape
			if (t < S[2].start) {
				const lt = t - S[1].start
				const a = p2s(camAt(t), claimBox.x + 300, claimBox.y + 30)
				const b = cursorS1End()
				// During S1 b mapped with camFeed -> compute moving page point instead
				const ptA = { x: claimBox.x + 300, y: claimBox.y + 30 + (TARGET_SCROLL - 298) * 0 }
				const pagePt = lerpPt(ptA, { x: claimBox.x + 230, y: claimBox.y + 28 }, easeInOutCubic(lt / S[1].duration))
				const pos = lt < 3.8 ? p2s(camAt(t), 980, 400) : p2s(camAt(t), pagePt.x, pagePt.y)
				const op = lt < 3.8 ? 0 : Math.min(1, (lt - 3.8) / 0.5)
				return { ...pos, style: 'arrow', pressed: false, opacity: op }
			}
			if (t < S[3].start) {
				const lt = t - S[2].start
				const pStart = cursorS1End()
				if (lt <= 0.85) {
					return { ...lerpPt(pStart, pRc, easeInOutCubic(lt / 0.85)), style: 'arrow', pressed: lt >= 0.79 && lt <= 0.92, opacity: 1 }
				}
				if (lt < 1.3) {
					return { ...pRc, style: 'arrow', pressed: false, opacity: 1 }
				}
				if (lt < 1.95) {
					return { ...lerpPt(pRc, parentCenter, easeInOutCubic((lt - 1.3) / 0.65)), style: 'arrow', pressed: false, opacity: 1 }
				}
				if (lt < 2.35) {
					return { ...parentCenter, style: 'arrow', pressed: false, opacity: 1 }
				}
				if (lt < 2.85) {
					return { ...lerpPt(parentCenter, subItemCenter, easeInOutCubic((lt - 2.35) / 0.5)), style: 'arrow', pressed: false, opacity: 1 }
				}
				if (lt < 3.35) {
					return { ...subItemCenter, style: 'arrow', pressed: lt >= 2.97 && lt <= 3.14, opacity: 1 }
				}
				const target = p2s(camAt(t), claimStartPage.x, claimStartPage.y)
				return { ...lerpPt(subItemCenter, target, easeInOutCubic((lt - 3.35) / 1.4)), style: 'crosshair', pressed: false, opacity: 1 }
			}
			if (t < S[4].start) {
				const lt = t - S[3].start
				const k = easeInOutCubic((lt - 1.2) / 2.4)
				const pagePt = lerpPt(claimStartPage, claimEndPage, k)
				return { ...p2s(camAt(t), pagePt.x, pagePt.y), style: 'crosshair', pressed: lt >= 1.2 && lt < 3.65, opacity: 1 }
			}
			if (t < S[5].start) {
				const lt = t - S[4].start
				const p0 = p2s(camAt(t), claimEndPage.x, claimEndPage.y)
				const pBtn = checkBtnCenter ? checkBtnCenter() : { x: 1400, y: 520 }
				const pDrift = lerpPt(p0, pBtn, 0.18)
				if (lt <= 2.6) {
					return { ...lerpPt(p0, pDrift, easeInOutCubic(lt / 2.6)), style: 'arrow', pressed: false, opacity: 1 }
				}
				if (lt <= 4.15) {
					return { ...lerpPt(pDrift, pBtn, easeInOutCubic((lt - 2.6) / 1.55)), style: 'arrow', pressed: false, opacity: 1 }
				}
				if (lt <= 4.95) {
					return { ...pBtn, style: 'arrow', pressed: lt >= 4.4 && lt <= 4.62, opacity: 1 }
				}
				return { ...lerpPt(pBtn, parkedCursor, easeInOutCubic((lt - 4.95) / 0.85)), style: 'arrow', pressed: false, opacity: 1 }
			}
			if (t < S[6].start) {
				return { ...parkedCursor, style: 'arrow', pressed: false, opacity: 0.92 }
			}
			if (t < S[7].start) {
				const lt = t - S[6].start
				const pCopy = m.copyBtnBox ? copyBtnCenter() : parkedCursor
				if (lt <= 0.55) {
					return { ...lerpPt(parkedCursor, pCopy, easeInOutCubic(lt / 0.55)), style: 'arrow', pressed: false, opacity: 1 }
				}
				if (lt <= 1.6) {
					return { ...pCopy, style: 'arrow', pressed: lt >= 0.58 && lt <= 0.75, opacity: 1 }
				}
				const rBtn = m.replyBtnBox ? replyBtnStage(t) : { x: 620, y: 390 }
				if (lt <= 2.8) {
					return { ...lerpPt(pCopy, rBtn, easeInOutCubic((lt - 1.6) / 1.2)), style: 'arrow', pressed: lt >= 2.73 && lt <= 2.86, opacity: 1 }
				}
				if (lt <= 3.0) {
					return { ...rBtn, style: 'arrow', pressed: false, opacity: 1 }
				}
				const cPos = m.composerBox ? composerStage(t) : { x: 800, y: 500 }
				return { ...lerpPt(rBtn, cPos, easeInOutCubic((lt - 3.0) / 0.8)), style: 'arrow', pressed: false, opacity: 1 }
			}
			if (t < S[8].start) {
				const lt = t - S[7].start
				const cStart = m.composerBox ? composerStage(t) : { x: 800, y: 500 }
				const sBtn = m.submitBox ? submitStage(t) : { x: 900, y: 600 }
				if (lt <= 0.5) {
					return { ...lerpPt(cStart, sBtn, easeInOutCubic(lt / 0.5)), style: 'arrow', pressed: lt >= 0.52 && lt <= 0.68, opacity: 1 }
				}
				if (lt < 0.9) return { ...sBtn, style: 'arrow', pressed: false, opacity: 1 }
				const target = p2s(camAt(t), m.payoffMidY ? 960 : 900, m.payoffMidY + 40)
				const pos = lerpPt(sBtn, target, easeInOutCubic((lt - 0.9) / 1.8))
				const op = lt > 4.0 ? Math.max(0, 1 - (lt - 4.0) / 0.9) : 1
				return { ...pos, style: 'arrow', pressed: false, opacity: op }
			}
			return { ...parkedCursor, style: 'arrow', pressed: false, opacity: 0 }
		}

		// -------------------------------------------------------------------
		// Scheduled side-effect actions
		// -------------------------------------------------------------------
		const actions = []
		const addAction = (t, fn, label = '') => actions.push({ t, fn, label })
		addAction(S[2].start + 0.85, async () => {
			ripples.push({ x: cursorAt(S[2].start + 0.85).x, y: cursorAt(S[2].start + 0.85).y, t: S[2].start + 0.85 })
		}, 'right-click ripple')
		addAction(S[2].start + 3.05, async () => {
			ripples.push({ x: subItemCenter.x, y: subItemCenter.y, t: S[2].start + 3.05 })
		}, 'menu click ripple')

		// Context menu click -> real extension region-pick start
		addAction(
			S[2].start + 3.32,
			async () => {
				await feed.bringToFront()
				frontPage = feed
				const r = await popup.evaluate(
					async (tabId) => chrome.runtime.sendMessage({ type: 'startRegionPick', tabId, role: 'input' }),
					feedTabId,
				)
				if (!r?.ok) throw new Error('startRegionPick failed: ' + JSON.stringify(r))
				await feed.waitForFunction(() =>
					document.documentElement.classList.contains('fs-content-region-picking'),
				)
			},
			'startRegionPick',
		)

		// Region drag mouse down / up
		addAction(S[3].start + 1.2, async () => {
			await feed.mouse.move(claimStartPage.x, claimStartPage.y)
			await feed.mouse.down()
		}, 'drag down')
		addAction(
			S[3].start + 3.6,
			async () => {
				await feed.mouse.move(claimEndPage.x, claimEndPage.y)
				await feed.mouse.up()
				// Wait for real draft update from region pick
				let draftOk = false
				for (let i = 0; i < 100; i++) {
					const snap = await popup.evaluate(
						async (tabId) => chrome.runtime.sendMessage({ type: 'getSnapshot', tabId }),
						feedTabId,
					)
					if (snap?.draft?.input?.text?.trim() === claimText) {
						draftOk = true
						break
					}
					await sleep(60)
				}
				if (!draftOk) throw new Error('Draft was not filled from region pick')

				// Prepare real popup page showing the selection
				await popup.bringToFront()
				frontPage = popup
				await popup.goto(`chrome-extension://${extId}/popup.html?tabId=${feedTabId}`, { waitUntil: 'load' })
				await popup.waitForSelector('[data-testid="popup-page-text"]')
				const txt = (await popup.locator('[data-testid="popup-page-text"]').innerText()).trim()
				if (txt !== claimText) throw new Error('Popup page text mismatch: ' + txt)
				m.checkBtnBox = await measurePopup('[data-testid="popup-check-btn"]')
				const fsRect = await popup.evaluate(() => {
					const r = document.querySelector('.fs-popup').getBoundingClientRect()
					return { x: r.x, y: r.y, h: r.height }
				})
				m.popupClipX = fsRect.x
				m.popupClipY = fsRect.y
				m.lastPopupH = Math.ceil(fsRect.h)
				// Measure reply button location on feed (feed currently scrolled)
				m.replyBtnBox = await feed.locator('[data-testid="reply-button"]').boundingBox()
			},
			'drag up & open popup draft',
		)

		// Check click
		addAction(
			S[4].start + 4.15,
			async () => {
				await bringFront(popup)
				const c = { x: m.checkBtnBox.x + m.checkBtnBox.width / 2, y: m.checkBtnBox.y + m.checkBtnBox.height / 2 }
				await popup.mouse.move(c.x, c.y)
			},
			'hover Check',
		)
		addAction(
			S[4].start + 4.5,
			async () => {
				await bringFront(popup)
				const c = { x: m.checkBtnBox.x + m.checkBtnBox.width / 2, y: m.checkBtnBox.y + m.checkBtnBox.height / 2 }
				await popup.mouse.click(c.x, c.y)
				ripples.push({ x: checkBtnCenter().x, y: checkBtnCenter().y, t: S[4].start + 4.5 })
			},
			'click Check',
		)

		// Stream advances
		let prevExpected = 0
		const doAdvance = async () => {
			const r = await sse.advance()
			prevExpected = r.expectedChars ?? prevExpected
			if (r.done) return r
			// Wait for real UI update; tolerate 250 ms coordinator throttle
			const t0 = Date.now()
			let textLen = 0
			while (Date.now() - t0 < 650) {
				textLen = await popup.evaluate(
					() => document.querySelector('[data-testid="popup-result"]')?.textContent?.length ?? 0,
				)
				if (textLen >= prevExpected) break
				await sleep(25)
			}
			await popup.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))
			return r
		}

		// First piece ("Verdict: Misleading.") right at the end of scene 4
		addAction(S[4].start + 6.3, doAdvance, 'first verdict stream chunk')

		// Remaining pieces spread across scene 5 up to local 8.1s
		const remPieces = STREAM_PIECES.length - 1
		for (let i = 0; i < remPieces; i++) {
			const frac = remPieces === 1 ? 1 : i / (remPieces - 1)
			const lt = 0.8 + frac * (8.1 - 0.8)
			const isLast = i === remPieces - 1
			addAction(
				S[5].start + lt,
				async () => {
					await doAdvance()
					if (isLast) {
						// Strictly verify finished state and full text
						const t0 = Date.now()
						while (Date.now() - t0 < 12000) {
							const st = await popup.evaluate(() => {
								const txt = document.querySelector('[data-testid="popup-result"]')?.textContent || ''
								const badge = Array.from(document.querySelectorAll('body *')).find(
									(e) => e.children.length === 0 && e.textContent?.trim() === 'Finished',
								)
								return { txt, badge: !!badge }
							})
							if (st.badge && st.txt === RESULT) break
							await sleep(60)
						}
						m.copyBtnBox = await measurePopup('[data-testid="result-copy-btn"]')
						m.verdictLineBox = await popup.evaluate(() => {
							const art = document.querySelector('[data-testid="popup-result"]')
							const tn = art.firstChild
							if (!tn || tn.nodeType !== 3) {
								const r = art.getBoundingClientRect()
								return { x: r.x, y: r.y, width: 210, height: 26 }
							}
							const range = document.createRange()
							const endIdx = (art.textContent || '').indexOf('\n')
							range.setStart(tn, 0)
							range.setEnd(tn, endIdx > 0 ? endIdx : 19)
							const r = range.getBoundingClientRect()
							return { x: r.x, y: r.y, width: r.width, height: r.height }
						})
						const fsRect = await popup.evaluate(() => {
							const r = document.querySelector('.fs-popup').getBoundingClientRect()
							return { x: r.x, y: r.y, h: r.height }
						})
						m.popupClipX = fsRect.x
						m.popupClipY = fsRect.y
						m.lastPopupH = Math.ceil(fsRect.h)
						m.popupStreamDoneAt = S[5].start + lt
					}
				},
				isLast ? 'stream done' : `stream chunk ${i + 2}`,
			)
		}

		// Copy result
		addAction(
			S[6].start + 0.65,
			async () => {
				await bringFront(popup)
				// Refresh copy box position right before clicking
				m.copyBtnBox = await measurePopup('[data-testid="result-copy-btn"]')
				const c = { x: m.copyBtnBox.x + m.copyBtnBox.width / 2, y: m.copyBtnBox.y + m.copyBtnBox.height / 2 }
				await popup.mouse.move(c.x, c.y)
				await popup.mouse.click(c.x, c.y)
				ripples.push({ x: popupBoxCenterStage(m.copyBtnBox).x, y: popupBoxCenterStage(m.copyBtnBox).y, t: S[6].start + 0.65 })
				// Real v6 feedback is the Copy button switching to ✓
				await popup.waitForFunction(
					() => (document.querySelector('[data-testid="result-copy-btn"]')?.textContent || '').includes('✓'),
					null,
					{ timeout: 5000 },
				)
				m.copiedText = await popup.evaluate(() => navigator.clipboard.readText())
				if (m.copiedText !== RESULT) throw new Error('Clipboard text does not match RESULT!')
				await sleep(120)
			},
			'click Copy and verify clipboard',
		)

		// Bring feed to front before clicking reply button
		addAction(S[6].start + 1.65, async () => {
			await feed.bringToFront()
			frontPage = feed
			m.replyBtnBox = await feed.locator('[data-testid="reply-button"]').boundingBox()
		}, 'feed front before reply')

		// Open reply composer
		addAction(
			S[6].start + 2.8,
			async () => {
				await bringFront(feed)
				const b = await feed.locator('[data-testid="reply-button"]').boundingBox()
				m.replyBtnBox = b
				await feed.mouse.click(b.x + b.width / 2, b.y + b.height / 2)
				await feed.waitForFunction(() => {
					const el = document.getElementById('composer-modal')
					return el && el.hidden === false
				})
				await sleep(120)
				m.composerBox = await feed.locator('[data-testid="reply-composer"]').boundingBox()
				m.submitBox = await feed.locator('[data-testid="reply-submit"]').boundingBox()
				// Ensure modal sits comfortably above subtitles (keep overlay unclipped)
				const modalInfo = await feed.evaluate(() => {
					const m = document.getElementById('composer-modal')
					const card = m.querySelector('.modal-card, .composer-card, [role="dialog"]') || m.firstElementChild || m
					const r = card.getBoundingClientRect()
					return { top: r.top, bottom: r.bottom, tag: card.className }
				})
				if (modalInfo.bottom > 915) {
					const shift = modalInfo.bottom - 900
					await feed.evaluate((sh) => {
						const m = document.getElementById('composer-modal')
						const card = m.querySelector('.modal-card, .composer-card, [role="dialog"]') || m.firstElementChild || m
						card.style.transform = `translateY(${-sh}px)`
					}, shift)
					m.composerBox = await feed.locator('[data-testid="reply-composer"]').boundingBox()
					m.submitBox = await feed.locator('[data-testid="reply-submit"]').boundingBox()
				}
			},
			'open reply composer',
		)

		// Paste from real clipboard
		addAction(
			S[6].start + 4.1,
			async () => {
				// Use the clipboard content written by the extension and verified via readText in popup context
				// (http://pulse.example is not a secure context for navigator.clipboard on the feed page itself).
				const clip = m.copiedText
				if (!clip || clip !== RESULT) throw new Error('Clipboard content missing before paste')
				await feed.locator('[data-testid="reply-composer"]').focus()
				await feed.keyboard.insertText(clip)
				await feed.evaluate(() => {
					const ta = document.querySelector('[data-testid="reply-composer"]')
					ta.style.height = '232px'
					ta.scrollTop = 0
					ta.blur()
				})
				const val = await feed.locator('[data-testid="reply-composer"]').inputValue()
				if (val !== clip || val !== RESULT) throw new Error('Pasted composer text mismatch')
			},
			'paste reply from clipboard',
		)

		// Submit reply
		addAction(
			S[7].start + 0.6,
			async () => {
				await bringFront(feed)
				const sb = await feed.locator('[data-testid="reply-submit"]').boundingBox()
				await feed.mouse.click(sb.x + sb.width / 2, sb.y + sb.height / 2)
				await feed.waitForSelector('[data-testid="posted-reply"]', { timeout: 5000 })
				const posted = (await feed.locator('[data-testid="posted-reply"]').innerText()).trim()
				if (posted !== RESULT.trim()) throw new Error('Posted reply mismatch')
				await sleep(80)
				const topPost = await feed.locator('[data-testid="target-post"]').boundingBox()
				const replyCardBox = await feed.evaluate(() => {
					const p = document.querySelector('[data-testid="posted-reply"]')
					const card = p.closest('.posted-reply-card') || p.parentElement || p
					const r = card.getBoundingClientRect()
					return { top: r.top, bottom: r.bottom }
				})
				const topY = topPost.y + 10
				const botY = replyCardBox.bottom - 4
				m.payoffMidY = (topY + botY) / 2
				m.payoffZ = Math.min(1.06, Math.max(0.94, 860 / (botY - topY)))
			},
			'submit reply',
		)

		actions.sort((a, b) => a.t - b.t)

		// Context menu render state
		const menuStateAt = (t) => {
			const hidden = { visible: false, x: menuPos.x, y: menuPos.y, opacity: 0, scale: 0.97, hoverIndex: -1 }
			if (t < S[2].start + 0.95 || t >= S[2].start + 3.28) return hidden
			const lt = t - S[2].start
			const openK = easeOutCubic((lt - 0.95) / 0.15)
			const closeK = lt > 3.1 ? Math.max(0, (lt - 3.1) / 0.18) : 0
			const opacity = openK * (1 - closeK)
			const scale = 0.97 + 0.03 * openK - 0.02 * closeK
			// data-mi="6" is the Fact Spreader parent group; keep highlighted while submenu is open
			const hoverIndex = lt >= 1.78 ? 6 : -1
			return { visible: opacity > 0.01, x: menuPos.x, y: menuPos.y, opacity, scale, hoverIndex }
		}

		const submenuStateAt = (t) => {
			const hidden = { visible: false, x: subPos.x, y: subPos.y, opacity: 0, scale: 0.97, hoverIndex: -1 }
			if (t < S[2].start + 1.95 || t >= S[2].start + 3.28) return hidden
			const lt = t - S[2].start
			const openK = easeOutCubic((lt - 1.95) / 0.15)
			const closeK = lt > 3.1 ? Math.max(0, (lt - 3.1) / 0.18) : 0
			const opacity = openK * (1 - closeK)
			const scale = 0.97 + 0.03 * openK - 0.02 * closeK
			const hoverIndex = lt >= 2.68 ? 0 : -1
			return { visible: opacity > 0.01, x: subPos.x, y: subPos.y, opacity, scale, hoverIndex }
		}

		const calloutAt = (t) => {
			const lt = t - S[1].start
			if (lt < 0.3 || lt > 4.8) return { opacity: 0, x: 96, y: 200, html: '' }
			const fadeIn = Math.min(1, (lt - 0.3) / 0.5)
			const fadeOut = Math.min(1, (4.8 - lt) / 0.5)
			const op = Math.min(fadeIn, fadeOut)
			return {
				opacity: op,
				x: 96,
				y: 205,
				ty: (1 - easeOutCubic(fadeIn)) * 16,
				html: 'Sound familiar?<span class="sub">Wild claims are everywhere.</span>',
			}
		}

		const ringAt = (t) => {
			if (!m.verdictLineBox) return { opacity: 0 }
			const lt = t - S[5].start
			if (lt < 8.5 || lt > 11.4) return { opacity: 0 }
			const op = Math.min(1, (lt - 8.5) / 0.35, (11.4 - lt) / 0.4)
			const r = popupToStage(m.verdictLineBox)
			return { x: r.x - 10, y: r.y - 5, w: r.w + 20, h: r.h + 10, opacity: op * 0.95 }
		}

		const subtitleAt = (t) => {
			const cue = timeline.subtitles.find((c) => c.scene !== 8 && t >= c.start && t < c.end)
			if (!cue) return { text: '', opacity: 0 }
			const op = Math.min(1, (t - cue.start) / 0.09, (cue.end - t) / 0.09)
			return { text: cue.text, opacity: Math.max(0, op) }
		}

		const buildState = (t) => {
			const pc = popupCardAt(t)
			const lt8 = t - S[8].start
			const ecOp = t >= S[8].start ? easeInOutCubic(lt8 / 0.5) : 0
			return {
				t,
				cam: camAt(t),
				menu: menuStateAt(t),
				submenu: submenuStateAt(t),
				popup: pc,
				ring: ringAt(t),
				callout: calloutAt(t),
				subtitle: subtitleAt(t),
				cursor: cursorAt(t),
				ripples: ripples
					.filter((r) => t >= r.t && t - r.t < 0.5)
					.map((r) => ({ x: r.x, y: r.y, age: t - r.t })),
				endcard: { opacity: ecOp, localT: Math.max(0, lt8) },
			}
		}

		// -------------------------------------------------------------------
		// Execution loop
		// -------------------------------------------------------------------
		const ripples = []
		let actionIdx = 0
		let feedSeq = 0
		let popupSeq = 0
		let cachedPopupSet = false

		const runDueActions = async (t) => {
			while (actionIdx < actions.length && actions[actionIdx].t <= t + 1e-9) {
				const a = actions[actionIdx++]
				await a.fn()
				rev.feed++
				rev.popup++
			}
		}

		// Per-frame continuous synchronization (region-pick hover outline tracking cursor)
		const beforeCapture = async (t) => {
			// During region-pick hover & drag sync extension content-script mouse position
			if (t >= S[2].start + 3.35 && t <= S[3].start + 3.7) {
				const cur = cursorAt(t)
				const p = s2p(camAt(t), cur.x, cur.y)
				await feed.bringToFront()
				frontPage = feed
				await feed.mouse.move(p.x, p.y)
				rev.feed++
			}
		}

		let lastCapFeedCam = null
		let lastCapFeedScroll = -999
		let lastCapFeedRev = -1
		let lastCapPopupRev = -1
		let lastCapPopupH = -1

		const renderAndCaptureFrame = async (t, frameIndex) => {
			await beforeCapture(t)
			const camNow = camAt(t)
			const camChanged =
				!lastCapFeedCam ||
				Math.abs(camNow.z - lastCapFeedCam.z) > 1e-5 ||
				Math.abs(camNow.tx - lastCapFeedCam.tx) > 0.05 ||
				Math.abs(camNow.ty - lastCapFeedCam.ty) > 0.05
			if (lastCapFeedRev !== rev.feed || camChanged || lastCapFeedScroll !== lastScrollY) {
				const url = await shootFeed()
				await stagePage.evaluate(([u, seq]) => window.__setFeedImage(u, seq), [url, ++feedSeq])
				lastCapFeedRev = rev.feed
				lastCapFeedCam = { ...camNow }
				lastCapFeedScroll = lastScrollY
			}
			let popupGrew = false
			if (t >= S[4].start && t < S[6].start + 1.7) {
				const fsH = await popup.evaluate(() => {
					const el = document.querySelector('.fs-popup')
					return el ? el.getBoundingClientRect().height : 600
				})
				const nextH = Math.ceil(fsH)
				if (nextH > m.lastPopupH + 0.5) {
					m.lastPopupH = nextH
					popupGrew = true
				}
			}
			if (lastCapPopupRev !== rev.popup || lastCapPopupH !== m.lastPopupH || popupGrew || !cachedPopupSet) {
				const pc = popupCardAt(t)
				if (pc.visible || t >= S[4].start) {
					// Keep ✓ badge visible during slow frame-by-frame capture (real timeout is 1.5s wall)
					if (t >= S[6].start + 0.65 && t < S[6].start + 1.95) {
						await popup.evaluate(() => {
							const b = document.querySelector('[data-testid="result-copy-btn"]')
							if (b && !b.textContent.includes('✓')) b.textContent = '✓'
						})
					}
					await bringFront(popup)
					const clipH = Math.ceil(m.lastPopupH)
					const { data } = await popupCdp.send('Page.captureScreenshot', {
						format: 'jpeg',
						quality: 95,
						clip: { x: m.popupClipX, y: m.popupClipY, width: 400, height: clipH, scale: 1 },
						captureBeyondViewport: true,
					})
					m.capturedClipH = clipH
					await stagePage.evaluate(
						([u, seq]) => window.__setPopupImage(u, seq),
						['data:image/jpeg;base64,' + data, ++popupSeq],
					)
					cachedPopupSet = true
					lastCapPopupRev = rev.popup
					lastCapPopupH = m.lastPopupH
				}
			}
			const state = buildState(t)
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
				const file = path.join(STILLS_DIR, `still-f${String(frameIndex).padStart(5, '0')}-s${sceneNum}-t${t.toFixed(2)}.jpg`)
				fs.writeFileSync(file, buf)
			} else {
				const file = path.join(FRAMES_DIR, `frame_${String(frameIndex).padStart(5, '0')}.jpg`)
				fs.writeFileSync(file, buf)
			}
		}

		if (STILLS_ONLY) {
			const targetsLt = [
				[1, 1.1], [1, 5.8],
				[2, 1.2], [2, 2.2], [2, 2.95],
				[3, 2.3], [3, 5.0],
				[4, 2.0], [4, 5.3],
				[5, 3.5], [5, 10.0],
				[6, 1.25], [6, 5.1],
				[7, 3.2],
				[8, 3.5],
			]
			const stillTimes = new Set(targetsLt.map(([sc, lt]) => Math.round((S[sc].start + lt) * FPS)))
			const stillFrames = Array.from(stillTimes).sort((a, b) => a - b)
			const eventSet = new Set(stillFrames)
			for (const a of actions) eventSet.add(Math.floor(a.t * FPS))
			const ordered = Array.from(eventSet).sort((a, b) => a - b)
			const stillSet = new Set(stillFrames)
			const startWall = Date.now()
			for (const f of ordered) {
				const t = f / FPS
				await applyScroll(t)
				await runDueActions(t)
				if (stillSet.has(f)) {
					const t0 = Date.now()
					await renderAndCaptureFrame(t, f)
					console.log(`[still] frame ${f} (t=${t.toFixed(2)}s) captured in ${Date.now() - t0} ms`)
				}
			}
			console.log(`Stills pass finished in ${((Date.now() - startWall) / 1000).toFixed(1)}s`)
		} else {
			fs.rmSync(FRAMES_DIR, { recursive: true, force: true })
			fs.mkdirSync(FRAMES_DIR, { recursive: true })
			const startWall = Date.now()
			for (let f = 0; f < timeline.totalFrames; f++) {
				const t = f / FPS
				await applyScroll(t)
				await runDueActions(t)
				await renderAndCaptureFrame(t, f)
				if (f % 120 === 0 || f === timeline.totalFrames - 1) {
					const elapsed = (Date.now() - startWall) / 1000
					const doneFrac = (f + 1) / timeline.totalFrames
					const eta = doneFrac > 0 ? (elapsed / doneFrac - elapsed).toFixed(0) : '?'
					console.log(`[frame] ${f + 1}/${timeline.totalFrames} (${((f / FPS) || 0).toFixed(1)}s video) — elapsed ${elapsed.toFixed(0)}s, ETA ~${eta}s`)
				}
			}
		}

		await stageBrowser.close()
		await cleanup()
		console.log('Recording pass complete.')
	} catch (err) {
		console.error('Recording failed:', err)
		await cleanup()
		process.exitCode = 1
	}
}

main()
