import { test, expect } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { FakeProvider } from '../support/FakeProvider'
import * as h from './helpers'

async function scan(page: import('@playwright/test').Page) {
	const results = await new AxeBuilder({
		page: page as unknown as ConstructorParameters<typeof AxeBuilder>[0]['page'],
	})
		.withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
		.analyze()
	return results.violations.map((v) => ({
		id: v.id,
		impact: v.impact,
		nodes: v.nodes.map((n) => n.target),
	}))
}

test('popup and options pass an axe scan (level A and AA)', async () => {
	const provider = new FakeProvider()
	await provider.start()
	const { context, worker, extensionId } = await h.launchExtension()
	try {
		const page = await context.newPage()
		await page.goto(provider.baseUrl + '/test-page')
		const tabId = await h.getTabId(worker, provider.baseUrl)
		const popup = await h.openPopup(context, extensionId, tabId)
		await h.saveEndpoint(popup, h.makeEndpoint({ url: provider.baseUrl + '/v1/chat/completions' }))
		await h.send(popup, {
			type: 'updateDraft',
			tabId,
			patch: { input: { kind: 'text', text: 'Aussage', source: 'typed', edited: true } },
		})
		await popup.waitForTimeout(200)
		expect(await scan(popup)).toEqual([])

		const options = await context.newPage()
		await options.goto('chrome-extension://' + extensionId + '/options.html')
		await options.waitForSelector('[data-testid="options-title"]')
		expect(await scan(options)).toEqual([])
	} finally {
		await context.close()
		await provider.stop()
	}
})
