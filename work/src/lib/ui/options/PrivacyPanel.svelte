<script lang="ts">
	import { t } from '../i18n'
	let { version }: { version: string } = $props()
</script>

<section class="fs-card" id="privacy-panel">
	<h2>{t('privacy.title')}</h2>
	<p>{t('privacy.body')}</p>
	<p class="fs-muted">{t('privacy.version', { version })}</p>
</section>
