<script lang="ts">
	import { getChannelIcon } from '$lib/channelTypes';
	import type { Channel } from '$lib/types';
	import VoiceChannelUsers from '$lib/components/chat/VoiceChannelUsers.svelte';

	interface Props {
		channel: Channel;
		isSelected: boolean;
		isActiveVoice: boolean;
		isDragOver: boolean;
		dropPosition: 'above' | 'below' | null;
		canManageChannels: boolean;
		isReordering: boolean;
		unreadCount: number;
		mentionCount: number;
		onSelect: (channel: Channel) => void;
		onContextMenu: (event: MouseEvent, channel: Channel) => void;
		onDragStart: (event: DragEvent, channelId: string) => void;
		onDragOver: (event: DragEvent, channelId: string) => void;
		onDragLeave: () => void;
		onDrop: (event: DragEvent, channelId: string) => void;
		onDragEnd: () => void;
	}

	let {
		channel,
		isSelected,
		isActiveVoice,
		isDragOver,
		dropPosition,
		canManageChannels,
		isReordering,
		unreadCount,
		mentionCount,
		onSelect,
		onContextMenu,
		onDragStart,
		onDragOver,
		onDragLeave,
		onDrop,
		onDragEnd
	}: Props = $props();

	let Icon = $derived(getChannelIcon(channel.type));
	let isVoice = $derived(channel.type === 'voice');
</script>

<div
	class="relative {isDragOver && dropPosition === 'above' ? 'before:absolute before:left-0 before:right-0 before:-top-px before:h-0.5 before:bg-primary before:content-[\'\']' : ''} {isDragOver && dropPosition === 'below' ? 'after:absolute after:left-0 after:right-0 after:-bottom-px after:h-0.5 after:bg-primary after:content-[\'\']' : ''}"
>
	<button
		onclick={() => onSelect(channel)}
		oncontextmenu={(event) => onContextMenu(event, channel)}
		draggable={canManageChannels && !isReordering}
		ondragstart={(event) => onDragStart(event, channel.id)}
		ondragover={(event) => onDragOver(event, channel.id)}
		ondragleave={onDragLeave}
		ondrop={(event) => onDrop(event, channel.id)}
		ondragend={onDragEnd}
		class="w-full px-2 py-1.5 rounded flex items-center gap-2 group {isActiveVoice
			? 'bg-success/10 text-success'
			: isSelected
				? 'bg-surface-active text-text-primary'
				: 'text-text-secondary hover:text-text-primary hover:bg-surface'} transition-colors"
	>
		<Icon size={18} class="shrink-0 {isActiveVoice ? 'text-success' : 'opacity-70'}" />
		<span class="truncate flex-1 text-left text-sm {unreadCount > 0 ? 'font-semibold text-text-primary' : ''}">
			{channel.name}
		</span>
		{#if mentionCount > 0 && !isVoice}
			<span class="text-xs bg-danger text-white px-1.5 py-0.5 rounded-full">
				{mentionCount > 99 ? '99+' : mentionCount}
			</span>
		{/if}
	</button>
</div>
{#if isVoice}
	<VoiceChannelUsers channelId={channel.id} />
{/if}
