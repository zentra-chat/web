<script lang="ts">
	import { Avatar } from '$lib/components/ui';
	import type { EmojiResult, MentionResult } from '$lib/utils/messageInput';

	interface Props {
		mentionQuery: string | null;
		mentionResults: MentionResult[];
		mentionSelectedIndex: number;
		emojiQuery: string | null;
		emojiResults: EmojiResult[];
		emojiSelectedIndex: number;
		isDm: boolean;
		onInsertMention: (label: string) => void;
		onInsertEmoji: (insert: string) => void;
	}

	let {
		mentionQuery,
		mentionResults,
		mentionSelectedIndex,
		emojiQuery,
		emojiResults,
		emojiSelectedIndex,
		isDm,
		onInsertMention,
		onInsertEmoji
	}: Props = $props();
</script>

{#if mentionQuery !== null && mentionResults.length > 0}
	<div
		class="absolute bottom-full left-0 right-0 mb-1 bg-surface border border-border rounded-lg shadow-xl z-50 overflow-hidden"
		role="listbox"
		aria-label="Mention suggestions"
	>
		{#each mentionResults as result, i (result.id)}
			{#if !isDm && (i === 0 || result.type !== mentionResults[i - 1].type)}
				<div class="px-3 py-1.5 text-xs font-semibold text-text-muted border-b border-border">
					{#if result.type === 'special'}
						Suggestions
					{:else if result.type === 'role'}
						Roles
					{:else if result.type === 'member'}
						Members
					{/if}
				</div>
			{/if}
			<button
				onclick={() => onInsertMention(result.label)}
				class="w-full flex items-center gap-2 px-3 py-2 text-left text-sm hover:bg-surface-hover transition-colors
				{i === mentionSelectedIndex ? 'bg-surface-hover text-text-primary' : 'text-text-secondary'}"
				role="option"
				aria-selected={i === mentionSelectedIndex}
			>
				{#if result.type === 'member' && result.user}
					<Avatar user={result.user} size="xs" />
				{:else if result.type === 'role'}
					<div class="w-6 h-6 rounded-full bg-primary/10 flex items-center justify-center text-xs text-primary font-medium shrink-0">
						@
					</div>
				{/if}
				<span class="font-medium">{result.label}</span>
			</button>
		{/each}
	</div>
{/if}

{#if emojiQuery !== null && emojiResults.length > 0}
	<div
		class="absolute bottom-full left-0 right-0 mb-1 bg-surface border border-border rounded-lg shadow-xl z-50 overflow-hidden"
		role="listbox"
		aria-label="Emoji suggestions"
	>
		<div class="px-3 py-1.5 text-xs text-text-muted border-b border-border">Emojis matching :{emojiQuery}</div>
		{#each emojiResults as result, i (result.id)}
			<button
				onclick={() => onInsertEmoji(result.insert)}
				class="w-full flex items-center gap-2 px-3 py-2 text-left text-sm hover:bg-surface-hover transition-colors
				{i === emojiSelectedIndex ? 'bg-surface-hover text-text-primary' : 'text-text-secondary'}"
				role="option"
				aria-selected={i === emojiSelectedIndex}
			>
				{#if result.type === 'custom' && result.imageUrl}
					<img src={result.imageUrl} alt={result.label} class="w-5 h-5 object-contain" />
				{:else}
					<span class="text-lg leading-none">{result.native}</span>
				{/if}
				<span class="font-medium">{result.label}</span>
			</button>
		{/each}
	</div>
{/if}
