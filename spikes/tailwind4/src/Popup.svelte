<script lang="ts">
	let runs = $state(0)
</script>

<main class="bg-canvas text-text font-sans p-4">
	<h1 class="font-display text-2xl text-accent">Popup</h1>
	<p class="text-text-secondary">Runs: {runs}</p>
	<button
		class="rounded-sm bg-accent text-surface-raised ring-2 ring-focus/60 shadow-md transition hover:bg-accent-hover hover:-translate-y-0.5"
		onclick={() => runs++}
	>
		Check
	</button>
	<div class="mt-3 rounded-panel border border-border bg-surface-raised bg-surface-selected/50"></div>
	<span class="font-brand text-danger">Fact Spreader</span>
	<div class="probe-nesting probe-has"><span>probe</span></div>
</main>