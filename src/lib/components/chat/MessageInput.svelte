<script lang="ts">
	import { Spinner } from '$lib/components/ui';
	import { Send, Plus, X, Smile, Timer } from 'lucide-svelte';
	import { replyingToMessage, editingMessageId, typingUsers, setReplyingTo, setEditingMessage, addToast } from '$lib/stores/ui';
	import { addMessage, updateMessage, messages, activeChannel, activeCommunityMembers, activeCommunityRoles, setRoles, activeCommunityId } from '$lib/stores/community';
	import {
		addDmMessage,
		updateDmMessage,
		dmMessagesCache,
		updateDmConversationFromMessage,
		activeDmConversation
	} from '$lib/stores/dm';
	import { currentUserId } from '$lib/stores/instance';
	import { api, websocket } from '$lib/api';
	import type { Attachment } from '$lib/types';
	import EmojiPicker from './EmojiPicker.svelte';
	import MessageAttachmentPreviews from './MessageAttachmentPreviews.svelte';
	import MessageInputPopups from './MessageInputPopups.svelte';
	import { customEmojis } from '$lib/stores/emoji';
	import { getErrorMessage, normalizeApiError } from '$lib/utils/apiError';
	import {
		buildEmojiResults,
		buildMentionResults,
		expandCustomEmojis,
		findEmojiTrigger,
		findMentionTrigger,
		formatEditableContent,
		resolveMentions
	} from '$lib/utils/messageInput';
	import { SvelteMap } from 'svelte/reactivity';

	interface Props {
		channelId?: string;
		dmConversationId?: string;
	}

	let { channelId, dmConversationId }: Props = $props();

	let content = $state('');
	let attachments = $state<File[]>([]);
	let isSending = $state(false);
	let showEmojiPicker = $state(false);
	let slowmodeRemaining = $state(0);
	let slowmodeTimer: ReturnType<typeof setInterval> | null = null;
	let textareaRef: HTMLTextAreaElement | null = $state(null);
	let fileInputRef: HTMLInputElement | null = $state(null);
	const MESSAGE_INPUT_MAX_HEIGHT = 192;
	const MAX_ATTACHMENTS = 10;
	const MAX_FILE_SIZE = 50 * 1024 * 1024;

	function resizeTextarea() {
		const textarea = textareaRef;
		if (!textarea) return;

		textarea.style.height = 'auto';
		const nextHeight = Math.min(textarea.scrollHeight, MESSAGE_INPUT_MAX_HEIGHT);
		textarea.style.height = `${nextHeight}px`;
		textarea.style.overflowY = textarea.scrollHeight > MESSAGE_INPUT_MAX_HEIGHT ? 'auto' : 'hidden';
	}

	function resetTextareaSize() {
		const textarea = textareaRef;
		if (!textarea) return;

		textarea.style.height = '';
		textarea.style.overflowY = 'hidden';
		requestAnimationFrame(() => resizeTextarea());
	}

	function startSlowmodeCountdown(seconds: number) {
		if (seconds <= 0) return;
		if (slowmodeTimer) clearInterval(slowmodeTimer);
		slowmodeRemaining = seconds;
		slowmodeTimer = setInterval(() => {
			slowmodeRemaining -= 1;
			if (slowmodeRemaining <= 0) {
				slowmodeRemaining = 0;
				if (slowmodeTimer) {
					clearInterval(slowmodeTimer);
					slowmodeTimer = null;
				}
			}
		}, 1000);
	}

	function formatSlowmodeShort(seconds: number): string {
		if (seconds < 60) return `${seconds}s`;
		if (seconds < 3600) return `${Math.round(seconds / 60)}m`;
		return `${Math.round(seconds / 3600)}h`;
	}

	$effect(() => {
		// Reset the countdown when switching channels.
		void channelId;
		void dmConversationId;
		slowmodeRemaining = 0;
		return () => {
			if (slowmodeTimer) {
				clearInterval(slowmodeTimer);
				slowmodeTimer = null;
			}
		};
	});

	// Map from lowercase name → emoji for fast :shortcode: lookup on send
	let customEmojiByName = $derived.by(() => {
		const map = new SvelteMap<string, (typeof $customEmojis)[number]>();
		for (const e of $customEmojis) map.set(e.name.toLowerCase(), e);
		return map;
	});

	// ---- Mention autocomplete ----
	let mentionQuery = $state<string | null>(null);
	let mentionStartIndex = $state(-1);
	let mentionSelectedIndex = $state(0);

	let isDm = $derived(!!dmConversationId);

	let channelSlowmode = $derived(isDm ? 0 : ($activeChannel?.slowmodeSeconds ?? 0));

	let mentionResults = $derived(
		mentionQuery === null
			? []
			: buildMentionResults(mentionQuery, {
					isDm,
					participants: $activeDmConversation?.participants ?? [],
					currentUserId: $currentUserId,
					roles: $activeCommunityRoles,
					members: $activeCommunityMembers
				})
	);

	function detectMention() {
		const el = textareaRef;
		if (!el) return;
		const trigger = findMentionTrigger(content.slice(0, el.selectionStart));
		if (trigger) {
			mentionQuery = trigger.query;
			mentionStartIndex = trigger.startIndex;
			mentionSelectedIndex = 0;
		} else {
			closeMention();
		}
	}

	function closeMention() {
		mentionQuery = null;
		mentionStartIndex = -1;
		mentionSelectedIndex = 0;
	}

	function insertMention(label: string) {
		if (mentionStartIndex < 0 || !textareaRef) return;
		const el = textareaRef;
		const cursor = el.selectionStart;
		const before = content.slice(0, mentionStartIndex);
		const after = content.slice(cursor);
		content = before + label + ' ' + after;
		resizeTextarea();
		closeMention();
		const newCursor = before.length + label.length + 1;
		requestAnimationFrame(() => {
			el.focus();
			el.setSelectionRange(newCursor, newCursor);
		});
	}

	// ---- Emoji shortcode autocomplete ----
	let emojiQuery = $state<string | null>(null);
	let emojiStartIndex = $state(-1);
	let emojiSelectedIndex = $state(0);

	let emojiResults = $derived(
		emojiQuery === null || emojiQuery.length < 2 ? [] : buildEmojiResults(emojiQuery, $customEmojis)
	);

	function detectEmoji() {
		const el = textareaRef;
		if (!el) return;
		const trigger = findEmojiTrigger(content.slice(0, el.selectionStart));
		if (trigger) {
			emojiQuery = trigger.query;
			emojiStartIndex = trigger.startIndex;
			emojiSelectedIndex = 0;
		} else {
			closeEmoji();
		}
	}

	function closeEmoji() {
		emojiQuery = null;
		emojiStartIndex = -1;
		emojiSelectedIndex = 0;
	}

	function insertEmoji(insert: string) {
		if (emojiStartIndex < 0 || !textareaRef) return;
		const el = textareaRef;
		const cursor = el.selectionStart;
		const before = content.slice(0, emojiStartIndex);
		const after = content.slice(cursor);
		content = before + insert + ' ' + after;
		resizeTextarea();
		closeEmoji();
		const newCursor = before.length + insert.length + 1;
		requestAnimationFrame(() => {
			el.focus();
			el.setSelectionRange(newCursor, newCursor);
		});
	}

	function handleAutoComplete() {
		resizeTextarea();
		detectMention();
		detectEmoji();
	}

	let typingInChannel = $derived.by(() => {
		const activeId = dmConversationId || channelId;
		if (!activeId) return [];
		const users = $typingUsers[activeId] || [];
		return users.filter((entry) => entry.userId != $currentUserId);
	});

	let editingMessage = $derived.by(() => {
		if (!$editingMessageId) return null;
		const channelMsgs = dmConversationId
			? $dmMessagesCache[dmConversationId] || []
			: $messages[channelId as string] || [];
		return channelMsgs.find(m => m.id === $editingMessageId) || null;
	});

	// Fetch roles for the active community so role mentions can be autocompleted
	let fetchedRolesFor = $state<string | null>(null);
	$effect(() => {
		const comId = $activeCommunityId;
		if (!comId || isDm || comId === fetchedRolesFor) return;
		const cached = $activeCommunityRoles;
		if (cached.length > 0) {
			fetchedRolesFor = comId;
			return;
		}
		fetchedRolesFor = comId;
		api.getRoles(comId).then((roles) => setRoles(comId, roles));
	});

	// Load content when editing, convert stored tokens back to human-readable form
	$effect(() => {
		if (editingMessage) {
			content = formatEditableContent(editingMessage.content || '', {
				roles: $activeCommunityRoles,
				members: $activeCommunityMembers,
				participants: $activeDmConversation?.participants ?? []
			});
			resizeTextarea();
			textareaRef?.focus();
		}
	});

	async function handleSubmit() {
		const mentionResolved = resolveMentions(content, {
			isDm,
			participants: $activeDmConversation?.participants ?? [],
			currentUserId: $currentUserId,
			roles: $activeCommunityRoles,
			members: $activeCommunityMembers
		});
		const trimmedContent = expandCustomEmojis(mentionResolved, customEmojiByName).trim();
		if (!trimmedContent && attachments.length === 0) return;
		if (isSending || slowmodeRemaining > 0) return;

		isSending = true;

		try {
			// Upload attachments first
			let uploadedAttachments: Attachment[] = [];
			if (attachments.length > 0) {
				for (const file of attachments) {
					try {
						const att = dmConversationId
							? await api.uploadDmAttachment(file, dmConversationId)
							: await api.uploadAttachment(file, channelId as string);
						uploadedAttachments.push(att);
					} catch (err) {
						console.error('Failed to upload attachment:', err);
						addToast({
							type: 'error',
							message: getErrorMessage(err, `Failed to upload ${file.name}`)
						});
					}
				}
			}

			if (!trimmedContent && uploadedAttachments.length === 0) {
				addToast({
					type: 'error',
					message: 'Attachment upload failed'
				});
				return;
			}

			if ($editingMessageId && editingMessage) {
				// Edit existing message
				if (dmConversationId) {
					const msg = await api.editDmMessage(editingMessage.id, trimmedContent);
					updateDmMessage(dmConversationId, editingMessage.id, msg);
					updateDmConversationFromMessage(dmConversationId, msg);
				} else if (channelId) {
					const msg = await api.editMessage(editingMessage.id, trimmedContent);
					updateMessage(channelId, editingMessage.id, msg);
				}
				setEditingMessage(null);
			} else {
				// Send new message
				const messageData: {
					content: string;
					replyToId?: string;
					attachments?: string[];
				} = {
					content: trimmedContent
				};

				if ($replyingToMessage) {
					messageData.replyToId = $replyingToMessage.id;
				}

				if (uploadedAttachments.length > 0) {
					messageData.attachments = uploadedAttachments.map(a => a.id);
				}

				if (dmConversationId) {
					const msg = await api.sendDmMessage(dmConversationId, messageData);
					addDmMessage(dmConversationId, msg);
					updateDmConversationFromMessage(dmConversationId, msg);
					setReplyingTo(null);
				} else if (channelId) {
					const msg = await api.sendMessage(channelId, messageData);
					addMessage(channelId, msg);
					setReplyingTo(null);
				}
			}

			content = '';
			resetTextareaSize();
			attachments = [];
		} catch (err) {
			console.error('Failed to send message:', err);
			const normalized = normalizeApiError(err, 'Failed to send message');
			if (normalized.status === 429) {
				const retryAfter = Number(normalized.details?.retryAfter);
				startSlowmodeCountdown(Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : 1);
			}
			addToast({
				type: 'error',
				message: normalized.error
			});
		} finally {
			isSending = false;
		}
	}

	function handleKeydown(e: KeyboardEvent) {
		// Intercept keys when mention autocomplete is open
		if (mentionQuery !== null && mentionResults.length > 0) {
			if (e.key === 'ArrowDown') {
				e.preventDefault();
				mentionSelectedIndex = (mentionSelectedIndex + 1) % mentionResults.length;
				return;
			}
			if (e.key === 'ArrowUp') {
				e.preventDefault();
				mentionSelectedIndex = (mentionSelectedIndex - 1 + mentionResults.length) % mentionResults.length;
				return;
			}
			if (e.key === 'Enter' || e.key === 'Tab') {
				e.preventDefault();
				insertMention(mentionResults[mentionSelectedIndex].label);
				return;
			}
			if (e.key === 'Escape') {
				e.preventDefault();
				closeMention();
				return;
			}
		}

		// Intercept keys when emoji autocomplete is open
		if (emojiQuery !== null && emojiResults.length > 0) {
			if (e.key === 'ArrowDown') {
				e.preventDefault();
				emojiSelectedIndex = (emojiSelectedIndex + 1) % emojiResults.length;
				return;
			}
			if (e.key === 'ArrowUp') {
				e.preventDefault();
				emojiSelectedIndex = (emojiSelectedIndex - 1 + emojiResults.length) % emojiResults.length;
				return;
			}
			if (e.key === 'Enter' || e.key === 'Tab') {
				e.preventDefault();
				insertEmoji(emojiResults[emojiSelectedIndex].insert);
				return;
			}
			if (e.key === 'Escape') {
				e.preventDefault();
				closeEmoji();
				return;
			}
		}

		if (e.key === 'Enter' && !e.shiftKey) {
			if (slowmodeRemaining > 0) return;
			e.preventDefault();
			handleSubmit();
		}

		if (e.key === 'Escape') {
			if ($editingMessageId) {
				setEditingMessage(null);
				content = '';
				resetTextareaSize();
			} else if ($replyingToMessage) {
				setReplyingTo(null);
			}
		}

		// Send typing indicator
		const activeId = dmConversationId || channelId;
		if (activeId) {
			websocket.sendTyping(activeId);
		}
	}

	function handleEmojiSelect(emoji: string, options?: { keepOpen?: boolean }) {
		content += emoji;
		resizeTextarea();
		if (!options?.keepOpen) {
			showEmojiPicker = false;
		}
		textareaRef?.focus();
	}

	function handleFileSelect(e: Event) {
		const input = e.target as HTMLInputElement;
		if (input.files) {
			addAttachments(Array.from(input.files));
		}
		// Reset input
		if (fileInputRef) fileInputRef.value = '';
	}

	function addAttachments(files: File[]) {
		if (files.length === 0) return;

		const remaining = Math.max(0, MAX_ATTACHMENTS - attachments.length);
		if (remaining === 0) {
			addToast({
				type: 'error',
				message: `You can attach up to ${MAX_ATTACHMENTS} files`
			});
			return;
		}

		const oversized: string[] = [];
		const valid = [];

		for (const file of files) {
			if (file.size > MAX_FILE_SIZE) {
				oversized.push(file.name);
			} else {
				valid.push(file);
			}
		}

		if (oversized.length > 0) {
			addToast({
				type: 'error',
				message: `${oversized.join(', ')} ${oversized.length === 1 ? 'is' : 'are'} over the 50MB limit`
			});
		}

		const filesToAdd = valid.slice(0, remaining);
		attachments = [...attachments, ...filesToAdd];

		if (filesToAdd.length < valid.length) {
			addToast({
				type: 'error',
				message: `Only ${MAX_ATTACHMENTS} attachments are allowed per message`
			});
		}
	}

	function dragEventHasFiles(e: DragEvent): boolean {
		return Array.from(e.dataTransfer?.types ?? []).includes('Files');
	}

	function removeAttachment(index: number) {
		attachments = attachments.filter((_, i) => i !== index);
	}

	function openFilePicker() {
		fileInputRef?.click();
	}

	function cancelReply() {
		setReplyingTo(null);
	}

	function cancelEdit() {
		setEditingMessage(null);
		content = '';
		resetTextareaSize();
	}

	// Auto-focus message input when typing anywhere
	$effect(() => {
		resizeTextarea();

		function handleGlobalKeydown(e: KeyboardEvent) {
			// Don't focus if we're already in an input, textarea, or contenteditable
			const target = e.target as HTMLElement;
			if (
				target.tagName === 'INPUT' ||
				target.tagName === 'TEXTAREA' ||
				target.isContentEditable ||
				e.ctrlKey ||
				e.metaKey ||
				e.altKey
			) {
				return;
			}

			// Focus if it's a printable character
			if (e.key.length === 1) {
				textareaRef?.focus();
			}
		}

		function handleGlobalDragOver(e: DragEvent) {
			if (!dragEventHasFiles(e)) return;
			e.preventDefault();
			if (e.dataTransfer) {
				e.dataTransfer.dropEffect = 'copy';
			}
		}

		function handleGlobalDrop(e: DragEvent) {
			if (!dragEventHasFiles(e)) return;
			e.preventDefault();

			const droppedFiles = Array.from(e.dataTransfer?.files ?? []);
			addAttachments(droppedFiles);
		}

		function handleGlobalPaste(e: ClipboardEvent) {
			const clipboardData = e.clipboardData;
			if (!clipboardData) return;

			const target = e.target as HTMLElement;
			const isInInput = target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable;

			const items = Array.from(clipboardData.items);
			const fileItems = items.filter(item => item.kind === 'file');

			if (fileItems.length > 0) {
				e.preventDefault();

				if (!isInInput) {
					textareaRef?.focus();
				}

				const files: File[] = [];
				for (const item of fileItems) {
					const file = item.getAsFile();
					if (file) {
						files.push(file);
					}
				}

				if (files.length > 0) {
					addAttachments(files);
				}
			} else if (!isInInput) {
				e.preventDefault();
				textareaRef?.focus();
				const text = clipboardData.getData('text');
				if (text && textareaRef) {
					content = content + text;
					requestAnimationFrame(() => {
						textareaRef?.focus();
						const newPos = content.length;
						textareaRef?.setSelectionRange(newPos, newPos);
					});
				}
			}
		}

		window.addEventListener('keydown', handleGlobalKeydown, true);
		window.addEventListener('dragover', handleGlobalDragOver, true);
		window.addEventListener('drop', handleGlobalDrop, true);
		window.addEventListener('paste', handleGlobalPaste, true);
		return () => {
			window.removeEventListener('keydown', handleGlobalKeydown, true);
			window.removeEventListener('dragover', handleGlobalDragOver, true);
			window.removeEventListener('drop', handleGlobalDrop, true);
			window.removeEventListener('paste', handleGlobalPaste, true);
		};
	});
</script>

<div class="px-4 pb-4">
	<!-- Typing indicator -->
	<div class="flex items-center gap-2 px-2 pt-1 text-xs mb-2 text-text-muted h-5">
		{#if typingInChannel.length > 0}
			<div class="flex gap-1">
				<span class="w-1.5 h-1.5 rounded-full bg-text-muted animate-bounce" style="animation-delay: 0ms"></span>
				<span class="w-1.5 h-1.5 rounded-full bg-text-muted animate-bounce" style="animation-delay: 150ms"></span>
				<span class="w-1.5 h-1.5 rounded-full bg-text-muted animate-bounce" style="animation-delay: 300ms"></span>
			</div>
			<span>
				{#if typingInChannel.length === 1}
					{typingInChannel[0].username} is typing...
				{:else if typingInChannel.length === 2}
					{typingInChannel[0].username} and {typingInChannel[1].username} are typing...
				{:else}
					Several people are typing...
				{/if}
			</span>
		{/if}
	</div>

	<!-- Reply/Edit indicator -->
	{#if $replyingToMessage}
		<div class="flex items-center gap-2 px-4 py-2 bg-surface rounded-t-lg border border-b-0 border-border">
			<span class="text-xs text-text-muted">Replying to</span>
			<span class="text-xs font-medium text-primary">
				{$replyingToMessage.author?.displayName || $replyingToMessage.author?.username}
			</span>
			<span class="text-xs text-text-muted truncate flex-1">{$replyingToMessage.content}</span>
			<button
				onclick={cancelReply}
				class="p-1 text-text-muted hover:text-text-primary transition-colors"
				aria-label="Cancel reply"
			>
				<X size={14} />
			</button>
		</div>
	{/if}

	{#if $editingMessageId}
		<div class="flex items-center gap-2 px-4 py-2 bg-warning/10 rounded-t-lg border border-b-0 border-warning/30">
			<span class="text-xs text-warning">Editing message</span>
			<button
				onclick={cancelEdit}
				class="p-1 text-text-muted hover:text-text-primary transition-colors ml-auto"
				aria-label="Cancel edit"
			>
				<X size={14} />
			</button>
		</div>
	{/if}

	<MessageAttachmentPreviews
		{attachments}
		roundedTop={!$replyingToMessage && !$editingMessageId}
		onRemove={removeAttachment}
	/>

	<!-- Input area -->
	<div class="relative flex items-center gap-2 bg-surface {$replyingToMessage || $editingMessageId || attachments.length > 0 ? 'rounded-b-lg border-t-0' : 'rounded-lg'} border border-border">
		<MessageInputPopups
			{mentionQuery}
			{mentionResults}
			{mentionSelectedIndex}
			{emojiQuery}
			{emojiResults}
			{emojiSelectedIndex}
			{isDm}
			onInsertMention={insertMention}
			onInsertEmoji={insertEmoji}
		/>

		<input
			bind:this={fileInputRef}
			type="file"
			multiple
			accept="*/*"
			onchange={handleFileSelect}
			class="hidden"
		/>

		<button
			onclick={openFilePicker}
			class="p-3 text-text-muted hover:text-text-primary transition-colors shrink-0 flex items-center justify-center h-12"
			aria-label="Add attachment"
			disabled={isSending}
		>
			<Plus size={20} />
		</button>

		<textarea
			bind:this={textareaRef}
			bind:value={content}
			onkeydown={handleKeydown}
			oninput={handleAutoComplete}
			placeholder={$editingMessageId ? 'Edit message...' : 'Message...'}
			rows={1}
			class="flex-1 py-3 bg-transparent text-text-primary placeholder-text-muted resize-none focus:outline-none focus-visible:outline-none max-h-48 min-h-12 message-send-field"
			disabled={isSending}
		></textarea>

		<div class="flex items-center gap-1 pr-1 shrink-0 h-12">
			{#if slowmodeRemaining > 0}
				<span
					class="flex items-center gap-1 px-2 text-xs text-text-muted tabular-nums"
					title="Slowmode is active"
				>
					<Timer size={14} />
					{slowmodeRemaining}s
				</span>
			{:else if channelSlowmode > 0}
				<span
					class="flex items-center gap-1 px-2 text-xs text-text-muted"
					title={`Slowmode is active: one message every ${formatSlowmodeShort(channelSlowmode)}`}
				>
					<Timer size={14} />
					{formatSlowmodeShort(channelSlowmode)}
				</span>
			{/if}
			<div class="relative flex items-center h-full">
				{#if showEmojiPicker}
					<div class="absolute bottom-full right-0 mb-4 z-50">
						<EmojiPicker onSelect={handleEmojiSelect} onClose={() => (showEmojiPicker = false)} />
					</div>
				{/if}
				<button
					onclick={() => (showEmojiPicker = !showEmojiPicker)}
					data-emoji-picker-trigger="true"
					class="p-3 text-text-muted hover:text-text-primary transition-colors flex items-center justify-center {showEmojiPicker ? 'text-primary' : ''}"
					aria-label="Add emoji"
				>
					<Smile size={20} />
				</button>
			</div>
			<button
				onclick={handleSubmit}
				disabled={isSending || slowmodeRemaining > 0 || (!content.trim() && attachments.length === 0)}
				class="p-3 text-primary hover:text-secondary disabled:text-text-muted disabled:cursor-not-allowed transition-colors flex items-center justify-center h-full"
				aria-label={$editingMessageId ? 'Save edit' : 'Send message'}
			>
				{#if isSending}
					<Spinner size="sm" />
				{:else}
					<Send size={20} />
				{/if}
			</button>
		</div>
	</div>
</div>

<style>
	.message-send-field {
		outline: none
	}
</style>
