<script lang="ts">
	import { t } from '../i18n'
	let { version }: { version: string } = $props()
</script>

<div id="privacy-panel">
	<h2 id="privacy-heading">{t('privacy.title')}</h2>
	<p>{t('privacy.body')}</p>
	<p class="fs-muted">{t('privacy.version', { version })}</p>
</div>
