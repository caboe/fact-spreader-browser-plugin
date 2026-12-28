<script lang="ts">
	let {
		label,
		value = $bindable(''),
		id,
		placeholder = '',
		disabled = false,
		hint = '',
		testid,
		rows = 4,
		oninput,
		ariaLabel,
	}: {
		label?: string
		value?: string
		id?: string
		placeholder?: string
		disabled?: boolean
		hint?: string
		testid?: string
		rows?: number
		oninput?: (event: Event) => void
		ariaLabel?: string
	} = $props()

	let generatedId = $state('fs-textarea-' + Math.random().toString(36).slice(2, 9))
	const inputId = $derived(id ?? generatedId)
</script>

<div>
	{#if label}
		<label class="fs-label" for={inputId}>{label}</label>
	{/if}
	<textarea
		class="fs-textarea"
		id={inputId}
		{placeholder}
		{disabled}
		{rows}
		data-testid={testid}
		aria-label={ariaLabel}
		bind:value
		{oninput}
		aria-describedby={hint ? inputId + '-hint' : undefined}
	></textarea>
	{#if hint}<p class="fs-muted" id={inputId + '-hint'}>{hint}</p>{/if}
</div>
