<script lang="ts">
	import { t } from '../i18n'
	let { sourceUrl, title }: { sourceUrl?: string; title?: string } = $props()

	const host = $derived.by(() => {
		if (!sourceUrl) return ''
		try {
			return new URL(sourceUrl).hostname
		} catch {
			return sourceUrl
		}
	})
</script>

{#if sourceUrl}
	<p class="fs-muted" data-testid="popup-source-line" title={sourceUrl}>
		{t('sourceLine.label', { host })}{title ? ' · ' + title : ''}
	</p>
{/if}
