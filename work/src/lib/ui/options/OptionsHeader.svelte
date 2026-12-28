<script lang="ts">
	import { t } from '../i18n'

	const items = [
		{ id: 'start', key: 'nav.start' },
		{ id: 'language', key: 'nav.language' },
		{ id: 'endpoints', key: 'nav.endpoints' },
		{ id: 'roles', key: 'nav.roles' },
		{ id: 'answer', key: 'nav.answer' },
		{ id: 'rag', key: 'nav.rag' },
		{ id: 'privacy', key: 'nav.privacy' },
	] as const

	function go(id: string): void {
		history.replaceState(null, '', '#' + id)
		document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' })
	}
</script>

<header class="fs-options-header">
	<div class="fs-page-inner fs-options-header-inner">
		<a
			class="fs-brand"
			href="#start"
			onclick={(e) => {
				e.preventDefault()
				go('start')
			}}
		>
			<img src="/brand/Fact-Spreader_Logo_RGB-Haken.svg" alt="" />
			<span>Fact Spreader</span>
		</a>
		<nav aria-label={t('a11y.sections')}>
			{#each items as item (item.id)}
				<button class="fs-nav-btn" type="button" onclick={() => go(item.id)}>{t(item.key)}</button>
			{/each}
		</nav>
	</div>
</header>

<style>
	.fs-options-header {
		position: sticky;
		top: 0;
		z-index: var(--z-header);
		background: var(--header-surface);
		backdrop-filter: blur(12px);
		border-bottom: 1px solid var(--border);
	}
	.fs-options-header-inner {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 16px;
		padding-top: 8px;
		padding-bottom: 8px;
	}
	.fs-brand {
		text-decoration: none;
		color: var(--text);
	}
	nav {
		display: flex;
		flex-wrap: wrap;
		gap: 2px;
	}
	.fs-nav-btn {
		min-height: 32px;
		padding: 0 10px;
		border-radius: 24px;
		border: 0;
		background: transparent;
		color: var(--text);
		font: inherit;
		cursor: pointer;
	}
	.fs-nav-btn:hover {
		background: var(--surface-selected);
	}
</style>
