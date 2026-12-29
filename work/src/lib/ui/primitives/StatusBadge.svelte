<script lang="ts">
	let { text, tone = 'neutral' }: { text: string; tone?: 'neutral' | 'error' | 'active' } = $props()
</script>

<span class="fs-status {tone === 'error' ? 'fs-status-error' : ''}">{text}</span>
