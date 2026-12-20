<script lang="ts">
	import { onDestroy } from 'svelte';
	import {
		Hash,
		ChevronDown,
		ChevronRight,
		Plus,
		Pencil,
		Settings,
		Copy,
		Trash2,
		FolderPlus
	} from 'lucide-svelte';
	import { Tooltip, Button, Modal, Input } from '$lib/components/ui';
	import ChannelSettingsModal from '$lib/components/community/ChannelSettingsModal.svelte';
	import ChannelRow from './ChannelRow.svelte';
	import { ChannelDragController } from './channelDrag.svelte';
	import VoiceCallOverlay from '$lib/components/chat/VoiceCallOverlay.svelte';
import {
	activeCommunity,
	activeCommunityMembers,
	activeCommunityChannels,
	activeCommunityCategories,
	activeChannelId,
	selectChannel,
	setChannels,
	setCategories,
	setUnreadCounts,
	setMentionCounts,
	memberHasPermission,
	Permission,
	unreadCounts,
	mentionCounts
} from '$lib/stores/community';
	import {
		openModal,
		isMobileMenuOpen,
		addToast,
		userSettings,
		devTextChannelOverrides,
		toggleDevTextChannelOverride
	} from '$lib/stores/ui';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { SvelteSet } from 'svelte/reactivity';
	import { currentUserId } from '$lib/stores/instance';
	import { api, websocket } from '$lib/api';
	import { joinVoiceChannel, voiceChannelId, loadVoiceStates } from '$lib/stores/voice';
	import { getErrorMessage } from '$lib/utils/apiError';
	import type { Channel, ChannelCategory } from '$lib/types';

	let collapsedCategories = $state<Record<string, boolean>>({});
	let developerModeEnabled = $derived(Boolean($userSettings?.settings?.developerMode));
	let contextMenu = $state<
		| { x: number; y: number; type: 'channel'; channelId: string }
		| { x: number; y: number; type: 'category'; categoryId: string }
		| null
	>(null);
	let isLoading = $state(false);
	let renameModal = $state<
		| {
			type: 'channel' | 'category';
			id: string;
			currentName: string;
		}
		| null
	>(null);
	let renameInput = $state('');
	let renameError = $state('');
	let isRenaming = $state(false);
	let deleteModal = $state<
		| {
			type: 'channel' | 'category';
			id: string;
			name: string;
		}
		| null
	>(null);
	let isChannelSettingsOpen = $state(false);
	let channelSettingsChannelId = $state<string | null>(null);
	let isDeleting = $state(false);
	let subscribedChannelIds = new SvelteSet<string>();
	let channelSettingsChannel = $derived.by(() => {
		if (!channelSettingsChannelId) return null;
		return $activeCommunityChannels.find((channel) => channel.id === channelSettingsChannelId) || null;
	});
	let myMember = $derived.by(() => $activeCommunityMembers.find((m) => m.userId === $currentUserId) || null);
	let isOwner = $derived(Boolean($activeCommunity && $activeCommunity.ownerId === $currentUserId));
	let canManageChannels = $derived(isOwner || memberHasPermission(myMember, Permission.ManageChannels));
	const channelDrag = new ChannelDragController(
		() => canManageChannels,
		() => loadChannelsAndCategories()
	);
	let canOpenCommunitySettings = $derived(
		isOwner ||
		memberHasPermission(myMember, Permission.ManageCommunity) ||
			memberHasPermission(myMember, Permission.ManageRoles) ||
			memberHasPermission(myMember, Permission.CreateInvites) ||
			memberHasPermission(myMember, Permission.ManageChannels)
	);

	// Group channels by category
	let channelsByCategory = $derived.by(() => {
		const grouped: Record<string, Channel[]> = { 'uncategorized': [] };

		for (const category of $activeCommunityCategories) {
			grouped[category.id] = [];
		}

		for (const channel of $activeCommunityChannels) {
			const categoryId = channel.categoryId || 'uncategorized';
			if (!grouped[categoryId]) {
				grouped[categoryId] = [];
			}
			grouped[categoryId].push(channel);
		}

		// Sort channels by position
		for (const key of Object.keys(grouped)) {
			grouped[key].sort((a, b) => a.position - b.position);
		}

		return grouped;
	});

	$effect(() => {
		const communityId = $activeCommunity?.id;
		if (!communityId) return;

		loadChannelsAndCategories();
	});

	onDestroy(() => {
		for (const channelId of subscribedChannelIds) {
			websocket.unsubscribe(channelId);
		}
		subscribedChannelIds = new SvelteSet();
	});

	$effect(() => {
		const nextChannelIds = new SvelteSet(
			$activeCommunityChannels.map((channel) => channel.id)
		);

		for (const channelId of subscribedChannelIds) {
			if (!nextChannelIds.has(channelId)) {
				websocket.unsubscribe(channelId);
			}
		}

		for (const channelId of nextChannelIds) {
			if (!subscribedChannelIds.has(channelId)) {
				websocket.subscribe(channelId);
			}
		}

		subscribedChannelIds = nextChannelIds;
	});

	async function loadChannelsAndCategories() {
		const community = $activeCommunity;
		if (!community) return;
		const communityId = community.id;
		const isStale = () => $activeCommunity?.id !== communityId;

		isLoading = true;
		try {
			const [channels, categories, unreadData] = await Promise.all([
				api.getChannels(communityId),
				api.getCategories(communityId),
				api.getChannelUnreadCounts(communityId)
			]);
			if (isStale()) return;
			setChannels(communityId, channels);
			setCategories(communityId, categories);
			setUnreadCounts(unreadData.unread);
			setMentionCounts(unreadData.mentions);

			// Load voice states for voice channels in parallel
			const voiceChannels = channels.filter((c) => c.type === 'voice');
			await Promise.all(voiceChannels.map((vc) => loadVoiceStates(vc.id)));
			if (isStale()) return;

			// Select first channel if none selected
			if (!$activeChannelId && channels.length > 0) {
				selectChannel(channels[0].id);
			}
		} catch (err) {
			if (isStale()) return;
			console.error('Failed to load channels:', err);
		} finally {
			if (!isStale()) isLoading = false;
		}
	}

	function toggleCategory(categoryId: string) {
		collapsedCategories[categoryId] = !collapsedCategories[categoryId];
	}

	function handleChannelClick(channel: Channel) {
		if (channelDrag.isReorderingChannels) return;
		if (channel.type === 'voice') {
			// Select the channel to show the voice view, and join if not already in
			selectChannel(channel.id);
			joinVoiceChannel(channel.id);
			return;
		}
		selectChannel(channel.id);
	}

	function handleChannelContextMenu(event: MouseEvent, channel: Channel) {
		if (!canManageChannels && !developerModeEnabled) {
			return;
		}
		event.preventDefault();
		contextMenu = { x: event.clientX, y: event.clientY, type: 'channel', channelId: channel.id };
	}

	function handleCategoryContextMenu(event: MouseEvent, category: ChannelCategory) {
		if (!canManageChannels) {
			return;
		}
		event.preventDefault();
		contextMenu = {
			x: event.clientX,
			y: event.clientY,
			type: 'category',
			categoryId: category.id
		};
	}

	async function handleCopyChannelId(channelId: string) {
		try {
			await navigator.clipboard.writeText(channelId);
			addToast({ type: 'success', message: 'Channel ID copied' });
		} catch (err) {
			console.error('Failed to copy channel ID:', err);
			addToast({ type: 'error', message: 'Failed to copy channel ID' });
		}
		contextMenu = null;
	}

	function openRenameChannelModal(channelId: string) {
		const channel = $activeCommunityChannels.find((c) => c.id === channelId);
		if (!channel) {
			contextMenu = null;
			return;
		}

		renameModal = { type: 'channel', id: channel.id, currentName: channel.name };
		renameInput = channel.name;
		renameError = '';
		contextMenu = null;
	}

	async function handleCreateCategory() {
		if (!canManageChannels || !$activeCommunity) return;

		const nameInput = window.prompt('Create folder (category) name');
		if (nameInput === null) return;

		const name = nameInput.trim();
		if (!name) return;

		try {
			await api.createCategory($activeCommunity.id, name);
			await loadChannelsAndCategories();
			addToast({ type: 'success', message: 'Folder created' });
		} catch (err: unknown) {
			console.error('Failed to create folder:', err);
			addToast({ type: 'error', message: getErrorMessage(err, 'Failed to create folder') });
		}
	}

	function openRenameCategoryModal(categoryId: string) {
		const category = $activeCommunityCategories.find((c) => c.id === categoryId);
		if (!category) {
			contextMenu = null;
			return;
		}

		renameModal = { type: 'category', id: category.id, currentName: category.name };
		renameInput = category.name;
		renameError = '';
		contextMenu = null;
	}

	function closeRenameModal() {
		renameModal = null;
		renameInput = '';
		renameError = '';
		isRenaming = false;
	}

	async function handleSubmitRename() {
		if (!renameModal || isRenaming) return;

		const trimmedName = renameInput.trim();
		if (!trimmedName) {
			renameError = renameModal.type === 'channel' ? 'Channel name is required' : 'Folder name is required';
			return;
		}

		const isChannel = renameModal.type === 'channel';
		const nextName = isChannel ? trimmedName.toLowerCase().replace(/\s+/g, '-') : trimmedName;

		if (nextName === renameModal.currentName) {
			closeRenameModal();
			return;
		}

		if (isChannel && !/^[a-z0-9-]+$/.test(nextName)) {
			renameError = 'Channel names can only use letters, numbers, and hyphens';
			return;
		}

		isRenaming = true;
		renameError = '';

		try {
			if (isChannel) {
				await api.updateChannel(renameModal.id, { name: nextName });
				addToast({ type: 'success', message: `Renamed to #${nextName}` });
			} else {
				await api.updateCategory(renameModal.id, nextName);
				addToast({ type: 'success', message: 'Folder renamed' });
			}

			await loadChannelsAndCategories();
			closeRenameModal();
		} catch (err: unknown) {
			console.error('Failed to rename item:', err);
			renameError = getErrorMessage(err, isChannel ? 'Failed to rename channel' : 'Failed to rename folder');
			isRenaming = false;
		}
	}

	function handleContextRenameChannel() {
		if (!contextMenu || contextMenu.type !== 'channel') return;
		openRenameChannelModal(contextMenu.channelId);
	}

	function handleContextOpenChannelSettings() {
		if (!contextMenu || contextMenu.type !== 'channel') return;

		channelSettingsChannelId = contextMenu.channelId;
		isChannelSettingsOpen = true;
		contextMenu = null;
	}

	function closeChannelSettingsModal() {
		isChannelSettingsOpen = false;
		channelSettingsChannelId = null;
	}

	function handleContextCopyChannelId() {
		if (!contextMenu || contextMenu.type !== 'channel') return;
		void handleCopyChannelId(contextMenu.channelId);
	}

	function getChannelById(channelId: string): Channel | undefined {
		return $activeCommunityChannels.find((channel) => channel.id === channelId);
	}

	function canContextChannelViewAsText(channelId: string): boolean {
		const channel = getChannelById(channelId);
		if (!channel) return false;
		return channel.type !== 'text' && channel.type !== 'voice';
	}

	function isContextChannelViewingAsText(channelId: string): boolean {
		return Boolean($devTextChannelOverrides[channelId]);
	}

	function handleContextToggleViewAsText() {
		if (!contextMenu || contextMenu.type !== 'channel') return;
		if (!developerModeEnabled || !canContextChannelViewAsText(contextMenu.channelId)) return;

		const channel = getChannelById(contextMenu.channelId);
		if (!channel) {
			contextMenu = null;
			return;
		}

		const currentlyText = isContextChannelViewingAsText(contextMenu.channelId);
		toggleDevTextChannelOverride(contextMenu.channelId);
		addToast({
			type: 'info',
			message: currentlyText
				? `Showing normal view for #${channel.name}`
				: `Showing text view for #${channel.name}`
		});
		contextMenu = null;
	}

	function handleContextRenameCategory() {
		if (!contextMenu || contextMenu.type !== 'category') return;
		openRenameCategoryModal(contextMenu.categoryId);
	}

	async function handleDeleteChannel(channelId: string) {
		try {
			await api.deleteChannel(channelId);
			await loadChannelsAndCategories();
			addToast({ type: 'success', message: 'Channel deleted' });
		} catch (err: unknown) {
			console.error('Failed to delete channel:', err);
			addToast({ type: 'error', message: getErrorMessage(err, 'Failed to delete channel') });
		}
	}

	async function handleDeleteCategory(categoryId: string) {
		try {
			await api.deleteCategory(categoryId);
			await loadChannelsAndCategories();
			addToast({ type: 'success', message: 'Folder deleted' });
		} catch (err: unknown) {
			console.error('Failed to delete folder:', err);
			addToast({ type: 'error', message: getErrorMessage(err, 'Failed to delete folder') });
		}
	}

	function handleContextDeleteChannel() {
		const menu = contextMenu;
		if (!menu || menu.type !== 'channel') return;
		const channel = $activeCommunityChannels.find((c) => c.id === menu.channelId);
		deleteModal = {
			type: 'channel',
			id: menu.channelId,
			name: channel ? `#${channel.name}` : 'this channel'
		};
		contextMenu = null;
	}

	function handleContextDeleteCategory() {
		const menu = contextMenu;
		if (!menu || menu.type !== 'category') return;
		const category = $activeCommunityCategories.find((c) => c.id === menu.categoryId);
		deleteModal = {
			type: 'category',
			id: menu.categoryId,
			name: category ? category.name : 'this folder'
		};
		contextMenu = null;
	}

	async function confirmDelete() {
		if (!deleteModal || isDeleting) return;

		isDeleting = true;
		try {
			if (deleteModal.type === 'channel') {
				await handleDeleteChannel(deleteModal.id);
			} else {
				await handleDeleteCategory(deleteModal.id);
			}
			deleteModal = null;
		} finally {
			isDeleting = false;
		}
	}

	function closeDeleteModal() {
		if (isDeleting) return;
		deleteModal = null;
	}

	function handleOpenCommunitySettings() {
		if (!canOpenCommunitySettings) {
			addToast({ type: 'error', message: 'Insufficient permissions' });
			return;
		}
		goto(resolve('/app/community-settings'));
	}

	function handleCreateChannel(categoryId: string | null) {
		if (!canManageChannels) {
			addToast({ type: 'error', message: 'Insufficient permissions' });
			return;
		}
		openModal('createChannel', { categoryId });
	}

	$effect(() => {
		if (!contextMenu) return;
		const close = (event: MouseEvent) => {
			if (event.button !== 0) return;
			contextMenu = null;
		};
		window.addEventListener('click', close);
		return () => {
			window.removeEventListener('click', close);
		};
	});
</script>

<aside
	class="w-60 bg-surface-hover flex flex-col border-r border-border z-10
	{$isMobileMenuOpen ? 'fixed left-36 top-0 bottom-0 z-50' : 'hidden md:flex'}"
>
	<!-- Community header -->
	{#if $activeCommunity}
		<button
			class="h-12 px-4 flex items-center justify-between border-b border-border hover:bg-surface-active transition-colors"
			onclick={handleOpenCommunitySettings}
		>
			<h2 class="font-semibold text-text-primary truncate">{$activeCommunity.name}</h2>
			<ChevronDown size={16} class="text-text-muted shrink-0" />
		</button>
	{/if}

	<!-- Channels list -->
	<div class="flex-1 overflow-y-auto overflow-x-hidden py-2">
		{#if isLoading}
			<div class="px-2 space-y-2">
				<div class="h-6 bg-surface rounded animate-pulse"></div>
				<div class="h-8 bg-surface rounded animate-pulse"></div>
				<div class="h-8 bg-surface rounded animate-pulse"></div>
			</div>
		{:else if $activeCommunityChannels.length === 0 && $activeCommunityCategories.length === 0}
			<div class="px-4 py-8 text-center">
				<p class="text-sm text-text-muted mb-4">No channels yet.</p>
				{#if canManageChannels}
					<Button
						variant="primary"
						size="sm"
						class="w-full"
						onclick={() => handleCreateChannel(null)}
					>
						<Plus size={16} class="mr-2" />
						Create Channel
					</Button>
				{/if}
			</div>
		{:else}
			<!-- Uncategorized channels header -->
			<div class="px-2 mb-2">
				<div class="flex items-center justify-between px-2 py-1 text-xs font-semibold text-text-muted uppercase tracking-wider group">
					<span>Text Channels</span>
					{#if canManageChannels}
						<Tooltip text="Create Folder" position="top">
							<button
								onclick={handleCreateCategory}
								class="p-1 opacity-60 group-hover:opacity-100 hover:text-text-primary transition-opacity"
							>
								<FolderPlus size={14} />
							</button>
						</Tooltip>
						<Tooltip text="Create Channel" position="top">
							<button
								onclick={() => handleCreateChannel(null)}
								class="p-1 opacity-60 group-hover:opacity-100 hover:text-text-primary transition-opacity"
							>
								<Plus size={14} />
							</button>
						</Tooltip>
					{/if}
				</div>
				{#if channelsByCategory['uncategorized']}
					{#each channelsByCategory['uncategorized'] as channel (channel.id)}
						<ChannelRow
							{channel}
							isSelected={$activeChannelId === channel.id}
							isActiveVoice={channel.type === 'voice' && $voiceChannelId === channel.id}
							isDragOver={channelDrag.dragOverPosition?.channelId === channel.id}
							dropPosition={channelDrag.dragOverPosition?.channelId === channel.id
								? channelDrag.dragOverPosition.position
								: null}
							{canManageChannels}
							isReordering={channelDrag.isReorderingChannels}
							unreadCount={$unreadCounts[channel.id] || 0}
							mentionCount={$mentionCounts[channel.id] || 0}
							onSelect={handleChannelClick}
							onContextMenu={handleChannelContextMenu}
							onDragStart={channelDrag.handleChannelDragStart}
							onDragOver={channelDrag.handleChannelDragOver}
							onDragLeave={channelDrag.handleChannelDragLeave}
							onDrop={channelDrag.handleChannelDrop}
							onDragEnd={channelDrag.handleChannelDragEnd}
						/>
					{/each}
				{/if}
				</div>

				<!-- Categorized channels -->
				{#each $activeCommunityCategories.sort((a, b) => a.position - b.position) as category (category.id)}
				{@const categoryChannels = channelsByCategory[category.id] || []}
				{@const isCollapsed = collapsedCategories[category.id] ?? false}

				<div class="mb-2">
					<button
						onclick={() => toggleCategory(category.id)}
						oncontextmenu={(event) => handleCategoryContextMenu(event, category)}
						draggable={canManageChannels && !channelDrag.isReorderingCategories}
						ondragstart={(event) => channelDrag.handleCategoryDragStart(event, category.id)}
						ondragover={(event) => channelDrag.handleCategoryDragOver(event, category.id)}
						ondragleave={() => channelDrag.handleCategoryDragLeave(category.id)}
						ondrop={(event) => {
							if (channelDrag.draggedChannelId) {
								channelDrag.handleChannelDropOnCategory(event, category.id);
							} else if (channelDrag.draggedCategoryId) {
								channelDrag.handleCategoryDrop(event, category.id);
							}
						}}
						ondragend={channelDrag.handleCategoryDragEnd}
						class="w-full px-2 py-1 flex items-center gap-1 text-xs font-semibold text-text-muted uppercase tracking-wider hover:text-text-secondary group"
					>
						{#if isCollapsed}
							<ChevronRight size={12} />
						{:else}
							<ChevronDown size={12} />
						{/if}
						<span class="truncate">{category.name}</span>
						{#if canManageChannels}
							<Tooltip text="Create Channel" position="top">
								<button
									onclick={(e) => {
										e.stopPropagation();
										handleCreateChannel(category.id);
									}}
									class="ml-auto p-1 opacity-60 group-hover:opacity-100 hover:text-text-primary transition-opacity"
								>
									<Plus size={14} />
								</button>
							</Tooltip>
						{/if}
					</button>

					{#if !isCollapsed}
						<div class="px-2">
							{#if categoryChannels.length === 0 && channelDrag.draggedChannelId && canManageChannels}
								<div
									ondragover={(event) => event.preventDefault()}
									ondrop={(event) => channelDrag.handleChannelDropOnCategory(event, category.id)}
									class="py-2 text-center text-xs text-text-muted border border-dashed border-border rounded"
								>
									Drop here
								</div>
							{/if}
							{#each categoryChannels as channel (channel.id)}
								<ChannelRow
									{channel}
									isSelected={$activeChannelId === channel.id}
									isActiveVoice={channel.type === 'voice' && $voiceChannelId === channel.id}
									isDragOver={channelDrag.dragOverPosition?.channelId === channel.id}
									dropPosition={channelDrag.dragOverPosition?.channelId === channel.id
										? channelDrag.dragOverPosition.position
										: null}
									{canManageChannels}
									isReordering={channelDrag.isReorderingChannels}
									unreadCount={$unreadCounts[channel.id] || 0}
									mentionCount={$mentionCounts[channel.id] || 0}
									onSelect={handleChannelClick}
									onContextMenu={handleChannelContextMenu}
									onDragStart={channelDrag.handleChannelDragStart}
									onDragOver={channelDrag.handleChannelDragOver}
									onDragLeave={channelDrag.handleChannelDragLeave}
									onDrop={channelDrag.handleChannelDrop}
									onDragEnd={channelDrag.handleChannelDragEnd}
								/>
							{/each}
						</div>
					{/if}
				</div>
			{/each}
		{/if}
	</div>

	{#if contextMenu}
		<div
			class="fixed z-70 min-w-44 rounded-lg border border-border bg-surface p-1 shadow-xl"
			style="left: {contextMenu.x}px; top: {contextMenu.y}px"
		>
			{#if contextMenu.type === 'channel'}
				{#if canManageChannels}
					<button
						onclick={handleContextOpenChannelSettings}
						class="w-full rounded px-3 py-2 text-left text-sm text-text-primary hover:bg-surface-hover flex items-center gap-2"
					>
						<Settings size={14} />
						Channel Settings
					</button>
					<button
						onclick={handleContextRenameChannel}
						class="w-full rounded px-3 py-2 text-left text-sm text-text-primary hover:bg-surface-hover flex items-center gap-2"
					>
						<Pencil size={14} />
						Rename Channel
					</button>
					<button
						onclick={handleContextDeleteChannel}
						class="w-full rounded px-3 py-2 text-left text-sm text-error hover:bg-surface-hover flex items-center gap-2 text-red-400"
					>
						<Trash2 size={14} />
						Delete Channel
					</button>
				{/if}
				{#if developerModeEnabled}
					<button
						onclick={handleContextCopyChannelId}
						class="w-full rounded px-3 py-2 text-left text-sm text-text-primary hover:bg-surface-hover flex items-center gap-2"
					>
						<Copy size={14}/>
						Copy Channel ID
					</button>
					{#if canContextChannelViewAsText(contextMenu.channelId)}
						<button
							onclick={handleContextToggleViewAsText}
							class="w-full rounded px-3 py-2 text-left text-sm text-text-primary hover:bg-surface-hover flex items-center gap-2"
						>
							<Hash size={14} />
							{isContextChannelViewingAsText(contextMenu.channelId) ? 'View as Normal Channel' : 'View as Text'}
						</button>
					{/if}
				{/if}
			{:else if contextMenu.type === 'category'}
				{#if canManageChannels}
					<button
						onclick={handleContextRenameCategory}
						class="w-full rounded px-3 py-2 text-left text-sm text-text-primary hover:bg-surface-hover flex items-center gap-2"
					>
						<Pencil size={14} />
						Rename Folder
					</button>
					<button
						onclick={handleContextDeleteCategory}
						class="w-full rounded px-3 py-2 text-left text-sm text-danger hover:bg-surface-hover flex items-center gap-2"
					>
						<Trash2 size={14} />
						Delete Folder
					</button>
				{/if}
			{/if}
		</div>
	{/if}

	<Modal
		isOpen={renameModal !== null}
		onclose={closeRenameModal}
		title={renameModal?.type === 'channel' ? 'Rename Channel' : 'Rename Folder'}
		size="sm"
	>
		<form
			onsubmit={(event) => {
				event.preventDefault();
				void handleSubmitRename();
			}}
			class="space-y-4"
		>
			<Input
				label={renameModal?.type === 'channel' ? 'Channel Name' : 'Folder Name'}
				bind:value={renameInput}
				error={renameError}
				maxlength={100}
				disabled={isRenaming}
				required
			/>
			<p class="text-xs text-text-muted">
				{renameModal?.type === 'channel'
					? 'Spaces will be converted to hyphens.'
					: 'Pick a clear name for this folder.'}
			</p>
			<div class="flex justify-end gap-2">
				<Button variant="ghost" onclick={closeRenameModal} disabled={isRenaming}>Cancel</Button>
				<Button variant="primary" type="submit" loading={isRenaming}>
					Save
				</Button>
			</div>
		</form>
	</Modal>

	<Modal
		isOpen={deleteModal !== null}
		onclose={closeDeleteModal}
		title={deleteModal?.type === 'channel' ? 'Delete Channel' : 'Delete Folder'}
		size="sm"
	>
		<div class="space-y-4">
			<p class="text-sm text-text-secondary">
				{#if deleteModal?.type === 'channel'}
					Delete {deleteModal.name}? This action cannot be undone.
				{:else}
					Delete folder "{deleteModal?.name}"? Channels inside will become uncategorized.
				{/if}
			</p>
			<div class="flex justify-end gap-2">
				<Button variant="ghost" onclick={closeDeleteModal} disabled={isDeleting}>Cancel</Button>
				<Button variant="danger" onclick={() => void confirmDelete()} loading={isDeleting}>Delete</Button>
			</div>
		</div>
	</Modal>

	<ChannelSettingsModal
		isOpen={isChannelSettingsOpen}
		channel={channelSettingsChannel}
		onclose={closeChannelSettingsModal}
	/>

	<!-- Voice call controls -->
	<VoiceCallOverlay />

	<!-- User panel -->
	<div class="h-14 px-2 bg-background-secondary border-t border-border flex items-center gap-2">
		<div class="flex-1 min-w-0 text-sm">
			<p class="font-medium text-text-primary truncate">
				{$activeCommunity?.name || 'Select a community'}
			</p>
			<p class="text-xs text-text-muted truncate">
				{$activeCommunityChannels.length} channels
			</p>
		</div>
	</div>
</aside>
