import en from './i18n-en'
import de from './i18n-de'
import es from './i18n-es'
import fr from './i18n-fr'
import pt from './i18n-pt'
import type { UiLanguage, UiLocale } from '../model/types'
import { KEYS, isUiLanguage } from '../model/schema'

export type { UiLocale } from '../model/types'

export const UI_LOCALES: UiLocale[] = ['en', 'de', 'es', 'fr', 'pt']

export const UI_LOCALE_LABELS: Record<UiLocale, string> = {
	en: 'English',
	de: 'Deutsch',
	es: 'Español',
	fr: 'Français',
	pt: 'Português',
}

export const translations: Record<UiLocale, Record<string, string>> = { en, de, es, fr, pt }

let languageSetting: UiLanguage = 'auto'
const localeListeners = new Set<() => void>()
let storageListenerRegistered = false

export function localeFromLanguage(language: string | undefined | null): UiLocale {
	const lang = (language ?? '').toLowerCase()
	if (lang.startsWith('de')) return 'de'
	if (lang.startsWith('es')) return 'es'
	if (lang.startsWith('fr')) return 'fr'
	if (lang.startsWith('pt')) return 'pt'
	return 'en'
}

function browserLanguage(): string {
	try {
		return chrome.i18n.getUILanguage()
	} catch {
		return 'en'
	}
}

export function resolveUiLocale(
	setting: UiLanguage | undefined,
	browserLang?: string | null,
): UiLocale {
	if (setting && setting !== 'auto') return setting
	return localeFromLanguage(browserLang !== undefined ? browserLang : browserLanguage())
}

export function currentLocale(): UiLocale {
	return resolveUiLocale(languageSetting)
}

export function getLanguageSetting(): UiLanguage {
	return languageSetting
}

export function applyLanguageSetting(setting: unknown): void {
	const next: UiLanguage = isUiLanguage(setting) ? setting : 'auto'
	const previousLocale = currentLocale()
	languageSetting = next
	if (currentLocale() !== previousLocale) notifyLocaleChange()
}

export function onLocaleChange(listener: () => void): () => void {
	localeListeners.add(listener)
	return () => localeListeners.delete(listener)
}

function notifyLocaleChange(): void {
	for (const listener of localeListeners) listener()
}

/**
 * Loads fs:ui.language from chrome.storage.local and keeps it in sync across
 * popup, options tab and service worker. Safe to call without chrome APIs.
 */
export async function initLocaleSync(): Promise<void> {
	if (typeof chrome === 'undefined' || !chrome.storage?.local) return
	try {
		const raw = await chrome.storage.local.get([KEYS.ui])
		const ui = raw[KEYS.ui] as { language?: unknown } | undefined
		applyLanguageSetting(ui?.language)
	} catch {
		// storage unavailable: keep browser locale
	}
	if (storageListenerRegistered || !chrome.storage.onChanged) return
	storageListenerRegistered = true
	chrome.storage.onChanged.addListener((changes, areaName) => {
		if (areaName !== 'local' || !changes[KEYS.ui]) return
		const ui = changes[KEYS.ui].newValue as { language?: unknown } | undefined
		applyLanguageSetting(ui?.language)
	})
}

export function translate(
	locale: UiLocale,
	key: string,
	params?: Record<string, string | number>,
): string {
	const singularKey = params && params.count === 1 ? key + '.one' : ''
	const template =
		(singularKey && (translations[locale][singularKey] ?? translations.en[singularKey])) ||
		translations[locale][key] ||
		translations.en[key] ||
		key
	if (!params) return template
	return template.replace(/\{(\w+)\}/g, (match, name: string) =>
		typeof params[name] === 'undefined' ? match : String(params[name]),
	)
}

export function t(key: string, params?: Record<string, string | number>): string {
	return translate(currentLocale(), key, params)
}
