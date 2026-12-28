<script lang="ts">
	let model = $state('gemini')
</script>

<main class="bg-surface text-text font-sans p-6 md:flex md:gap-6">
	<h1 class="font-display text-3xl text-accent">Options</h1>
	<label class="block">
		<span class="text-text-secondary">Model</span>
		<input class="rounded-sm border border-border bg-surface-raised" bind:value={model} />
	</label>
	<button class="rounded-panel bg-danger text-surface-raised hover:bg-danger-hover">Reset</button>
	<aside class="bg-danger-soft/70 border border-danger backdrop-blur">hint</aside>
	<p class="font-brand">Fact Spreader</p>
</main>