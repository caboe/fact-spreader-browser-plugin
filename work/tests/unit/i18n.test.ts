import { describe, expect, it } from 'vitest'
import { translations, translate, localeFromLanguage } from '../../src/lib/ui/i18n'
import { ERROR_CODES } from '../../src/lib/model/types'

describe('ui translations', () => {
	it('all five locales have the same keys as English', () => {
		const enKeys = Object.keys(translations.en).sort()
		for (const locale of ['de', 'es', 'fr', 'pt'] as const) {
			expect(Object.keys(translations[locale]).sort()).toEqual(enKeys)
		}
	})

	it('has an error message for every error code in every locale', () => {
		for (const code of ERROR_CODES) {
			for (const locale of ['en', 'de', 'es', 'fr', 'pt'] as const) {
				expect(typeof translations[locale]['error.' + code]).toBe('string')
				expect(translations[locale]['error.' + code].length).toBeGreaterThan(0)
			}
		}
	})

	it('resolves locales from browser language and interpolates params', () => {
		expect(localeFromLanguage('de-DE')).toBe('de')
		expect(localeFromLanguage('fr-CA')).toBe('fr')
		expect(localeFromLanguage('pt-BR')).toBe('pt')
		expect(localeFromLanguage('ja-JP')).toBe('en')
		expect(translate('en', 'endpoint.testOk', { ms: 12, model: 'm' })).toBe('Answered in 12 ms (m)')
	})
})
