import { writable, derived, get } from 'svelte/store';
import type {
	Community,
	Channel,
	ChannelCategory,
	CommunityMember,
	Message,
	User,
	Role
} from '$lib/types';
import { api } from '$lib/api';
import { activeInstance, currentUserId } from './instance';
import { clearReplyingTo } from './ui';

const LAST_CHANNEL_KEY = 'zentra_last_channel';

function getFromStorage<T>(key: string, defaultValue: T): T {
	if (typeof window === 'undefined') return defaultValue;
	try {
		const item = localStorage.getItem(key);
		return item ? JSON.parse(item) : defaultValue;
	} catch {
		return defaultValue;
	}
}

function setToStorage<T>(key: string, value: T): void {
	if (typeof window === 'undefined') return;
	try {
		localStorage.setItem(key, JSON.stringify(value));
	} catch {
		console.error('Failed to save to localStorage:', key);
	}
}

export const Permission = {
	ViewChannels: 1 << 0,
	SendMessages: 1 << 1,
	ManageMessages: 1 << 2,
	ManageChannels: 1 << 3,
	ManageCommunity: 1 << 4,
	ManageRoles: 1 << 5,
	KickMembers: 1 << 6,
	BanMembers: 1 << 7,
	CreateInvites: 1 << 8,
	AttachFiles: 1 << 9,
	AddReactions: 1 << 10,
	MentionEveryone: 1 << 11,
	PinMessages: 1 << 12,
	ManageWebhooks: 1 << 13,
	ViewAuditLog: 1 << 14,
	Administrator: 1 << 15,
	VoiceConnect: 1 << 16,
	VoiceSpeak: 1 << 17,
	VoiceMuteOthers: 1 << 18,
	VoiceDeafenOthers: 1 << 19,
	ManageEmojis: 1 << 20
} as const;

export function getMemberPermissions(member: CommunityMember | null): number {
	if (!member?.roles?.length) return 0;
	return member.roles.reduce((acc, role) => acc | (role.permissions || 0), 0);
}

export function memberHasPermission(member: CommunityMember | null, permission: number): boolean {
	const perms = getMemberPermissions(member);
	if ((perms & Permission.Administrator) !== 0) return true;
	return (perms & permission) === permission;
}

// Currently selected community
export const activeCommunityId = writable<string | null | undefined>(undefined);

// Currently selected channel
export const activeChannelId = writable<string | null>(null);

// Last active channel per community (persisted)
export const lastChannelPerCommunity = writable<Record<string, string>>(
	getFromStorage(LAST_CHANNEL_KEY, {})
);

lastChannelPerCommunity.subscribe((value) => {
	setToStorage(LAST_CHANNEL_KEY, value);
});

// Communities cache per instance
export const communitiesCache = writable<Record<string, Community[]>>({});

// Channels cache per community
export const channelsCache = writable<Record<string, Channel[]>>({});

// Categories cache per community
export const categoriesCache = writable<Record<string, ChannelCategory[]>>({});

// Members cache per community
export const membersCache = writable<Record<string, CommunityMember[]>>({});

// Messages cache per channel
export const messagesCache = writable<Record<string, Message[]>>({});

// Unread counts per channel
export const unreadCounts = writable<Record<string, number>>({});

// Mention/ping counts per channel (affects red badge)
export const mentionCounts = writable<Record<string, number>>({});

// Roles cache per community
export const rolesCache = writable<Record<string, Role[]>>({});

// Loading states
export const isLoadingCommunities = writable(false);
export const isLoadingChannels = writable(false);
export const isLoadingMessages = writable(false);

// Derived stores
export const activeCommunity = derived(
	[communitiesCache, activeCommunityId, activeInstance],
	([$cache, $activeId, $activeInstance]) => {
		if (!$activeId) return null;
		if (!$activeInstance) return null;
		return ($cache[$activeInstance.id] || []).find((c) => c.id === $activeId) || null;
	}
);

export const activeChannel = derived(
	[channelsCache, activeChannelId, activeCommunityId],
	([$cache, $activeId, $communityId]) => {
		if (!$activeId) return null;
		if (!$communityId) return null;
		return ($cache[$communityId] || []).find((c) => c.id === $activeId) || null;
	}
);

export const activeCommunityChannels = derived(
	[channelsCache, activeCommunityId],
	([$cache, $communityId]) => {
		if (!$communityId) return [];
		return $cache[$communityId] || [];
	}
);

export const activeCommunityCategories = derived(
	[categoriesCache, activeCommunityId],
	([$cache, $communityId]) => {
		if (!$communityId) return [];
		return $cache[$communityId] || [];
	}
);

export const activeCommunityMembers = derived(
	[membersCache, activeCommunityId],
	([$cache, $communityId]) => {
		if (!$communityId) return [];
		return $cache[$communityId] || [];
	}
);

export const activeCommunityRoles = derived(
	[rolesCache, activeCommunityId],
	([$cache, $communityId]) => {
		if (!$communityId) return [];
		return $cache[$communityId] || [];
	}
);

export const activeChannelMessages = derived(
	[messagesCache, activeChannelId],
	([$cache, $channelId]) => {
		if (!$channelId) return [];
		return $cache[$channelId] || [];
	}
);

// Cache management functions
export function setCommunities(communities: Community[]): void {
	const instance = get(activeInstance);
	if (!instance) return;

	communitiesCache.update((cache) => ({
		...cache,
		[instance.id]: communities
	}));
}

// Communities load once per instance; failed attempts back off before retrying.
let communitiesRequest: { instanceId: string; promise: Promise<void> } | null = null;
let communitiesRetryAfter: Record<string, number> = {};

export function loadCommunities(options?: { force?: boolean }): Promise<void> {
	const instance = get(activeInstance);
	if (!instance) return Promise.resolve();

	const force = options?.force ?? false;
	const cached = get(communitiesCache)[instance.id];

	if (!force && cached) return Promise.resolve();
	if (communitiesRequest?.instanceId === instance.id) return communitiesRequest.promise;
	if (!force && Date.now() < (communitiesRetryAfter[instance.id] || 0)) return Promise.resolve();

	isLoadingCommunities.set(true);

	const promise = api
		.getMyCommunities()
		.then((communities) => {
			communitiesCache.update((cache) => ({
				...cache,
				[instance.id]: communities || []
			}));
			communitiesRetryAfter = { ...communitiesRetryAfter, [instance.id]: 0 };
		})
		.catch((err) => {
			console.error('Failed to load communities:', err);
			communitiesRetryAfter = { ...communitiesRetryAfter, [instance.id]: Date.now() + 5000 };
		})
		.finally(() => {
			if (communitiesRequest?.instanceId !== instance.id) return;
			communitiesRequest = null;
			isLoadingCommunities.set(false);
		});

	communitiesRequest = { instanceId: instance.id, promise };
	return promise;
}

export function addCommunity(community: Community): void {
	const instance = get(activeInstance);
	if (!instance) return;

	communitiesCache.update((cache) => ({
		...cache,
		[instance.id]: [...(cache[instance.id] || []), community]
	}));
}

export function updateCommunity(communityId: string, updates: Partial<Community>): void {
	communitiesCache.update((cache) => {
		const result: Record<string, Community[]> = {};
		for (const [key, communities] of Object.entries(cache)) {
			result[key] = communities.map((c) => (c.id === communityId ? { ...c, ...updates } : c));
		}
		return result;
	});
}

export function removeCommunity(communityId: string): void {
	communitiesCache.update((cache) => {
		const result: Record<string, Community[]> = {};
		for (const [key, communities] of Object.entries(cache)) {
			result[key] = communities.filter((c) => c.id !== communityId);
		}
		return result;
	});

	// Clear related caches
	channelsCache.update((cache) => {
		const { [communityId]: removed, ...rest } = cache;
		void removed;
		return rest;
	});
	categoriesCache.update((cache) => {
		const { [communityId]: removed, ...rest } = cache;
		void removed;
		return rest;
	});
	membersCache.update((cache) => {
		const { [communityId]: removed, ...rest } = cache;
		void removed;
		return rest;
	});
	rolesCache.update((cache) => {
		const { [communityId]: removed, ...rest } = cache;
		void removed;
		return rest;
	});
}

export function setChannels(communityId: string, channels: Channel[]): void {
	channelsCache.update((cache) => ({
		...cache,
		[communityId]: channels
	}));
}

export function addChannel(communityId: string, channel: Channel): void {
	channelsCache.update((cache) => ({
		...cache,
		[communityId]: [...(cache[communityId] || []), channel]
	}));
}

export function updateChannel(channel: Channel): void {
	channelsCache.update((cache) => ({
		...cache,
		[channel.communityId]: (cache[channel.communityId] || []).map((c) =>
			c.id === channel.id ? channel : c
		)
	}));
}

export function removeChannel(communityId: string, channelId: string): void {
	channelsCache.update((cache) => ({
		...cache,
		[communityId]: (cache[communityId] || []).filter((c) => c.id !== channelId)
	}));

	// Clear messages cache
	messagesCache.update((cache) => {
		const { [channelId]: removed, ...rest } = cache;
		void removed;
		return rest;
	});
}

export function setCategories(communityId: string, categories: ChannelCategory[]): void {
	categoriesCache.update((cache) => ({
		...cache,
		[communityId]: categories
	}));
}

export function setMembers(communityId: string, members: CommunityMember[]): void {
	membersCache.update((cache) => ({
		...cache,
		[communityId]: members
	}));
}

export function setRoles(communityId: string, roles: Role[]): void {
	rolesCache.update((cache) => ({
		...cache,
		[communityId]: roles
	}));
}

export function updateMemberRoles(communityId: string, userId: string, roles: Role[]): void {
	membersCache.update((cache) => ({
		...cache,
		[communityId]: (cache[communityId] || []).map((member) =>
			member.userId === userId ? { ...member, roles } : member
		)
	}));
}

export function getHighestRole(member: CommunityMember | null): Role | null {
	if (!member || !member.roles || member.roles.length === 0) return null;
	return [...member.roles].sort((a, b) => b.position - a.position)[0] || null;
}

export function getMemberNameColor(member: CommunityMember | null): string | null {
	const role = getHighestRole(member);
	return role?.color || null;
}

export function updateMemberUser(userId: string, updates: Partial<User>): void {
	// Update members cache
	membersCache.update((cache) => {
		const newCache = { ...cache };
		for (const communityId in newCache) {
			newCache[communityId] = newCache[communityId].map((member) => {
				if (member.userId === userId) {
					return {
						...member,
						user: member.user ? { ...member.user, ...updates } : member.user
					};
				}
				return member;
			});
		}
		return newCache;
	});

	// Update messages cache (user info in messages)
	messagesCache.update((cache) => {
		const newCache = { ...cache };
		for (const channelId in newCache) {
			newCache[channelId] = newCache[channelId].map((msg) => {
				if (msg.authorId === userId && msg.author) {
					return {
						...msg,
						author: { ...msg.author, ...updates }
					};
				}
				return msg;
			});
		}
		return newCache;
	});
}

export function setMessages(channelId: string, messages: Message[]): void {
	messagesCache.update((cache) => ({
		...cache,
		[channelId]: messages
	}));
}

export function addMessage(channelId: string, message: Message): void {
	messagesCache.update((cache) => {
		const channelMsgs = cache[channelId] || [];
		if (channelMsgs.some((m) => m.id === message.id)) {
			return cache;
		}
		return {
			...cache,
			[channelId]: [...channelMsgs, message]
		};
	});
}

export function updateMessage(
	channelId: string,
	messageId: string,
	updates: Partial<Message>
): void {
	messagesCache.update((cache) => ({
		...cache,
		[channelId]: (cache[channelId] || []).map((m) =>
			m.id === messageId ? { ...m, ...updates } : m
		)
	}));
}

export function removeMessage(channelId: string, messageId: string): void {
	messagesCache.update((cache) => ({
		...cache,
		[channelId]: (cache[channelId] || []).filter((m) => m.id !== messageId)
	}));
}

export function addMessageReaction(
	channelId: string,
	messageId: string,
	userId: string,
	emoji: string
): void {
	const isOwnReaction = userId === get(currentUserId);
	messagesCache.update((cache) => {
		const channelMsgs = cache[channelId];
		if (!channelMsgs) return cache;

		return {
			...cache,
			[channelId]: channelMsgs.map((m) => {
				if (m.id !== messageId) return m;

				const reactions = [...(m.reactions || [])];
				const existingIndex = reactions.findIndex((r) => r.emoji === emoji);

				if (existingIndex !== -1) {
					const reaction = reactions[existingIndex];
					if (isOwnReaction && reaction.reacted) {
						return m;
					}
					reactions[existingIndex] = {
						...reaction,
						count: reaction.count + 1,
						reacted: reaction.reacted || isOwnReaction
					};
				} else {
					reactions.push({
						emoji,
						count: 1,
						reacted: isOwnReaction
					});
				}

				return { ...m, reactions };
			})
		};
	});
}

export function removeMessageReaction(
	channelId: string,
	messageId: string,
	userId: string,
	emoji: string
): void {
	const isOwnReaction = userId === get(currentUserId);
	messagesCache.update((cache) => {
		const channelMsgs = cache[channelId];
		if (!channelMsgs) return cache;

		return {
			...cache,
			[channelId]: channelMsgs.map((m) => {
				if (m.id !== messageId) return m;

				const reactions = (m.reactions || [])
					.map((r) => {
						if (r.emoji !== emoji) return r;
						if (r.count <= 0) return r;
						return {
							...r,
							count: r.count - 1,
							reacted: isOwnReaction ? false : r.reacted
						};
					})
					.filter((r) => r.count > 0);

				return { ...m, reactions };
			})
		};
	});
}

export function prependMessages(channelId: string, messages: Message[]): void {
	messagesCache.update((cache) => ({
		...cache,
		[channelId]: [...messages, ...(cache[channelId] || [])]
	}));
}

export function clearUnread(channelId: string): void {
	clearUnreadLocal(channelId);
	api.markChannelRead(channelId).catch(() => {});
}

export function clearUnreadLocal(channelId: string): void {
	unreadCounts.update((counts) => ({
		...counts,
		[channelId]: 0
	}));
	mentionCounts.update((counts) => ({
		...counts,
		[channelId]: 0
	}));
}

export function setUnreadCounts(counts: Record<string, number>): void {
	unreadCounts.set(counts);
}

export function incrementMention(channelId: string): void {
	mentionCounts.update((counts) => ({
		...counts,
		[channelId]: (counts[channelId] || 0) + 1
	}));
}

export function setMentionCounts(counts: Record<string, number>): void {
	mentionCounts.set(counts);
}

export function incrementUnread(channelId: string): void {
	unreadCounts.update((counts) => ({
		...counts,
		[channelId]: (counts[channelId] || 0) + 1
	}));
}

export function selectCommunity(communityId: string | null): void {
	const currentCommunityId = get(activeCommunityId);
	const currentChannelId = get(activeChannelId);

	if (currentCommunityId && currentChannelId) {
		lastChannelPerCommunity.update((map) => ({
			...map,
			[currentCommunityId]: currentChannelId
		}));
	}

	activeCommunityId.set(communityId);

	if (communityId) {
		const lastChannel = get(lastChannelPerCommunity)[communityId];
		activeChannelId.set(lastChannel || null);
		if (lastChannel) {
			clearUnread(lastChannel);
		}
	} else {
		activeChannelId.set(null);
	}
	clearReplyingTo();
}

export function selectChannel(channelId: string | null): void {
	const currentCommunityId = get(activeCommunityId);
	activeChannelId.set(channelId);
	clearReplyingTo();

	if (channelId) {
		clearUnread(channelId);

		if (currentCommunityId) {
			lastChannelPerCommunity.update((map) => ({
				...map,
				[currentCommunityId]: channelId
			}));
		}
	}
}

export function setActiveCommunity(community: Community | null): void {
	const currentCommunityId = get(activeCommunityId);
	const currentChannelId = get(activeChannelId);

	if (currentCommunityId && currentChannelId) {
		lastChannelPerCommunity.update((map) => ({
			...map,
			[currentCommunityId]: currentChannelId
		}));
	}

	const newCommunityId = community?.id || null;
	activeCommunityId.set(newCommunityId);

	if (newCommunityId) {
		const lastChannel = get(lastChannelPerCommunity)[newCommunityId];
		activeChannelId.set(lastChannel || null);
		if (lastChannel) {
			clearUnread(lastChannel);
		}
	} else {
		activeChannelId.set(null);
	}
	clearReplyingTo();
}

export function setActiveChannel(channel: Channel | null): void {
	const currentCommunityId = get(activeCommunityId);
	activeChannelId.set(channel?.id || null);
	clearReplyingTo();

	if (channel?.id) {
		clearUnread(channel.id);

		if (currentCommunityId) {
			lastChannelPerCommunity.update((map) => ({
				...map,
				[currentCommunityId]: channel.id
			}));
		}
	}
}

let lastInstanceId: string | null = null;
activeInstance.subscribe((instance) => {
	const nextInstanceId = instance?.id || null;
	if (nextInstanceId !== lastInstanceId) {
		activeCommunityId.set(null);
		activeChannelId.set(null);
		clearReplyingTo();
		lastInstanceId = nextInstanceId;
	}
});

// Messages alias for direct access
export const messages = messagesCache;
