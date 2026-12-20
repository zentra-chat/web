<script lang="ts">
	import { Smile } from 'lucide-svelte';
	import EmojiPicker from './EmojiPicker.svelte';
	import { customEmojiById } from '$lib/stores/emoji';
	import type { Reaction } from '$lib/types';

	interface Props {
		reactions: Reaction[];
		showPicker: boolean;
		onToggle: (emoji: string, reacted: boolean) => void;
		onSelect: (emoji: string, options?: { keepOpen?: boolean }) => void;
		onTogglePicker: () => void;
		onClosePicker: () => void;
	}

	let { reactions, showPicker, onToggle, onSelect, onTogglePicker, onClosePicker }: Props =
		$props();
</script>

<div class="mt-2 flex flex-wrap gap-1">
	{#each reactions as reaction (reaction.emoji)}
		{@const customMatch = reaction.emoji.match(/^<:([^:]+):([0-9a-f-]+)>$/)}
		{@const customEmoji = customMatch ? $customEmojiById.get(customMatch[2]) : null}
		<button
			onclick={() => onToggle(reaction.emoji, reaction.reacted)}
			class="flex items-center gap-1.5 px-2 py-0.5 rounded-full border text-xs font-medium transition-colors {reaction.reacted
				? 'bg-primary/10 border-primary text-primary'
				: 'bg-surface border-border text-text-muted hover:border-text-muted'}"
		>
			{#if customEmoji}
				<img
					src={customEmoji.imageUrl}
					alt={`:${customEmoji.name}:`}
					class="w-4 h-4 object-contain"
				/>
			{:else}
				<span>{reaction.emoji}</span>
			{/if}
			<span>{reaction.count}</span>
		</button>
	{/each}
	<div class="relative">
		{#if showPicker}
			<div class="absolute bottom-full left-0 mb-4 z-50">
				<EmojiPicker align="left" customEmojiFormat="reaction" {onSelect} onClose={onClosePicker} />
			</div>
		{/if}
		<button
			onclick={onTogglePicker}
			data-emoji-picker-trigger="true"
			class="flex items-center justify-center w-7 h-6 rounded-full border border-border bg-surface text-text-muted hover:border-text-muted transition-colors"
		>
			<Smile size={14} />
		</button>
	</div>
</div>
