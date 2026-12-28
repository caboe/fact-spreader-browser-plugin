import { basicRoles, roleTemplate } from './roleTemplate'
import type { FsRoles, Role } from '../model/types'

export function allRoles(roles: FsRoles): Role[] {
	const builtin = basicRoles.map((role) => ({
		id: role.id,
		role: roles.overrides[role.id] ?? role.role,
	}))
	return [...builtin, ...roles.custom]
}

export function findRole(roles: FsRoles, id: string): Role | undefined {
	return allRoles(roles).find((role) => role.id === id)
}

export function roleName(roles: FsRoles, id: string): string {
	const role = findRole(roles, id)
	return role?.id ?? id
}

export function effectiveTemplate(roles: FsRoles): string {
	return roles.templateOverride ?? roleTemplate
}

export function missingPlaceholders(template: string): string[] {
	const missing: string[] = []
	if (!template.includes('{roleStyle}')) missing.push('{roleStyle}')
	if (!template.includes('{wordCount}')) missing.push('{wordCount}')
	return missing
}

export function assembleSystemPrompt(
	template: string,
	roleStyle: string,
	wordCount: number,
	contextText?: string,
): string {
	let prompt = template.replace(/{roleStyle}/g, roleStyle).replace(/{wordCount}/g, String(wordCount))
	const context = contextText?.trim()
	if (context) {
		prompt +=
			'\n\n--ADDITIONAL CONTEXT--:\nThe user has provided the following context, which should be taken into account when fact-checking: "' +
			context +
			'". Use this information to make your fact-checking more precise and relevant.'
	}
	return prompt
}
