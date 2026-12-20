import { get } from 'svelte/store';
import { activeInstance, activeAuth, updateCurrentUser, currentUserId } from '$lib/stores/instance';
import {
	addMessage,
	updateMessage,
	removeMessage,
	addChannel,
	updateChannel,
	removeChannel,
	updateCommunity,
	updateMemberUser,
	addMessageReaction,
	removeMessageReaction,
	activeChannelId,
	activeCommunity,
	incrementUnread,
	setUnreadCounts,
	incrementMention,
	setMentionCounts
} from '$lib/stores/community';
import {
	addDmMessage,
	updateDmMessage,
	removeDmMessage,
	updateDmConversationFromMessage,
	upsertDmConversation,
	clearDmUnread,
	activeDmConversationId,
	dmConversationsCache,
	updateDmUser,
	addDmMessageReaction,
	removeDmMessageReaction
} from '$lib/stores/dm';
import { loadFriendsData, updateFriendUser } from '$lib/stores/friends';
import {
	setTyping,
	setUserPresence,
	clearUserPresence,
	showNotificationPreview
} from '$lib/stores/ui';
import {
	prependNotification,
	markNotificationReadLocal,
	markAllNotificationsReadLocal,
	navigateToNotification
} from '$lib/stores/notification';
import { clearUnreadLocal } from '$lib/stores/community';
import { sendNativeNotification } from '$lib/utils/nativeNotification';
import type {
	WebSocketEvent,
	ReadyEvent,
	Message,
	Channel,
	Community,
	TypingEvent,
	PresenceEvent,
	User,
	Notification,
	FriendStateEvent
} from '$lib/types';
import { mapDmMessage, type RawDmMessage } from '$lib/utils/dm';
import { api } from './client';

type EventHandler = (data: unknown) => void;

class WebSocketManager {
	private ws: WebSocket | null = null;
	private reconnectAttempts = 0;
	private reconnectDelay = 1000;
	private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
	private intentionalClose = false;
	private connectionKey = '';
	private heartbeatInterval: ReturnType<typeof setInterval> | null = null;
	private heartbeatTimeout: ReturnType<typeof setTimeout> | null = null;
	private idleTimeout: ReturnType<typeof setTimeout> | null = null;
	private eventHandlers: Map<string, EventHandler[]> = new Map();
	private messageQueue: string[] = [];
	private isConnecting = false;
	private activeSubscriptions: Set<string> = new Set();
	private subscriptionRefCounts: Map<string, number> = new Map();
	private isPresenceTracking = false;
	private currentPresenceStatus: 'online' | 'away' | 'offline' | null = null;
	private lastActivityAt = 0;
	private readonly idleThresholdMs = 2 * 60 * 1000;
	private readonly activityHandler = () => {
		this.handleUserActivity();
	};
	private readonly visibilityHandler = () => {
		this.handleVisibilityChange();
	};
	private readonly windowBlurHandler = () => {
		this.setAutoPresence('away');
	};

	private withCacheBuster(url: string | null | undefined): string | null | undefined {
		if (!url) return url;
		const separator = url.includes('?') ? '&' : '?';
		return `${url}${separator}v=${Date.now()}`;
	}

	connect(): void {
		const instance = get(activeInstance);
		const auth = get(activeAuth);

		if (!instance || !auth) {
			return;
		}

		const wsUrl = instance.url.replace(/^http/, 'ws');
		const connectionKey = `${wsUrl}|${auth.accessToken}`;

		if (this.connectionKey !== connectionKey) {
			// Instance or token changed: drop the old socket before opening the new one.
			if (this.ws || this.reconnectTimer) {
				this.disconnect();
			}
			this.connectionKey = connectionKey;
			this.reconnectAttempts = 0;
		}

		if (this.ws?.readyState === WebSocket.OPEN || this.isConnecting) {
			return;
		}

		if (this.reconnectTimer) {
			clearTimeout(this.reconnectTimer);
			this.reconnectTimer = null;
		}

		this.isConnecting = true;
		this.intentionalClose = false;

		try {
			// The token travels as a WebSocket subprotocol instead of a URL query parameter.
			this.ws = new WebSocket(`${wsUrl}/ws`, ['zentra', auth.accessToken]);
			this.setupEventListeners();
		} catch (error) {
			console.error('Failed to create WebSocket:', error);
			this.isConnecting = false;
			this.scheduleReconnect();
		}
	}

	private setupEventListeners(): void {
		const socket = this.ws;
		if (!socket) return;

		socket.onopen = () => {
			if (this.ws !== socket) return;
			console.log('WebSocket connected');
			this.isConnecting = false;
			this.intentionalClose = false;
			this.reconnectAttempts = 0;
			this.startHeartbeat();
			this.startPresenceTracking();
			this.flushMessageQueue();

			// Resubscribe to active channels
			this.activeSubscriptions.forEach((channelId) => {
				this.send({ type: 'SUBSCRIBE', data: { channelId } });
			});
		};

		socket.onmessage = (event) => {
			if (this.ws !== socket) return;
			// Server may batch multiple JSON messages in one frame separated by newlines
			// Split them and parse individually
			// This allows us to handle multiple events in a single WebSocket message efficiently
			const parts = (event.data as string).split('\n');
			for (const part of parts) {
				if (!part) continue;
				try {
					const message: WebSocketEvent = JSON.parse(part);
					this.handleEvent(message);
				} catch (error) {
					console.error('Failed to parse WebSocket message:', error);
				}
			}
		};

		socket.onerror = (error) => {
			if (this.ws !== socket) return;
			console.error('WebSocket error:', error);
		};

		socket.onclose = (event) => {
			if (this.ws !== socket) return;
			console.log('WebSocket closed:', event.code, event.reason);
			this.ws = null;
			this.isConnecting = false;
			this.stopHeartbeat();
			this.stopPresenceTracking();
			clearUserPresence();

			if (!this.intentionalClose && event.code !== 1000) {
				this.scheduleReconnect();
			}
		};
	}

	private handleEvent(event: WebSocketEvent): void {
		// Call registered handlers
		const handlers = this.eventHandlers.get(event.type) || [];
		handlers.forEach((handler) => handler(event.data));

		// Handle built-in events
		switch (event.type) {
			case 'READY':
				this.handleReady(event.data as ReadyEvent);
				break;
			case 'MESSAGE_CREATE':
				this.handleMessageCreate(event.data as Message);
				break;
			case 'MESSAGE_UPDATE':
				this.handleMessageUpdate(event.data as Message);
				break;
			case 'MESSAGE_DELETE':
				this.handleMessageDelete(event.data as { channelId: string; messageId: string });
				break;
			case 'DM_MESSAGE_CREATE':
				void this.handleDmMessageCreate(event.data as RawDmMessage);
				break;
			case 'DM_MESSAGE_UPDATE':
				this.handleDmMessageUpdate(event.data as RawDmMessage);
				break;
			case 'DM_MESSAGE_DELETE':
				this.handleDmMessageDelete(event.data as { conversationId: string; messageId: string });
				break;
			case 'DM_REACTION_ADD':
				this.handleDmReactionAdd(
					event.data as { conversationId: string; messageId: string; userId: string; emoji: string }
				);
				break;
			case 'DM_REACTION_REMOVE':
				this.handleDmReactionRemove(
					event.data as { conversationId: string; messageId: string; userId: string; emoji: string }
				);
				break;
			case 'TYPING_START':
				this.handleTypingStart(event.data as TypingEvent);
				break;
			case 'PRESENCE_UPDATE':
				this.handlePresenceUpdate(event.data as PresenceEvent);
				break;
			case 'CHANNEL_CREATE':
				this.handleChannelCreate(event.data as Channel);
				break;
			case 'CHANNEL_UPDATE':
				this.handleChannelUpdate(event.data as Channel);
				break;
			case 'CHANNEL_DELETE':
				this.handleChannelDelete(event.data as { communityId: string; channelId: string });
				break;
			case 'COMMUNITY_UPDATE':
				this.handleCommunityUpdate(event.data as Community);
				break;
			case 'USER_UPDATE':
				this.handleUserUpdate(event.data as User);
				break;
			case 'REACTION_ADD':
				this.handleReactionAdd(
					event.data as { channelId: string; messageId: string; userId: string; emoji: string }
				);
				break;
			case 'REACTION_REMOVE':
				this.handleReactionRemove(
					event.data as { channelId: string; messageId: string; userId: string; emoji: string }
				);
				break;
			case 'NOTIFICATION':
				void this.handleNotification(event.data as Notification);
				break;
			case 'NOTIFICATION_READ':
				this.handleNotificationRead(event.data as { notificationId?: string; all?: boolean });
				break;
			case 'FRIEND_STATE_UPDATE':
				void this.handleFriendStateUpdate(event.data as FriendStateEvent);
				break;
			case 'HEARTBEAT_ACK':
				this.clearHeartbeatTimeout();
				break;
		}
	}

	private handleReady(data: ReadyEvent): void {
		console.log('WebSocket ready, session:', data.sessionId);

		const community = get(activeCommunity);
		if (community) {
			api.getChannelUnreadCounts(community.id)
				.then((data) => {
					setUnreadCounts(data.unread);
					setMentionCounts(data.mentions);
				})
				.catch(() => {});
		}
	}

	private handleMessageCreate(message: Message): void {
		addMessage(message.channelId, message);

		if (get(activeChannelId) !== message.channelId && get(currentUserId) !== message.authorId) {
			incrementUnread(message.channelId);
		}
	}

	private handleMessageUpdate(message: Message): void {
		updateMessage(message.channelId, message.id, message);
	}

	private handleMessageDelete(data: { channelId: string; messageId: string }): void {
		removeMessage(data.channelId, data.messageId);
	}

	private async handleDmMessageCreate(message: RawDmMessage): Promise<void> {
		const mapped = mapDmMessage(message);

		const instance = get(activeInstance);
		if (instance) {
			const conversations = get(dmConversationsCache)[instance.id] || [];
			const hasConversation = conversations.some(
				(conversation) => conversation.id === mapped.channelId
			);
			if (!hasConversation) {
				try {
					const conversation = await api.getDmConversation(mapped.channelId);
					upsertDmConversation(conversation);
				} catch (error) {
					console.warn('Failed to load DM conversation for incoming message:', error);
				}
			}
		}

		addDmMessage(mapped.channelId, mapped);
		updateDmConversationFromMessage(mapped.channelId, mapped);
		if (get(activeDmConversationId) === mapped.channelId) {
			clearDmUnread(mapped.channelId);
		}
	}

	private handleDmMessageUpdate(message: RawDmMessage): void {
		const mapped = mapDmMessage(message);
		updateDmMessage(mapped.channelId, mapped.id, mapped);
		updateDmConversationFromMessage(mapped.channelId, mapped);
	}

	private handleDmMessageDelete(data: { conversationId: string; messageId: string }): void {
		removeDmMessage(data.conversationId, data.messageId);
	}

	private handleDmReactionAdd(data: {
		conversationId: string;
		messageId: string;
		userId: string;
		emoji: string;
	}): void {
		addDmMessageReaction(data.conversationId, data.messageId, data.userId, data.emoji);
	}

	private handleDmReactionRemove(data: {
		conversationId: string;
		messageId: string;
		userId: string;
		emoji: string;
	}): void {
		removeDmMessageReaction(data.conversationId, data.messageId, data.userId, data.emoji);
	}

	private handleTypingStart(data: TypingEvent): void {
		setTyping(data.channelId, data.userId, data.user.username);
	}

	private handlePresenceUpdate(data: PresenceEvent): void {
		setUserPresence(data.userId, data.status, data.customStatus);
		updateFriendUser(data.userId, {
			status: data.status,
			customStatus: data.customStatus ?? null
		});
	}

	private handleChannelCreate(channel: Channel): void {
		addChannel(channel.communityId, channel);
	}

	private handleChannelUpdate(channel: Channel): void {
		updateChannel(channel);
	}

	private handleChannelDelete(data: { communityId: string; channelId: string }): void {
		removeChannel(data.communityId, data.channelId);
	}

	private handleCommunityUpdate(community: Community): void {
		updateCommunity(community.id, {
			...community,
			iconUrl: this.withCacheBuster(community.iconUrl)
		});
	}

	private handleUserUpdate(user: User): void {
		const nextUser: User = {
			...user,
			avatarUrl: this.withCacheBuster(user.avatarUrl) ?? null
		};

		// Update current user if it's us
		if (nextUser.id === get(currentUserId)) {
			updateCurrentUser(nextUser);
		}
		// Update user in all member lists and messages
		updateMemberUser(nextUser.id, nextUser);
		// Update user in DM conversations and messages
		updateDmUser(nextUser.id, nextUser);
		// Update user in the friends list
		updateFriendUser(nextUser.id, nextUser);
	}

	private handleReactionAdd(data: {
		channelId: string;
		messageId: string;
		userId: string;
		emoji: string;
	}): void {
		addMessageReaction(data.channelId, data.messageId, data.userId, data.emoji);
	}

	private handleReactionRemove(data: {
		channelId: string;
		messageId: string;
		userId: string;
		emoji: string;
	}): void {
		removeMessageReaction(data.channelId, data.messageId, data.userId, data.emoji);
	}

	private async handleNotification(notification: Notification): Promise<void> {
		const activeDmId = get(activeDmConversationId);
		const activeChanId = get(activeChannelId);
		const isViewingChannel =
			(notification.channelId != null &&
				(activeChanId === notification.channelId || activeDmId === notification.channelId)) ||
			(notification.type === 'dm_message' && notification.channelId == null && activeDmId != null);

		prependNotification(notification);

		if (!isViewingChannel) {
			const onClick = () => navigateToNotification(notification);
			showNotificationPreview({
				actorAvatarUrl: notification.actor?.avatarUrl ?? null,
				actorName: notification.actor?.displayName ?? notification.actor?.username ?? 'Zentra',
				title: notification.title,
				body: notification.body ?? null,
				duration: 5000,
				onClick
			});
			await sendNativeNotification(notification.title, {
				body: notification.body ?? undefined,
				onClick
			});
		}

		// Track mention counts per channel for the red badge indicator
		if (
			notification.channelId &&
			(notification.type === 'mention_user' ||
				notification.type === 'mention_role' ||
				notification.type === 'mention_everyone' ||
				notification.type === 'mention_here' ||
				notification.type === 'reply')
		) {
			incrementMention(notification.channelId);
		}
	}

	private handleNotificationRead(data: { notificationId?: string; all?: boolean; channelId?: string }): void {
		if (data.all) {
			markAllNotificationsReadLocal();
		} else if (data.channelId) {
			clearUnreadLocal(data.channelId);
		} else if (data.notificationId) {
			markNotificationReadLocal(data.notificationId);
		}
	}

	private async handleFriendStateUpdate(data: FriendStateEvent): Promise<void> {
		const me = get(currentUserId);
		if (!me) return;

		const affected = Array.isArray(data?.affectedUserIds) ? data.affectedUserIds : [];
		if (affected.length > 0 && !affected.includes(me)) {
			return;
		}

		try {
			await loadFriendsData({ force: true });
		} catch (error) {
			console.warn('Failed to refresh friend state after websocket update:', error);
		}
	}

	private startHeartbeat(): void {
		this.stopHeartbeat();
		this.heartbeatInterval = setInterval(() => {
			this.send({ type: 'HEARTBEAT', data: {} });
			this.expectHeartbeatAck();
		}, 30000);
	}

	private expectHeartbeatAck(): void {
		this.clearHeartbeatTimeout();
		this.heartbeatTimeout = setTimeout(() => {
			this.heartbeatTimeout = null;
			const socket = this.ws;
			if (!socket || socket.readyState !== WebSocket.OPEN) return;

			// The socket looks open but the server is not answering, which
			// happens after sleep or a dropped network. Drop it and reconnect.
			console.warn('WebSocket heartbeat timed out, reconnecting');
			this.ws = null;
			this.isConnecting = false;
			this.stopHeartbeat();
			this.stopPresenceTracking();
			socket.close();
			this.scheduleReconnect();
		}, 10000);
	}

	private clearHeartbeatTimeout(): void {
		if (this.heartbeatTimeout) {
			clearTimeout(this.heartbeatTimeout);
			this.heartbeatTimeout = null;
		}
	}

	private stopHeartbeat(): void {
		if (this.heartbeatInterval) {
			clearInterval(this.heartbeatInterval);
			this.heartbeatInterval = null;
		}
		this.clearHeartbeatTimeout();
	}

	private startPresenceTracking(): void {
		if (
			typeof window === 'undefined' ||
			typeof document === 'undefined' ||
			this.isPresenceTracking
		) {
			return;
		}

		this.isPresenceTracking = true;
		this.lastActivityAt = Date.now();

		window.addEventListener('mousemove', this.activityHandler, { passive: true });
		window.addEventListener('mousedown', this.activityHandler, { passive: true });
		window.addEventListener('keydown', this.activityHandler);
		window.addEventListener('touchstart', this.activityHandler, { passive: true });
		window.addEventListener('scroll', this.activityHandler, { passive: true });
		window.addEventListener('focus', this.activityHandler);
		window.addEventListener('blur', this.windowBlurHandler);
		document.addEventListener('visibilitychange', this.visibilityHandler);

		this.handleVisibilityChange();
	}

	private stopPresenceTracking(): void {
		if (typeof window !== 'undefined') {
			window.removeEventListener('mousemove', this.activityHandler);
			window.removeEventListener('mousedown', this.activityHandler);
			window.removeEventListener('keydown', this.activityHandler);
			window.removeEventListener('touchstart', this.activityHandler);
			window.removeEventListener('scroll', this.activityHandler);
			window.removeEventListener('focus', this.activityHandler);
			window.removeEventListener('blur', this.windowBlurHandler);
		}

		if (typeof document !== 'undefined') {
			document.removeEventListener('visibilitychange', this.visibilityHandler);
		}

		if (this.idleTimeout) {
			clearTimeout(this.idleTimeout);
			this.idleTimeout = null;
		}

		this.isPresenceTracking = false;
		this.currentPresenceStatus = null;
		this.lastActivityAt = 0;
	}

	private handleUserActivity(): void {
		this.lastActivityAt = Date.now();

		if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
			this.setAutoPresence('online');
		}

		this.scheduleIdleTransition();
	}

	private handleVisibilityChange(): void {
		if (typeof document === 'undefined') return;

		if (document.visibilityState === 'visible') {
			this.handleUserActivity();
			return;
		}

		this.setAutoPresence('away');
		if (this.idleTimeout) {
			clearTimeout(this.idleTimeout);
			this.idleTimeout = null;
		}
	}

	private scheduleIdleTransition(): void {
		if (typeof document !== 'undefined' && document.visibilityState !== 'visible') {
			return;
		}

		if (this.idleTimeout) {
			clearTimeout(this.idleTimeout);
		}

		const elapsed = Date.now() - this.lastActivityAt;
		const delay = Math.max(this.idleThresholdMs - elapsed, 1000);

		this.idleTimeout = setTimeout(() => {
			const now = Date.now();
			if (now - this.lastActivityAt >= this.idleThresholdMs) {
				this.setAutoPresence('away');
				return;
			}

			this.scheduleIdleTransition();
		}, delay);
	}

	private setAutoPresence(status: 'online' | 'away' | 'offline'): void {
		if (this.currentPresenceStatus === status) {
			return;
		}

		this.currentPresenceStatus = status;
		this.updatePresence(status);
	}

	private scheduleReconnect(): void {
		if (this.intentionalClose || this.reconnectTimer) {
			return;
		}

		// Keep retrying for as long as the app is open: giving up would leave
		// the user marked offline while they keep using the app.
		const delay = Math.min(this.reconnectDelay * Math.pow(2, this.reconnectAttempts), 30000);

		console.log(`Reconnecting in ${delay}ms (attempt ${this.reconnectAttempts + 1})`);

		this.reconnectTimer = setTimeout(() => {
			this.reconnectTimer = null;
			this.reconnectAttempts++;
			this.connect();
		}, delay);
	}

	private flushMessageQueue(): void {
		while (this.messageQueue.length > 0) {
			const message = this.messageQueue.shift();
			if (message && this.ws?.readyState === WebSocket.OPEN) {
				this.ws.send(message);
			}
		}
	}

	send(message: { type: string; data: unknown }): void {
		const data = JSON.stringify(message);

		if (this.ws?.readyState === WebSocket.OPEN) {
			this.ws.send(data);
		} else {
			this.messageQueue.push(data);
		}
	}

	subscribe(channelId: string): void {
		const currentCount = this.subscriptionRefCounts.get(channelId) || 0;
		const nextCount = currentCount + 1;
		this.subscriptionRefCounts.set(channelId, nextCount);

		if (currentCount === 0) {
			this.activeSubscriptions.add(channelId);
			this.send({ type: 'SUBSCRIBE', data: { channelId } });
		}
	}

	unsubscribe(channelId: string): void {
		const currentCount = this.subscriptionRefCounts.get(channelId) || 0;
		if (currentCount <= 1) {
			this.subscriptionRefCounts.delete(channelId);
			if (this.activeSubscriptions.has(channelId)) {
				this.activeSubscriptions.delete(channelId);
				this.send({ type: 'UNSUBSCRIBE', data: { channelId } });
			}
			return;
		}

		this.subscriptionRefCounts.set(channelId, currentCount - 1);
	}

	sendTyping(channelId: string): void {
		this.send({ type: 'TYPING_START', data: { channelId } });
	}

	updatePresence(status: string): void {
		if (this.ws?.readyState !== WebSocket.OPEN) {
			return;
		}

		this.ws.send(JSON.stringify({ type: 'PRESENCE_UPDATE', data: { status } }));
	}

	on(event: string, handler: EventHandler): () => void {
		const handlers = this.eventHandlers.get(event) || [];
		handlers.push(handler);
		this.eventHandlers.set(event, handlers);

		// Return unsubscribe function
		return () => {
			const current = this.eventHandlers.get(event) || [];
			this.eventHandlers.set(
				event,
				current.filter((h) => h !== handler)
			);
		};
	}

	disconnect(): void {
		this.intentionalClose = true;
		this.isConnecting = false;
		this.reconnectAttempts = 0;
		this.connectionKey = '';
		if (this.reconnectTimer) {
			clearTimeout(this.reconnectTimer);
			this.reconnectTimer = null;
		}
		this.stopHeartbeat();
		this.stopPresenceTracking();
		clearUserPresence();
		if (this.ws) {
			const socket = this.ws;
			if (socket.readyState === WebSocket.OPEN) {
				this.updatePresence('offline');
			}
			this.ws = null;
			socket.close(1000, 'User disconnected');
		}
		this.messageQueue = [];
		this.subscriptionRefCounts.clear();
		this.activeSubscriptions.clear();
	}

	isConnected(): boolean {
		return this.ws?.readyState === WebSocket.OPEN;
	}
}

export const websocket = new WebSocketManager();
