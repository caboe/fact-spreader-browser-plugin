<script lang="ts">
	let { label = 'Fortschritt' }: { label?: string } = $props()
</script>

<div class="fs-progress" role="progressbar" aria-label={label} aria-valuetext={label}>
	<div class="fs-progress-fill"></div>
</div>
