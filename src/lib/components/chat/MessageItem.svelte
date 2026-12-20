<script lang="ts">
	import { format, isToday, isYesterday, isSameDay } from 'date-fns';
	import { Avatar, Spinner, Modal, Button } from '$lib/components/ui';
	import { Trash, Reply, Pin, Smile, Copy, SquarePen } from 'lucide-svelte';
	import type { Message, User } from '$lib/types';
	import { currentUserId } from '$lib/stores/instance';
	import {
		activeCommunityMembers,
		activeChannelId,
		getMemberNameColor,
		memberHasPermission,
		Permission,
		updateMessage
	} from '$lib/stores/community';
	import { activeDmConversation } from '$lib/stores/dm';
	import {
		setEditingMessage,
		setReplyingTo,
		openProfileCard,
		openContextMenu,
		addToast
	} from '$lib/stores/ui';
	import { api } from '$lib/api';
	import EmojiPicker from './EmojiPicker.svelte';
	import MessageAttachments from './MessageAttachments.svelte';
	import MessageReactions from './MessageReactions.svelte';
	import { renderMarkdown, type MentionResolver, type EmojiResolver } from '$lib/utils/markdown';
	import { customEmojiById } from '$lib/stores/emoji';
	import { SvelteMap } from 'svelte/reactivity';

	interface Props {
		message: Message;
		previousMessage?: Message;
		onDelete?: (messageId: string) => void;
		onDeleteRequest?: (messageId: string) => Promise<void>;
		onReactionToggle?: (messageId: string, emoji: string, reacted: boolean) => Promise<void>;
		onJumpToMessage?: (messageId: string) => Promise<void> | void;
		enableReactions?: boolean;
		enableReply?: boolean;
		isDm?: boolean;
	}

	let {
		message,
		previousMessage,
		onDelete,
		onDeleteRequest,
		onReactionToggle,
		onJumpToMessage,
		enableReactions = true,
		enableReply = true,
		isDm = false
	}: Props = $props();

	let isHovered = $state(false);
	let isDeleting = $state(false);
	let isPinning = $state(false);
	let showActionBarPicker = $state(false);
	let showReactionsPicker = $state(false);
	let showDeleteConfirm = $state(false);

	let isOwnMessage = $derived(message.authorId === $currentUserId);
	let hasContent = $derived(!!message.content && message.content.trim().length > 0);
	let myMember = $derived.by(() => $activeCommunityMembers.find((m) => m.userId === $currentUserId) || null);
	let canModerateMessages = $derived(!isDm && memberHasPermission(myMember, Permission.ManageMessages));
	let canPinMessages = $derived(!isDm && memberHasPermission(myMember, Permission.PinMessages));
	let canDeleteMessage = $derived(isOwnMessage || canModerateMessages);
	let authorMember = $derived.by(() => $activeCommunityMembers.find((m) => m.userId === message.authorId) || null);
	let authorColor = $derived(getMemberNameColor(authorMember));
	let replyColor = $derived.by(() => {
		if (!message.replyTo?.authorId) return null;
		const replyMember = $activeCommunityMembers.find((m) => m.userId === message.replyTo?.authorId) || null;
		return getMemberNameColor(replyMember);
	});
	let replyTargetId = $derived(message.replyTo?.id || message.replyToId || null);

	// Mention resolver for markdown rendering
	let mentionResolver = $derived.by((): MentionResolver => {
		if (isDm) {
			const participants = $activeDmConversation?.participants ?? [];
			return {
				getUserName: (id) => {
					const user = participants.find((participant) => participant.id === id);
					return user ? (user.displayName ?? user.username) : null;
				},
				getRoleName: () => null
			};
		}

		const members = $activeCommunityMembers;
		// Collect all unique roles from members
		const rolesById = new SvelteMap<string, string>();
		for (const m of members) {
			for (const r of m.roles ?? []) {
				rolesById.set(r.id, r.name);
			}
		}
		return {
			getUserName: (id) => {
				const m = members.find((x) => x.userId === id);
				return m ? (m.nickname ?? m.user?.displayName ?? m.user?.username ?? null) : null;
			},
			getRoleName: (id) => rolesById.get(id) ?? null
		};
	});

	// Custom emoji resolver for rendering <:name:id> tokens in messages
	let emojiResolver = $derived.by((): EmojiResolver => {
		const lookup = $customEmojiById;
		// Build a name-based lookup for :shortcode: resolution too
		const byName = new SvelteMap<string, typeof lookup extends Map<string, infer V> ? V : never>();
		for (const [, emoji] of lookup) {
			byName.set(emoji.name.toLowerCase(), emoji);
		}
		return {
			getCustomEmoji: (id) => {
				const emoji = lookup.get(id);
				if (!emoji) return null;
				return { name: emoji.name, imageUrl: emoji.imageUrl };
			},
			getCustomEmojiByName: (name) => {
				const emoji = byName.get(name.toLowerCase());
				if (!emoji) return null;
				return { name: emoji.name, imageUrl: emoji.imageUrl };
			}
		};
	});

	// Check if we should show the header (avatar + name)
	let showHeader = $derived.by(() => {
		if (!previousMessage) return true;
		if (previousMessage.authorId !== message.authorId) return true;

		// Show header if messages are more than 5 minutes apart
		const prevTime = new Date(previousMessage.createdAt).getTime();
		const currTime = new Date(message.createdAt).getTime();
		return currTime - prevTime > 5 * 60 * 1000;
	});

	// Check if we should show date divider
	let showDateDivider = $derived.by(() => {
		if (!previousMessage) return true;
		return !isSameDay(new Date(previousMessage.createdAt), new Date(message.createdAt));
	});

	function formatTimestamp(date: Date): string {
		if (isToday(date)) {
			return `Today at ${format(date, 'h:mm a')}`;
		}
		if (isYesterday(date)) {
			return `Yesterday at ${format(date, 'h:mm a')}`;
		}
		return format(date, 'MM/dd/yyyy h:mm a');
	}

	function formatDateDivider(date: Date): string {
		if (isToday(date)) return 'Today';
		if (isYesterday(date)) return 'Yesterday';
		return format(date, 'MMMM d, yyyy');
	}

	async function performDelete() {
		isDeleting = true;
		try {
			if (onDeleteRequest) {
				await onDeleteRequest(message.id);
			} else {
				await api.deleteMessage(message.id);
			}
			onDelete?.(message.id);
		} catch (err) {
			console.error('Failed to delete message:', err);
		} finally {
			isDeleting = false;
		}
	}

	function requestDelete(event?: MouseEvent) {
		if (isDeleting) return;
		if (event?.shiftKey) {
			showDeleteConfirm = false;
			void performDelete();
			return;
		}
		showDeleteConfirm = true;
	}

	function handleEdit() {
		setEditingMessage(message.id);
	}

	function handleReply() {
		if (!enableReply) return;
		setReplyingTo(message);
	}

	function handleCopy() {
		const text = message.content || '';
		navigator.clipboard.writeText(text).then(() => {
			addToast({ type: 'success', message: 'Message copied to clipboard' });
		}).catch(() => {
			addToast({ type: 'error', message: 'Failed to copy message' });
		});
	}

	async function handleReplyJump() {
		if (!replyTargetId || !onJumpToMessage) return;
		await onJumpToMessage(replyTargetId);
	}

	function getReplyPreview(messageRef: Message): string {
		const content = messageRef.content?.trim();
		if (content) return content;
		if (messageRef.attachments?.length) return '[Attachment message]';
		if (messageRef.linkPreviews?.length) return '[Link preview]';
		return '[Message unavailable]';
	}

	function handleMentionClick(event: Event) {
		const target = event.target as HTMLElement;
		const mention = target.closest('.mention-user');
		if (!mention) return;

		const userId = mention.getAttribute('data-mention-id');
		if (!userId) return;

		let user: User | null = null;

		if (isDm) {
			const participants = $activeDmConversation?.participants ?? [];
			user = participants.find((p) => p.id === userId) ?? null;
		} else {
			const member = $activeCommunityMembers.find((m) => m.userId === userId);
			user = member?.user ?? null;
		}

		if (user) {
			openProfileCard(user, event as MouseEvent);
		}
	}

	async function handlePinToggle() {
		if (isDm || !canPinMessages || isPinning) return;

		isPinning = true;
		const nextPinnedState = !message.isPinned;

		try {
			if (nextPinnedState) {
				await api.pinMessage(message.id);
			} else {
				await api.unpinMessage(message.id);
			}

			if ($activeChannelId) {
				updateMessage($activeChannelId, message.id, { isPinned: nextPinnedState });
			}
		} catch (err) {
			console.error('Failed to toggle pin state:', err);
			addToast({
				type: 'error',
				message: nextPinnedState ? 'Failed to pin message' : 'Failed to unpin message'
			});
		} finally {
			isPinning = false;
		}
	}

	async function handleReactionSelect(emoji: string, options?: { keepOpen?: boolean }) {
		if (!options?.keepOpen) {
			showActionBarPicker = false;
			showReactionsPicker = false;
		}
		const existingReaction = message.reactions?.find((r) => r.emoji === emoji);
		await handleToggleReaction(emoji, !!existingReaction?.reacted);
	}

	async function handleToggleReaction(emoji: string, reacted: boolean) {
		if (!enableReactions) return;
		try {
			if (onReactionToggle) {
				await onReactionToggle(message.id, emoji, reacted);
				return;
			}
			if (reacted) {
				await api.removeReaction(message.id, emoji);
			} else {
				await api.addReaction(message.id, emoji);
			}
		} catch (err) {
			console.error('Failed to toggle reaction:', err);
		}
	}

	function renderHTML(node: HTMLElement, html: string) {
		node.innerHTML = html;
		return {
			update(html: string) {
				node.innerHTML = html;
			}
		};
	}
</script>

{#if showDateDivider}
	<div class="flex items-center gap-4 py-2 px-4 select-none">
		<div class="flex-1 h-px bg-border"></div>
		<span class="text-xs font-medium text-text-muted">
			{formatDateDivider(new Date(message.createdAt))}
		</span>
		<div class="flex-1 h-px bg-border"></div>
	</div>
{/if}

<div
	id="message-container-{message.id}"
	class="group relative px-4 py-0.5 hover:bg-surface/50 transition-colors {showHeader ? 'mt-4' : ''}"
	onmouseenter={() => (isHovered = true)}
	onmouseleave={() => (isHovered = false)}
	role="article"
>
	<!-- Reply reference -->
	{#if message.replyTo}
		<button
			type="button"
			onclick={handleReplyJump}
			disabled={!replyTargetId || !onJumpToMessage}
			class="group/reply flex items-center gap-2 ml-12 mb-1 max-w-xl px-2 py-1 rounded-md border border-transparent text-xs text-text-muted transition-colors {!replyTargetId || !onJumpToMessage
				? 'opacity-70 cursor-default'
				: 'hover:bg-surface/70 hover:border-border cursor-pointer'}"
			aria-label="Jump to replied message"
			title={replyTargetId && onJumpToMessage ? 'Jump to replied message' : 'Original message is unavailable'}
		>
			<div class="h-4 w-0.5 rounded-full bg-border shrink-0"></div>
			<Reply size={12} class="rotate-180 shrink-0" />
			<Avatar user={message.replyTo.author} size="xs" />
			<span class="font-medium shrink-0" style={replyColor ? `color: ${replyColor}` : undefined}>
				{message.replyTo.author?.displayName || message.replyTo.author?.username}
			</span>
			<span class="truncate min-w-0 text-left">{getReplyPreview(message.replyTo)}</span>
		</button>
	{/if}

	<div class="flex items-start gap-4">
		<!-- Avatar or timestamp -->
		<div class="w-10 shrink-0 flex justify-end {showHeader ? 'items-start pt-0.5' : 'self-stretch items-center'}">
			{#if showHeader}
				<button 
					class="block transition-transform active:scale-95" 
					onclick={(e) => message.author && openProfileCard(message.author, e)}
					oncontextmenu={(e) => message.author && openContextMenu(message.author, e)}
				>
					<Avatar user={message.author} size="md" />
				</button>
			{:else if isHovered}
				<span class="text-[10px] leading-none whitespace-nowrap text-text-muted">
					{format(new Date(message.createdAt), 'h:mm a')}
				</span>
			{/if}
		</div>

		<!-- Content -->
		<div class="flex-1 min-w-0">
			{#if showHeader}
				<div class="flex items-baseline gap-2 mb-1">
					<button 
						class="font-medium text-text-primary hover:underline cursor-pointer bg-transparent border-none p-0 text-left"
						style={authorColor ? `color: ${authorColor}` : undefined}
						onclick={(e) => message.author && openProfileCard(message.author, e)}
						oncontextmenu={(e) => message.author && openContextMenu(message.author, e)}
					>
						{message.author?.displayName || message.author?.username || 'Unknown'}
					</button>
					<span class="text-xs text-text-muted">
						{formatTimestamp(new Date(message.createdAt))}
					</span>
					{#if message.isPinned}
						<Pin size={12} class="text-primary" />
					{/if}
				</div>
			{/if}

			<!-- Message content -->
			{#if hasContent}
				<div
					class="message-content text-text-secondary"
					role="button"
					tabindex="0"
					onclick={handleMentionClick}
					onkeydown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); handleMentionClick(e); } }}
					use:renderHTML={renderMarkdown(message.content || '', mentionResolver, emojiResolver)}
				></div>
				{#if message.isEdited}
					<div class="text-xs text-text-muted mt-1">(edited)</div>
				{/if}
			{/if}

			<MessageAttachments message={message} {hasContent} />

			<!-- Reactions -->
			{#if enableReactions && message.reactions && message.reactions.length > 0}
				<MessageReactions
					reactions={message.reactions}
					showPicker={showReactionsPicker}
					onToggle={(emoji, reacted) => {
						void handleToggleReaction(emoji, reacted);
					}}
					onSelect={handleReactionSelect}
					onTogglePicker={() => (showReactionsPicker = !showReactionsPicker)}
					onClosePicker={() => (showReactionsPicker = false)}
				/>
			{/if}
		</div>
	</div>

	<!-- Action buttons -->
	{#if (isHovered || showActionBarPicker) && !isDeleting}
		<div
			class="absolute -top-4 right-4 flex items-center bg-surface border border-border rounded shadow-lg z-10"
		>
			{#if showActionBarPicker}
				<div class="absolute bottom-full right-0 mb-2">
					<EmojiPicker
						customEmojiFormat="reaction"
						onSelect={handleReactionSelect}
						onClose={() => (showActionBarPicker = false)}
					/>
				</div>
			{/if}
			{#if enableReactions}
				<button
					onclick={() => (showActionBarPicker = !showActionBarPicker)}
					data-emoji-picker-trigger="true"
					class="p-2 text-text-muted hover:text-text-primary hover:bg-surface-hover transition-colors"
					aria-label="Add Reaction"
				>
					<Smile size={16} />
				</button>
			{/if}
			{#if enableReply}
				<button
					onclick={handleReply}
					class="p-2 text-text-muted hover:text-text-primary hover:bg-surface-hover transition-colors"
					aria-label="Reply"
				>
					<Reply size={16} />
				</button>
			{/if}
			<button
				onclick={handleCopy}
				class="p-2 text-text-muted hover:text-text-primary hover:bg-surface-hover transition-colors"
				aria-label="Copy Message"
			>
				<Copy size={16} />
			</button>
			{#if isOwnMessage}
				<button
					onclick={handleEdit}
					class="p-2 text-text-muted hover:text-text-primary hover:bg-surface-hover transition-colors"
					aria-label="Edit"
				>
					<SquarePen size={16} />
				</button>
			{/if}
			{#if canPinMessages}
				<button
					onclick={handlePinToggle}
					class="p-2 text-text-muted hover:text-text-primary hover:bg-surface-hover transition-colors {message.isPinned
						? 'text-primary'
						: ''}"
					aria-label={message.isPinned ? 'Unpin Message' : 'Pin Message'}
					title={message.isPinned ? 'Unpin Message' : 'Pin Message'}
					disabled={isPinning}
				>
					<Pin size={16} />
				</button>
			{/if}
			{#if canDeleteMessage}
				<button
					onclick={(e) => requestDelete(e)}
					class="p-2 text-text-muted hover:text-danger hover:bg-surface-hover transition-colors"
					aria-label="Delete"
					title="Hold Shift to delete without confirmation"
				>
					<Trash size={16} />
				</button>
			{/if}
		</div>
	{/if}

	{#if isDeleting}
		<div class="absolute inset-0 bg-background/50 flex items-center justify-center">
			<Spinner size="sm" />
		</div>
	{/if}
</div>

<Modal
	isOpen={showDeleteConfirm}
	onclose={() => (showDeleteConfirm = false)}
	title="Delete Message"
	size="sm"
>
	<div class="space-y-4">
		<p class="text-sm text-text-secondary">Delete this message? This can’t be undone.</p>
		<div class="flex justify-end gap-2">
			<Button variant="ghost" onclick={() => (showDeleteConfirm = false)} disabled={isDeleting}>
				Cancel
			</Button>
			<Button
				variant="danger"
				onclick={() => {
					showDeleteConfirm = false;
					void performDelete();
				}}
				disabled={isDeleting}
			>
				Delete
			</Button>
		</div>
	</div>
</Modal>
