import en from './i18n-en'
import de from './i18n-de'
import es from './i18n-es'
import fr from './i18n-fr'
import pt from './i18n-pt'

export type UiLocale = 'en' | 'de' | 'es' | 'fr' | 'pt'

export const translations: Record<UiLocale, Record<string, string>> = { en, de, es, fr, pt }

export function localeFromLanguage(language: string | undefined | null): UiLocale {
	const lang = (language ?? '').toLowerCase()
	if (lang.startsWith('de')) return 'de'
	if (lang.startsWith('es')) return 'es'
	if (lang.startsWith('fr')) return 'fr'
	if (lang.startsWith('pt')) return 'pt'
	return 'en'
}

export function currentLocale(): UiLocale {
	try {
		return localeFromLanguage(chrome.i18n.getUILanguage())
	} catch {
		return 'en'
	}
}

export function translate(locale: UiLocale, key: string, params?: Record<string, string | number>): string {
	const template = translations[locale][key] ?? translations.en[key] ?? key
	if (!params) return template
	return template.replace(/\{(\w+)\}/g, (match, name: string) =>
		typeof params[name] === 'undefined' ? match : String(params[name]),
	)
}

export function t(key: string, params?: Record<string, string | number>): string {
	return translate(currentLocale(), key, params)
}
