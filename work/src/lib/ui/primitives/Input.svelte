<script lang="ts">
	let {
		label,
		value = $bindable(''),
		id,
		type = 'text',
		placeholder = '',
		disabled = false,
		hint = '',
		testid,
		oninput,
	}: {
		label?: string
		value?: string
		id?: string
		type?: 'text' | 'url' | 'password' | 'number'
		placeholder?: string
		disabled?: boolean
		hint?: string
		testid?: string
		oninput?: (event: Event) => void
	} = $props()

	let generatedId = $state('fs-input-' + Math.random().toString(36).slice(2, 9))
	const inputId = $derived(id ?? generatedId)
</script>

<div>
	{#if label}
		<label class="fs-label" for={inputId}>{label}</label>
	{/if}
	<input
		class="fs-input"
		id={inputId}
		{type}
		{placeholder}
		{disabled}
		data-testid={testid}
		bind:value
		{oninput}
		aria-describedby={hint ? inputId + '-hint' : undefined}
	/>
	{#if hint}<p class="fs-muted" id={inputId + '-hint'}>{hint}</p>{/if}
</div>
