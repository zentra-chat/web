<script lang="ts">
	import { onMount } from 'svelte';
	import { tick } from 'svelte';
	import { get } from 'svelte/store';
	import { Spinner, Avatar } from '$lib/components/ui';
	import { Hash, Megaphone, Lock, Users, Search, Filter, ChevronDown, Paperclip, Calendar } from 'lucide-svelte';
	import { getChannelHeaderActions, getChannelIcon as getRegistryChannelIcon } from '$lib/channelTypes';
	import MessageItem from './MessageItem.svelte';
	import { getErrorMessage } from '$lib/utils/apiError';
	import {
		activeChannel,
		activeCommunityChannels,
		activeCommunityId,
		activeCommunityMembers,
		messages,
		setMessages,
		setActiveChannel,
		removeMessage
	} from '$lib/stores/community';
	import {
		showMemberSidebar,
		toggleMemberSidebar,
		addToast,
		pendingMessageId
	} from '$lib/stores/ui';
	import {
		activeDmConversation,
		dmMessagesCache,
		setDmMessages,
		removeDmMessage,
		clearDmUnread
	} from '$lib/stores/dm';
	import { currentUserId } from '$lib/stores/instance';
	import { api, websocket } from '$lib/api';
	import type { Message, Channel, User } from '$lib/types';

	interface Props {
		channelId?: string;
		dmConversationId?: string;
	}

	let { channelId, dmConversationId }: Props = $props();

	let containerRef: HTMLDivElement | null = $state(null);
	let isLoading = $state(false);
	let isLoadingMore = $state(false);
	let hasMore = $state(true);
	let error = $state<string | null>(null);
	let isFirstLoad = $state(true);
	let stickToBottomUntil = $state(0);
	let showPinnedDropdown = $state(false);
	let pinnedMessages = $state<Message[]>([]);
	let isLoadingPinned = $state(false);
	let pinnedError = $state<string | null>(null);
	let pinnedPanelRef: HTMLDivElement | null = $state(null);

	let showSearch = $state(false);
	let searchQuery = $state('');
	let searchResults = $state<Message[]>([]);
	let isSearching = $state(false);
	let searchError = $state<string | null>(null);
	let hasMoreSearch = $state(false);
	let hasSearched = $state(false);
	let searchInputRef = $state<HTMLInputElement | null>(null);
	let hidMemberSidebar = false;
	let openFilter = $state<'channels' | 'from' | 'date' | null>(null);
	let selectedChannelIds = $state<string[]>([]);
	let fromUser = $state<User | null>(null);
	let hasAttachment = $state(false);
	let beforeDate = $state('');
	let afterDate = $state('');
	let memberFilterQuery = $state('');
	let filtersRef = $state<HTMLDivElement | null>(null);

	let filteredMembers = $derived(
		$activeCommunityMembers
			.filter((member) => member.user)
			.filter((member) => {
				const query = memberFilterQuery.trim().toLowerCase();
				if (!query) return true;
				const user = member.user;
				return (
					(user?.username || '').toLowerCase().includes(query) ||
					(user?.displayName || '').toLowerCase().includes(query)
				);
			})
	);

	let isDm = $derived(!!dmConversationId);
	let channelMessages = $derived(
		dmConversationId
			? $dmMessagesCache[dmConversationId] || []
			: channelId
				? $messages[channelId] || []
				: []
	);

	onMount(() => {
		function handleOutsideClick(event: MouseEvent) {
			const target = event.target as Node;
			if (showPinnedDropdown && pinnedPanelRef && !pinnedPanelRef.contains(target)) {
				showPinnedDropdown = false;
			}
			if (openFilter && filtersRef && !filtersRef.contains(target)) {
				openFilter = null;
			}
		}

		function handleGlobalKeydown(event: KeyboardEvent) {
			if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'f') return;
			if (!channelId || dmConversationId) return;
			event.preventDefault();
			setSearchOpen(true);
		}

		document.addEventListener('mousedown', handleOutsideClick);
		document.addEventListener('keydown', handleGlobalKeydown);
		return () => {
			document.removeEventListener('mousedown', handleOutsideClick);
			document.removeEventListener('keydown', handleGlobalKeydown);
		};
	});

	$effect(() => {
		const streamId = dmConversationId || channelId;
		if (streamId) {
			isFirstLoad = true;
			hasMore = true;
			stickToBottomUntil = Date.now() + 1500;
			showSearch = false;
			restoreMemberSidebar();
			resetSearch();
			loadMessages();

			// Subscribe to channel events
			websocket.subscribe(streamId);

			return () => {
				websocket.unsubscribe(streamId);
			};
		}
	});

	// Auto-scroll to bottom when new messages arrive
	$effect(() => {
		if (channelMessages.length && containerRef) {
			if (isFirstLoad) {
				// First-load scroll is handled in loadMessages
				isFirstLoad = false;
				return;
			}

			// Check if user is near the bottom
			const isNearBottom =
				containerRef.scrollHeight - containerRef.scrollTop - containerRef.clientHeight < 150;

			if (isNearBottom) {
				void scrollToBottom('smooth');
			}
		}
	});

	$effect(() => {
		if (!containerRef) return;

		const observer = new ResizeObserver(() => {
			if (!containerRef) return;
			if (Date.now() <= stickToBottomUntil) {
				containerRef.scrollTop = containerRef.scrollHeight;
			}
		});

		observer.observe(containerRef);

		return () => observer.disconnect();
	});

	async function scrollToBottom(behavior: ScrollBehavior = 'auto') {
		await tick();
		if (!containerRef) return;
		containerRef.scrollTo({
			top: containerRef.scrollHeight,
			behavior
		});
	}

	async function forceScrollToBottom() {
		await scrollToBottom('auto');
		setTimeout(() => {
			if (!containerRef) return;
			containerRef.scrollTop = containerRef.scrollHeight;
		}, 120);
		setTimeout(() => {
			if (!containerRef) return;
			containerRef.scrollTop = containerRef.scrollHeight;
		}, 320);
	}

	async function loadMessages() {
		const streamId = dmConversationId || channelId;
		if (!streamId) return;

		const isStale = () => (dmConversationId || channelId) !== streamId;

		isLoading = true;
		error = null;

		try {
			const msgs = dmConversationId
				? await api.getDmMessages(dmConversationId)
				: await api.getMessages(channelId as string);
			if (isStale()) return;
			const reversedMsgs = msgs ? [...msgs].reverse() : [];
			if (dmConversationId) {
				setDmMessages(dmConversationId, reversedMsgs);
				clearDmUnread(dmConversationId);
				await api.markDmRead(dmConversationId);
				if (isStale()) return;
			} else if (channelId) {
				setMessages(channelId, reversedMsgs);
			}
			hasMore = reversedMsgs.length >= 50;

			// Check for a pending message jump from a notification
			const pendingId = get(pendingMessageId);
			if (pendingId) {
				pendingMessageId.set(null);
				// Wait for DOM to render, then jump to the message
				await tick();
				if (isStale()) return;
				jumpToMessage(pendingId);
				return;
			}

			await forceScrollToBottom();
		} catch (err) {
			if (isStale()) return;
			error = getErrorMessage(err, 'Failed to load messages');
			console.error('Failed to load messages:', err);
		} finally {
			if (!isStale()) isLoading = false;
		}
	}

	async function loadMoreMessages() {
		if (!hasMore || isLoadingMore || channelMessages.length === 0) return;
		const streamId = dmConversationId || channelId;
		if (!streamId) return;

		const isStale = () => (dmConversationId || channelId) !== streamId;

		isLoadingMore = true;
		const oldestMessage = channelMessages[0];
		const prevScrollHeight = containerRef?.scrollHeight || 0;

		try {
			const msgs = dmConversationId
				? await api.getDmMessages(dmConversationId, {
					before: oldestMessage.id,
					limit: 50
				})
				: await api.getMessages(channelId as string, {
					before: oldestMessage.id,
					limit: 50
				});
			if (isStale()) return;

			if (msgs && msgs.length > 0) {
				const reversedMsgs = [...msgs].reverse();
				if (dmConversationId) {
					setDmMessages(dmConversationId, [...reversedMsgs, ...channelMessages]);
				} else if (channelId) {
					setMessages(channelId, [...reversedMsgs, ...channelMessages]);
				}
				hasMore = msgs.length >= 50;

				// Maintain scroll position
				await tick();
				if (isStale()) return;
				if (containerRef) {
					containerRef.scrollTop = containerRef.scrollHeight - prevScrollHeight;
				}
			} else {
				hasMore = false;
			}
		} catch (err) {
			if (isStale()) return;
			console.error('Failed to load more messages:', err);
			addToast({ type: 'error', message: getErrorMessage(err, 'Failed to load more messages') });
		} finally {
			if (!isStale()) isLoadingMore = false;
		}
	}

	function handleScroll() {
		if (!containerRef) return;

		// Load more when scrolled near top
		if (containerRef.scrollTop < 100 && hasMore && !isLoadingMore) {
			loadMoreMessages();
		}
	}

	function handleMessageDelete(messageId: string) {
		if (dmConversationId) {
			removeDmMessage(dmConversationId, messageId);
			return;
		}
		if (channelId) {
			removeMessage(channelId, messageId);
		}
	}

	async function handleDeleteRequest(messageId: string) {
		if (dmConversationId) {
			await api.deleteDmMessage(messageId);
			return;
		}
		await api.deleteMessage(messageId);
	}

	async function handleReactionToggle(messageId: string, emoji: string, reacted: boolean) {
		if (!dmConversationId) return;
		if (reacted) {
			await api.removeDmReaction(messageId, emoji);
			return;
		}
		await api.addDmReaction(messageId, emoji);
	}

	async function togglePinnedDropdown() {
		if (!channelId || isDm) return;

		if (showPinnedDropdown) {
			showPinnedDropdown = false;
			return;
		}

		showPinnedDropdown = true;
		isLoadingPinned = true;
		pinnedError = null;

		try {
			pinnedMessages = await api.getPinnedMessages(channelId) || [];
		} catch (err) {
			console.error('Failed to load pinned messages:', err);
			pinnedError = getErrorMessage(err, 'Failed to load pinned messages');
		} finally {
			isLoadingPinned = false;
		}
	}

	function previewMessage(message: Message): string {
		const content = message.content?.trim();
		if (content) return content;
		if (message.attachments?.length) return '[Attachment message]';
		return '[No text content]';
	}

	function toggleSearch() {
		setSearchOpen(!showSearch);
	}

	function setSearchOpen(open: boolean) {
		if (open) {
			if (isDm) return;
			showSearch = true;
			if (get(showMemberSidebar)) {
				toggleMemberSidebar();
				hidMemberSidebar = true;
			}
			void tick().then(() => searchInputRef?.focus());
			return;
		}

		showSearch = false;
		restoreMemberSidebar();
		resetSearch();
	}

	function restoreMemberSidebar() {
		if (!hidMemberSidebar) return;
		hidMemberSidebar = false;
		if (!get(showMemberSidebar)) {
			toggleMemberSidebar();
		}
	}

	function resetSearch() {
		searchQuery = '';
		searchResults = [];
		searchError = null;
		hasMoreSearch = false;
		hasSearched = false;
		openFilter = null;
		selectedChannelIds = [];
		fromUser = null;
		hasAttachment = false;
		beforeDate = '';
		afterDate = '';
		memberFilterQuery = '';
	}

	function buildSearchQuery(): string {
		let query = searchQuery.trim();
		if (fromUser) query += ` from:${fromUser.username}`;
		if (hasAttachment) query += ' has:attachment';
		if (beforeDate) query += ` before:${beforeDate}`;
		if (afterDate) query += ` after:${afterDate}`;
		return query.trim();
	}

	function filterChipClass(active: boolean): string {
		return `flex items-center gap-1 px-2 py-1 text-xs rounded-md border transition-colors ${
			active
				? 'border-primary/50 bg-primary/10 text-primary'
				: 'border-border bg-background text-text-secondary hover:text-text-primary'
		}`;
	}

	function dateFilterLabel(): string {
		if (beforeDate && afterDate) return `${afterDate} to ${beforeDate}`;
		if (afterDate) return `After ${afterDate}`;
		if (beforeDate) return `Before ${beforeDate}`;
		return 'Any time';
	}

	function toggleChannelFilter(channelId: string, checked: boolean) {
		selectedChannelIds = checked
			? [...selectedChannelIds, channelId]
			: selectedChannelIds.filter((id) => id !== channelId);
	}

	async function runSearch(append = false) {
		const query = buildSearchQuery();
		const communityId = $activeCommunityId;
		if (!query || !channelId || isDm || !communityId) return;

		isSearching = true;
		searchError = null;
		if (!append) {
			searchResults = [];
			hasMoreSearch = false;
		}

		try {
			const before = append ? searchResults[searchResults.length - 1]?.id : undefined;
			const results = await api.searchCommunityMessages(communityId, {
				query,
				channels: selectedChannelIds.length > 0 ? selectedChannelIds : undefined,
				limit: 25,
				before
			});
			searchResults = append ? [...searchResults, ...results] : results;
			hasMoreSearch = results.length >= 25;
			hasSearched = true;
		} catch (err) {
			searchError = getErrorMessage(err, 'Failed to search messages');
			console.error('Failed to search messages:', err);
		} finally {
			isSearching = false;
		}
	}

	function openSearchResult(result: Message) {
		setSearchOpen(false);
		if (result.channelId === channelId) {
			void jumpToMessage(result.id);
			return;
		}

		const targetChannel = get(activeCommunityChannels).find((c) => c.id === result.channelId);
		if (!targetChannel) {
			addToast({ type: 'warning', message: 'Channel for this result is not available.' });
			return;
		}
		pendingMessageId.set(result.id);
		setActiveChannel(targetChannel);
	}

	function handleSearchKeydown(event: KeyboardEvent) {
		if (event.key === 'Escape') {
			event.preventDefault();
			setSearchOpen(false);
		} else if (event.key === 'Enter') {
			event.preventDefault();
			void runSearch();
		}
	}

	function searchTerms(query: string): string[] {
		const tokens = query.match(/"[^"]+"|\S+/g) || [];
		return tokens
			.map((token) => token.replace(/^"|"$/g, '').trim())
			.filter((token) => token && !/^(from|has|before|after):/i.test(token));
	}

	function escapeRegExp(value: string): string {
		return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
	}

	function snippetParts(
		content: string | null | undefined,
		terms: string[]
	): { text: string; match: boolean }[] {
		const clean = (content || '').replace(/\s+/g, ' ').trim();
		if (!clean) return [{ text: '[Attachment message]', match: false }];

		const lower = clean.toLowerCase();
		let first = -1;
		for (const term of terms) {
			const index = lower.indexOf(term.toLowerCase());
			if (index !== -1 && (first === -1 || index < first)) first = index;
		}

		const start = first > 80 ? first - 40 : 0;
		let text = clean.slice(start, start + 200);
		if (start > 0) text = '...' + text;
		if (start + 200 < clean.length) text = text + '...';

		if (terms.length === 0) return [{ text, match: false }];

		const pattern = new RegExp(
			'(' + terms.map(escapeRegExp).sort((a, b) => b.length - a.length).join('|') + ')',
			'gi'
		);
		const termSet = new Set(terms.map((term) => term.toLowerCase()));
		return text
			.split(pattern)
			.filter((part) => part !== '')
			.map((part) => ({ text: part, match: termSet.has(part.toLowerCase()) }));
	}

	async function jumpToMessage(messageId: string) {
		await tick();
		let target = document.getElementById(`message-container-${messageId}`);

		let attempts = 0;
		while (!target && hasMore && attempts < 20) {
			await loadMoreMessages();
			await tick();
			target = document.getElementById(`message-container-${messageId}`);
			attempts += 1;
		}

		if (!target) {
			addToast({
				type: 'warning',
				message: 'Original message could not be found in loaded history.'
			});
			return;
		}

		showPinnedDropdown = false;
		target.scrollIntoView({ behavior: 'smooth', block: 'center' });
		
		target.classList.add('bg-surface/90', 'ring-1', 'ring-primary/30');
		setTimeout(() => {
			target.classList.remove('bg-surface/90', 'ring-1', 'ring-primary/30');
		}, 1600);
	}

	function getChannelIcon(type: Channel['type']) {
		switch (type) {
			case 'text':
			case 'forum':
			case 'gallery':
				return getRegistryChannelIcon(type);
			case 'announcement':
				return Megaphone;
			case 'private':
				return Lock;
			default:
				return Hash;
		}
	}

	let headerActions = $derived(
		$activeChannel && !isDm
			? getChannelHeaderActions($activeChannel.type)
			: []
	);

	async function runHeaderAction(actionId: string) {
		if (!channelId || isDm) return;
		const action = headerActions.find((entry) => entry.id === actionId);
		if (!action) return;

		await action.onClick({
			channelId,
			isPinnedOpen: showPinnedDropdown,
			isMemberSidebarOpen: $showMemberSidebar,
			togglePinnedDropdown,
			toggleMemberSidebar
		});
	}

	function getDmHeaderName(): string {
		if (!$activeDmConversation) return 'Direct Messages';
		const otherUser = $activeDmConversation.participants.find((p) => p.id !== $currentUserId);
		return otherUser?.displayName || otherUser?.username || 'Direct Messages';
	}
</script>

<div class="flex-1 flex flex-col min-h-0">
	<!-- Channel header -->
	{#if isDm}
		<div class="h-12 px-4 flex items-center gap-2 border-b border-border shrink-0">
			<h2 class="font-semibold text-text-primary">{getDmHeaderName()}</h2>
		</div>
	{:else if $activeChannel}
		{@const Icon = getChannelIcon($activeChannel.type)}
		<div class="h-12 px-4 flex items-center gap-2 border-b border-border shrink-0">
			<Icon size={20} class="text-text-muted" />
			<h2 class="font-semibold text-text-primary">{$activeChannel.name}</h2>
			{#if $activeChannel.topic}
				<span class="text-text-muted mx-2">|</span>
				<p class="text-sm text-text-muted truncate">{$activeChannel.topic}</p>
			{/if}

			<div class="ml-auto relative" bind:this={pinnedPanelRef}>
				<div class="flex items-center gap-2">
					<button
						onclick={toggleSearch}
						class="p-2 {showSearch
							? 'text-text-primary'
							: 'text-text-muted'} hover:text-text-primary transition-colors"
						title="Search messages (Ctrl+F)"
					>
						<Search size={20} />
					</button>
					{#each headerActions as action (action.id)}
						{@const ActionIcon = action.icon}
						{@const isMembersAction = action.id === 'members'}
						<button
							onclick={() => runHeaderAction(action.id)}
							class="p-2 {isMembersAction && $showMemberSidebar
								? 'text-text-primary'
								: 'text-text-muted'} hover:text-text-primary transition-colors"
							title={isMembersAction
								? $showMemberSidebar
									? 'Hide Member List'
									: 'Show Member List'
								: action.title}
						>
							<ActionIcon size={20} />
						</button>
					{/each}
				</div>

				{#if showPinnedDropdown}
					<div
						class="absolute right-0 top-full mt-2 w-96 max-h-104 flex flex-col bg-surface border border-border rounded-xl shadow-2xl z-50 overflow-hidden"
						role="dialog"
						aria-label="Pinned messages"
					>
						<div class="px-4 py-3 border-b border-border flex items-center justify-between">
							<h3 class="text-sm font-semibold text-text-primary">Pinned Messages</h3>
							<span class="text-xs text-text-muted">{pinnedMessages.length}</span>
						</div>

							<div class="flex-1 overflow-y-auto p-2 space-y-2">
								{#if isLoadingPinned}
									<div class="flex items-center justify-center py-8">
										<Spinner size="md" />
									</div>
								{:else if pinnedError}
									<div class="p-3 text-sm text-error">{pinnedError}</div>
								{:else if pinnedMessages.length === 0}
									<div class="p-3 text-sm text-text-muted">No pinned messages in this channel.</div>
								{:else}
									{#each pinnedMessages as pinned (pinned.id)}
										<button
											onclick={() => jumpToMessage(pinned.id)}
											class="w-full text-left p-3 border border-border rounded-lg bg-surface/40 hover:bg-surface-hover transition-colors"
										>
											<div class="flex items-start gap-2">
												<Avatar user={pinned.author} size="sm" />
												<div class="min-w-0 flex-1">
													<div class="flex items-center gap-2">
														<p class="text-sm font-medium text-text-primary truncate">
															{pinned.author?.displayName || pinned.author?.username || 'Unknown user'}
														</p>
														<p class="text-[11px] text-text-muted shrink-0">
															{new Date(pinned.createdAt).toLocaleString()}
														</p>
													</div>
													<p class="text-sm text-text-secondary mt-0.5 line-clamp-3 whitespace-pre-wrap wrap-break-word">
														{previewMessage(pinned)}
													</p>
												</div>
											</div>
										</button>
									{/each}
								{/if}
							</div>
					</div>
				{/if}
			</div>
		</div>
	{/if}

	<div class="flex-1 flex min-h-0">
		<!-- Messages container -->
		<div
			bind:this={containerRef}
			onscroll={handleScroll}
			class="flex-1 overflow-y-auto overflow-x-hidden"
		>
			{#if isLoading}
				<div class="flex items-center justify-center h-full">
					<Spinner size="lg" />
				</div>
			{:else if error}
				<div class="flex flex-col items-center justify-center h-full gap-4">
					<p class="text-error">{error}</p>
					<button
						onclick={loadMessages}
						class="px-4 py-2 bg-primary text-background rounded-lg hover:bg-primary-hover transition-colors"
					>
						Retry
					</button>
				</div>
			{:else if channelMessages.length === 0}
				<div class="flex flex-col items-center justify-center h-full text-center px-4">
					{#if isDm}
						{@const otherName = getDmHeaderName()}
						<div class="w-16 h-16 rounded-full bg-surface flex items-center justify-center mb-4">
							<Users size={32} class="text-text-muted" />
						</div>
						<h3 class="text-xl font-semibold text-text-primary mb-2">
							Start a conversation with {otherName}
						</h3>
						<p class="text-text-muted max-w-md">
							Send a message to get things going.
						</p>
					{:else if $activeChannel}
						{@const Icon = getChannelIcon($activeChannel.type)}
						<div class="w-16 h-16 rounded-full bg-surface flex items-center justify-center mb-4">
							<Icon size={32} class="text-text-muted" />
						</div>
						<h3 class="text-xl font-semibold text-text-primary mb-2">
							Welcome to #{$activeChannel.name}!
						</h3>
						<p class="text-text-muted max-w-md">
							{$activeChannel.topic || 'This is the start of this channel. Send a message to get the conversation going!'}
						</p>
					{/if}
				</div>
			{:else}
				<!-- Load more indicator -->
				{#if isLoadingMore}
					<div class="flex justify-center py-4">
						<Spinner size="sm" />
					</div>
				{:else if hasMore}
					<button
						onclick={loadMoreMessages}
						class="w-full py-2 text-sm text-text-muted hover:text-text-primary transition-colors"
					>
						Load more messages
					</button>
				{:else}
					<div class="flex flex-col items-center py-8 px-4 text-center">
						{#if isDm}
							{@const otherName = getDmHeaderName()}
							<div class="w-16 h-16 rounded-full bg-surface flex items-center justify-center mb-4">
								<Users size={32} class="text-text-muted" />
							</div>
							<h3 class="text-xl font-semibold text-text-primary mb-2">
								Start a conversation with {otherName}
							</h3>
							<p class="text-text-muted max-w-md mb-4">
								This is the beginning of your DM.
							</p>
						{:else if $activeChannel}
							{@const Icon = getChannelIcon($activeChannel.type)}
							<div class="w-16 h-16 rounded-full bg-surface flex items-center justify-center mb-4">
								<Icon size={32} class="text-text-muted" />
							</div>
							<h3 class="text-xl font-semibold text-text-primary mb-2">
								Welcome to #{$activeChannel.name}!
							</h3>
							<p class="text-text-muted max-w-md mb-4">
								This is the beginning of the #{$activeChannel.name} channel.
							</p>
						{/if}
					</div>
				{/if}

				<!-- Messages -->
				{#each channelMessages as message, index (message.id)}
					<div id={`message-${message.id}`}>
						<MessageItem
							{message}
							previousMessage={index > 0 ? channelMessages[index - 1] : undefined}
							onDelete={handleMessageDelete}
							onDeleteRequest={isDm ? handleDeleteRequest : undefined}
							onReactionToggle={isDm ? handleReactionToggle : undefined}
							onJumpToMessage={jumpToMessage}
							enableReactions={true}
							enableReply={true}
							isDm={isDm}
						/>
					</div>
				{/each}
			{/if}
		</div>

		<!-- Search panel -->
		{#if showSearch && !isDm}
			<aside
				class="w-96 shrink-0 border-l border-border bg-surface/30 flex flex-col min-h-0"
				aria-label="Search results"
			>
				<div class="p-3 border-b border-border shrink-0">
					<div class="relative">
						<Search size={16} class="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted" />
						<input
							bind:this={searchInputRef}
							bind:value={searchQuery}
							onkeydown={handleSearchKeydown}
							aria-label="Search messages"
							placeholder="Search messages"
							class="w-full pl-9 pr-20 py-2 bg-background border border-border rounded-lg text-sm text-text-primary placeholder-text-muted focus:outline-none focus:ring-2 focus:ring-primary"
						/>
						<button
							onclick={() => runSearch()}
							disabled={isSearching || !buildSearchQuery()}
							class="absolute right-2 top-1/2 -translate-y-1/2 px-2 py-1 text-xs rounded-md bg-primary text-background hover:bg-primary-hover transition-colors disabled:opacity-50"
						>
							Search
						</button>
					</div>
					<div class="mt-2 flex items-center gap-2 flex-wrap" bind:this={filtersRef}>
						<div class="relative">
							<button
								onclick={() => (openFilter = openFilter === 'channels' ? null : 'channels')}
								class={filterChipClass(selectedChannelIds.length > 0)}
							>
								<Filter size={12} />
								{selectedChannelIds.length === 0
									? 'All channels'
									: `${selectedChannelIds.length} channel${selectedChannelIds.length === 1 ? '' : 's'}`}
								<ChevronDown size={12} />
							</button>
							{#if openFilter === 'channels'}
								<div
									class="absolute left-0 top-full mt-1 w-64 max-h-64 overflow-y-auto bg-surface border border-border rounded-lg shadow-xl z-50 p-1"
								>
									<button
										onclick={() => (selectedChannelIds = [])}
										class="w-full text-left px-2 py-1.5 text-sm rounded hover:bg-surface-hover {selectedChannelIds.length ===
										0
											? 'text-primary'
											: 'text-text-primary'}"
									>
										All channels
									</button>
									{#each $activeCommunityChannels as channel (channel.id)}
										<label
											class="flex items-center gap-2 px-2 py-1.5 text-sm rounded hover:bg-surface-hover cursor-pointer text-text-primary"
										>
											<input
												type="checkbox"
												checked={selectedChannelIds.includes(channel.id)}
												onchange={(e) =>
													toggleChannelFilter(channel.id, e.currentTarget.checked)}
												class="accent-primary"
											/>
											<span class="truncate">{channel.name}</span>
										</label>
									{/each}
								</div>
							{/if}
						</div>

						<div class="relative">
							<button
								onclick={() => (openFilter = openFilter === 'from' ? null : 'from')}
								class={filterChipClass(!!fromUser)}
							>
								<Users size={12} />
								{fromUser ? fromUser.displayName || fromUser.username : 'Anyone'}
								<ChevronDown size={12} />
							</button>
							{#if openFilter === 'from'}
								<div
									class="absolute left-0 top-full mt-1 w-64 max-h-72 overflow-y-auto bg-surface border border-border rounded-lg shadow-xl z-50 p-1"
								>
									<input
										bind:value={memberFilterQuery}
										placeholder="Filter members"
										class="w-full mb-1 px-2 py-1.5 text-sm bg-background border border-border rounded text-text-primary placeholder-text-muted focus:outline-none focus:ring-1 focus:ring-primary"
									/>
									<button
										onclick={() => {
											fromUser = null;
											openFilter = null;
										}}
										class="w-full text-left px-2 py-1.5 text-sm rounded hover:bg-surface-hover {fromUser
											? 'text-text-primary'
											: 'text-primary'}"
									>
										Anyone
									</button>
									{#each filteredMembers as member (member.userId)}
										{@const memberUser = member.user}
										{#if memberUser}
											<button
												onclick={() => {
													fromUser = memberUser;
													openFilter = null;
												}}
												class="w-full flex items-center gap-2 px-2 py-1.5 text-sm rounded hover:bg-surface-hover {fromUser?.id ===
												memberUser.id
													? 'text-primary'
													: 'text-text-primary'}"
											>
												<Avatar user={memberUser} size="sm" />
												<span class="truncate"
													>{memberUser.displayName || memberUser.username}</span
												>
											</button>
										{/if}
									{/each}
								</div>
							{/if}
						</div>

						<button
							onclick={() => (hasAttachment = !hasAttachment)}
							class={filterChipClass(hasAttachment)}
							title="Only messages with attachments"
						>
							<Paperclip size={12} />
							Attachments
						</button>

						<div class="relative">
							<button
								onclick={() => (openFilter = openFilter === 'date' ? null : 'date')}
								class={filterChipClass(!!beforeDate || !!afterDate)}
							>
								<Calendar size={12} />
								{dateFilterLabel()}
								<ChevronDown size={12} />
							</button>
							{#if openFilter === 'date'}
								<div
									class="absolute left-0 top-full mt-1 w-60 bg-surface border border-border rounded-lg shadow-xl z-50 p-3 space-y-2"
								>
									<label class="block text-xs text-text-muted">
										After
										<input
											type="date"
											bind:value={afterDate}
											class="mt-1 w-full px-2 py-1 text-sm bg-background border border-border rounded text-text-primary"
										/>
									</label>
									<label class="block text-xs text-text-muted">
										Before
										<input
											type="date"
											bind:value={beforeDate}
											class="mt-1 w-full px-2 py-1 text-sm bg-background border border-border rounded text-text-primary"
										/>
									</label>
									{#if beforeDate || afterDate}
										<button
											onclick={() => {
												beforeDate = '';
												afterDate = '';
											}}
											class="text-xs text-text-muted hover:text-text-primary"
										>
											Clear dates
										</button>
									{/if}
								</div>
							{/if}
						</div>
					</div>
					<p class="mt-2 text-[11px] text-text-muted">
						Filters: from:user, has:attachment, before:date, after:date. Quote a phrase with
						"double quotes".
					</p>
				</div>

				<div class="flex-1 overflow-y-auto p-2 space-y-1">
					{#if isSearching && searchResults.length === 0}
						<div class="flex justify-center py-6">
							<Spinner size="md" />
						</div>
					{:else if searchError}
						<div class="flex items-center justify-between gap-3 px-2 py-3 text-sm text-error">
							<span>{searchError}</span>
							<button onclick={() => runSearch()} class="underline shrink-0">Retry</button>
						</div>
					{:else if searchResults.length === 0 && hasSearched}
						<p class="px-2 py-3 text-sm text-text-muted">No messages found.</p>
					{:else if searchResults.length === 0}
						<p class="px-2 py-3 text-sm text-text-muted">Type a query and press Enter.</p>
					{:else}
						{#each searchResults as result (result.id)}
							{@const resultChannel = $activeCommunityChannels.find(
								(channel) => channel.id === result.channelId
							)}
							<button
								onclick={() => openSearchResult(result)}
								class="w-full text-left px-2 py-2 rounded-lg hover:bg-surface-hover transition-colors"
							>
								<div class="flex items-center gap-2">
									<Avatar user={result.author} size="sm" />
									<span class="text-sm font-medium text-text-primary truncate">
										{result.author?.displayName || result.author?.username || 'Unknown user'}
									</span>
									{#if resultChannel}
										<span class="text-[11px] text-text-muted shrink-0"
											>#{resultChannel.name}</span
										>
									{/if}
									<span class="text-[11px] text-text-muted shrink-0">
										{new Date(result.createdAt).toLocaleString()}
									</span>
								</div>
								<p class="text-sm text-text-secondary mt-1 line-clamp-2 wrap-break-word">
									{#each snippetParts(result.content, searchTerms(searchQuery)) as part}
										{#if part.match}
											<mark class="bg-primary/30 text-text-primary rounded-sm px-0.5"
												>{part.text}</mark
											>
										{:else}{part.text}{/if}
									{/each}
								</p>
							</button>
						{/each}

						{#if hasMoreSearch}
							<button
								onclick={() => runSearch(true)}
								disabled={isSearching}
								class="w-full py-2 text-sm text-text-muted hover:text-text-primary transition-colors disabled:opacity-50"
							>
								{isSearching ? 'Searching...' : 'Load more results'}
							</button>
						{/if}
					{/if}
				</div>
			</aside>
		{/if}
	</div>
</div>
