import { describe, expect, it } from 'vitest'
import {
	assembleSystemPrompt,
	allRoles,
	missingPlaceholders,
} from '../../src/lib/prompt/getSystemRole'
import { roleTemplate } from '../../src/lib/prompt/roleTemplate'

describe('prompt assembly', () => {
	it('replaces role style and word count', () => {
		const p = assembleSystemPrompt('Style: {roleStyle} Count: {wordCount}', 'Rolle', 30)
		expect(p.startsWith('Style: Rolle Count: 30')).toBe(true)
	})

	it('appends context only when present', () => {
		expect(assembleSystemPrompt('{roleStyle} {wordCount}', 'r', 3)).not.toContain(
			'ADDITIONAL CONTEXT',
		)
		expect(assembleSystemPrompt('{roleStyle} {wordCount}', 'r', 3, 'Kontext')).toContain('Kontext')
	})

	it('always includes the current date outside the context block', () => {
		const now = new Date(2026, 11, 29)
		const withoutContext = assembleSystemPrompt('{roleStyle}', 'r', 3, undefined, now)
		expect(withoutContext).toContain('Current date: 2026-12-29')
		const withContext = assembleSystemPrompt('{roleStyle}', 'r', 3, 'Termin am 31.12.2026', now)
		expect(withContext.indexOf('Current date: 2026-12-29')).toBeLessThan(
			withContext.indexOf('--ADDITIONAL CONTEXT--'),
		)
	})

	it('applies overrides and keeps built-in roles', () => {
		const roles = allRoles({
			custom: [{ id: 'x', role: 'eigene' }],
			overrides: { scientist: 'neu' },
		})
		expect(roles.find((r) => r.id === 'scientist')?.role).toBe('neu')
		expect(roles.find((r) => r.id === 'satirist')?.role.length).toBeGreaterThan(0)
		expect(roles.find((r) => r.id === 'x')?.role).toBe('eigene')
	})

	it('finds missing placeholders', () => {
		expect(missingPlaceholders(roleTemplate)).toEqual([])
		expect(missingPlaceholders('nur Text')).toEqual(['{roleStyle}', '{wordCount}'])
	})
})

describe('schema', () => {
	it('rejects invalid endpoint shapes', async () => {
		const { isEndpoint, isFsDefaults, clampWordCount, defaultDefaults } = await import(
			'../../src/lib/model/schema'
		)
		expect(isEndpoint({ id: 'x' })).toBe(false)
		expect(isFsDefaults(defaultDefaults())).toBe(true)
		expect(isFsDefaults({ roleId: 'x' })).toBe(false)
		expect(clampWordCount(1)).toBe(3)
		expect(clampWordCount(9999)).toBe(500)
	})
})

it('keeps $&, $$ and backticks in role styles literal without String.replace substitution', () => {
	const style = `LaTeX $$E=mc^2$$ and literal $& and $\` and $' stay intact`
	const out = assembleSystemPrompt('{roleStyle} | {wordCount}', style, 42)
	expect(out.startsWith(style + ' | 42')).toBe(true)
})

it('built-in role examples do not contradict the plain-text heading rule with ### markdown', async () => {
	const { basicRoles } = await import('../../src/lib/prompt/roleTemplate')
	for (const r of basicRoles) expect(r.role).not.toContain('###')
})
