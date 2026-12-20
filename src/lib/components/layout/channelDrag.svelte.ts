import { get } from 'svelte/store';
import { api } from '$lib/api';
import { addToast } from '$lib/stores/ui';
import {
	activeCommunity,
	activeCommunityChannels,
	activeCommunityCategories
} from '$lib/stores/community';
import { getErrorMessage } from '$lib/utils/apiError';

export class ChannelDragController {
	draggedChannelId = $state<string | null>(null);
	dragOverPosition = $state<{ channelId: string; position: 'above' | 'below' } | null>(null);
	isReorderingChannels = $state(false);
	draggedCategoryId = $state<string | null>(null);
	dragOverCategoryId = $state<string | null>(null);
	isReorderingCategories = $state(false);

	private canManage: () => boolean;
	private reload: () => Promise<void>;

	constructor(canManage: () => boolean, reload: () => Promise<void>) {
		this.canManage = canManage;
		this.reload = reload;
	}

	async handleChannelDropOnCategory(event: DragEvent, targetCategoryId: string) {
		event.preventDefault();
		const sourceChannelId = this.draggedChannelId;
		this.draggedChannelId = null;
		this.dragOverPosition = null;

		if (!sourceChannelId || !get(activeCommunity)) return;

		const channel = get(activeCommunityChannels).find((c) => c.id === sourceChannelId);
		if (!channel) return;
		if (channel.categoryId === targetCategoryId) return;

		try {
			await api.updateChannel(sourceChannelId, { categoryId: targetCategoryId });
			await this.reload();
		} catch (err: unknown) {
			console.error('Failed to move channel to folder:', err);
			addToast({ type: 'error', message: getErrorMessage(err, 'Failed to move channel to folder') });
		}
	}

	handleChannelDragStart(event: DragEvent, channelId: string) {
		if (!this.canManage() || this.isReorderingChannels) return;
		this.draggedChannelId = channelId;
		if (event.dataTransfer) {
			event.dataTransfer.effectAllowed = 'move';
			event.dataTransfer.setData('text/plain', channelId);
		}
	}

	handleChannelDragOver(event: DragEvent, channelId: string) {
		if (!this.draggedChannelId || this.draggedChannelId === channelId) return;
		event.preventDefault();

		const element = event.currentTarget as HTMLElement;
		const rect = element.getBoundingClientRect();
		const midY = rect.top + rect.height / 2;
		const position = event.clientY < midY ? 'above' : 'below';
		this.dragOverPosition = { channelId, position };
	}

	handleChannelDragLeave() {
		this.dragOverPosition = null;
	}

	async handleChannelDrop(event: DragEvent, targetChannelId: string) {
		event.preventDefault();
		const sourceChannelId = this.draggedChannelId;
		const sourcePosition = this.dragOverPosition?.position || 'below';
		this.draggedChannelId = null;
		this.dragOverPosition = null;

		const community = get(activeCommunity);
		if (!sourceChannelId || sourceChannelId === targetChannelId || !community) {
			return;
		}

		const targetChannel = get(activeCommunityChannels).find((c) => c.id === targetChannelId);
		if (!targetChannel) return;

		const sourceChannel = get(activeCommunityChannels).find((c) => c.id === sourceChannelId);
		if (!sourceChannel) return;

		const targetCategoryId = targetChannel.categoryId || null;
		if (sourceChannel.categoryId !== targetCategoryId && (sourceChannel.categoryId || null) !== targetCategoryId) {
			try {
				await api.updateChannel(sourceChannelId, { categoryId: targetCategoryId });
			} catch (err: unknown) {
				console.error('Failed to move channel to folder:', err);
				addToast({ type: 'error', message: getErrorMessage(err, 'Failed to move channel to folder') });
				return;
			}
		}

		const orderedIds = [...get(activeCommunityChannels)]
			.sort((a, b) => a.position - b.position)
			.map((channel) => channel.id);

		const sourceIndex = orderedIds.indexOf(sourceChannelId);
		const targetIndex = orderedIds.indexOf(targetChannelId);
		if (sourceIndex < 0 || targetIndex < 0) return;

		orderedIds.splice(sourceIndex, 1);
		if (sourcePosition === 'above') {
			orderedIds.splice(targetIndex, 0, sourceChannelId);
		} else {
			orderedIds.splice(targetIndex + 1, 0, sourceChannelId);
		}

		this.isReorderingChannels = true;
		try {
			await api.reorderChannels(community.id, orderedIds);
			await this.reload();
		} catch (err: unknown) {
			console.error('Failed to reorder channels:', err);
			addToast({ type: 'error', message: getErrorMessage(err, 'Failed to reorder channels') });
		} finally {
			this.isReorderingChannels = false;
		}
	}

	handleChannelDragEnd() {
		this.draggedChannelId = null;
		this.dragOverPosition = null;
	}

	handleCategoryDragStart(event: DragEvent, categoryId: string) {
		if (!this.canManage() || this.isReorderingCategories) return;
		this.draggedCategoryId = categoryId;
		this.dragOverCategoryId = categoryId;
		if (event.dataTransfer) {
			event.dataTransfer.effectAllowed = 'move';
			event.dataTransfer.setData('text/plain', categoryId);
		}
	}

	handleCategoryDragOver(event: DragEvent, categoryId: string) {
		if (!this.draggedCategoryId || this.draggedCategoryId === categoryId) return;
		event.preventDefault();
		this.dragOverCategoryId = categoryId;
	}

	handleCategoryDragLeave(categoryId: string) {
		if (this.dragOverCategoryId === categoryId) {
			this.dragOverCategoryId = null;
		}
	}

	async handleCategoryDrop(event: DragEvent, targetCategoryId: string) {
		event.preventDefault();
		const sourceCategoryId = this.draggedCategoryId;
		this.draggedCategoryId = null;
		this.dragOverCategoryId = null;

		const community = get(activeCommunity);
		if (!sourceCategoryId || sourceCategoryId === targetCategoryId || !community) return;

		const orderedIds = [...get(activeCommunityCategories)]
			.sort((a, b) => a.position - b.position)
			.map((cat) => cat.id);

		const sourceIndex = orderedIds.indexOf(sourceCategoryId);
		const targetIndex = orderedIds.indexOf(targetCategoryId);
		if (sourceIndex < 0 || targetIndex < 0) return;

		orderedIds.splice(sourceIndex, 1);
		orderedIds.splice(targetIndex, 0, sourceCategoryId);

		this.isReorderingCategories = true;
		try {
			await api.reorderCategories(community.id, orderedIds);
			await this.reload();
		} catch (err: unknown) {
			console.error('Failed to reorder folders:', err);
			addToast({ type: 'error', message: getErrorMessage(err, 'Failed to reorder folders') });
		} finally {
			this.isReorderingCategories = false;
		}
	}

	handleCategoryDragEnd() {
		this.draggedCategoryId = null;
		this.dragOverCategoryId = null;
	}
}
