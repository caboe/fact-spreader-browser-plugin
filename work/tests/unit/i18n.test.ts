import { describe, expect, it } from 'vitest'
import {
	applyLanguageSetting,
	currentLocale,
	onLocaleChange,
	resolveUiLocale,
	translations,
	translate,
	localeFromLanguage,
} from '../../src/lib/ui/i18n'
import { ERROR_CODES } from '../../src/lib/model/types'
import { isValidSettingsValue } from '../../src/lib/model/schema'
import { readSettings, type StorageAreaLike } from '../../src/lib/storage/local'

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

	it('resolves the ui language override with browser fallback for auto', () => {
		expect(resolveUiLocale('fr', 'de-DE')).toBe('fr')
		expect(resolveUiLocale('pt', 'en-US')).toBe('pt')
		expect(resolveUiLocale('auto', 'es-ES')).toBe('es')
		expect(resolveUiLocale(undefined, 'fr-CA')).toBe('fr')
	})

	it('validates ui.language in settings and notifies listeners on effective change', () => {
		expect(isValidSettingsValue('ui', { hasSeenIntroduction: false })).toBe(true)
		expect(isValidSettingsValue('ui', { hasSeenIntroduction: false, language: 'auto' })).toBe(true)
		expect(isValidSettingsValue('ui', { hasSeenIntroduction: true, language: 'pt' })).toBe(true)
		expect(isValidSettingsValue('ui', { hasSeenIntroduction: true, language: 'it' })).toBe(false)
		expect(isValidSettingsValue('ui', { hasSeenIntroduction: true, language: null })).toBe(false)

		let calls = 0
		const unsubscribe = onLocaleChange(() => calls++)
		applyLanguageSetting('de')
		expect(currentLocale()).toBe('de')
		expect(calls).toBe(1)
		applyLanguageSetting('it')
		expect(currentLocale()).toBe('en')
		expect(calls).toBe(2)
		applyLanguageSetting('auto')
		unsubscribe()
		expect(calls).toBe(2)
	})

	it('defaults stored fs:ui without language to auto in readSettings', async () => {
		const area: StorageAreaLike = {
			get: async () => ({ 'fs:ui': { hasSeenIntroduction: true } }),
			set: async () => {},
		}
		const { settings, invalid } = await readSettings(area)
		expect(invalid).not.toContain('ui')
		expect(settings.ui).toEqual({ hasSeenIntroduction: true, language: 'auto' })
	})
})
