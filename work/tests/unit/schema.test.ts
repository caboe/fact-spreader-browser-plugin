import { describe, expect, it } from 'vitest'
import { isFsRoles, defaultRoles } from '../../src/lib/model/schema'

describe('role schema validation', () => {
	it('accepts unique non-empty custom role ids', () => {
		expect(isFsRoles({ ...defaultRoles(), custom: [{ id: 'my-role', role: 'Text' }] })).toBe(true)
	})

	it('rejects empty, duplicate and built-in colliding custom role ids', () => {
		expect(isFsRoles({ ...defaultRoles(), custom: [{ id: '   ', role: 'Text' }] })).toBe(false)
		expect(
			isFsRoles({
				...defaultRoles(),
				custom: [
					{ id: 'dup', role: 'A' },
					{ id: 'dup', role: 'B' },
				],
			}),
		).toBe(false)
		expect(isFsRoles({ ...defaultRoles(), custom: [{ id: 'scientist', role: 'A' }] })).toBe(false)
		expect(isFsRoles({ ...defaultRoles(), custom: [{ id: 'satirist', role: 'B' }] })).toBe(false)
	})
})
