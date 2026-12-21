// User types
export interface User {
	id: string;
	username: string;
	displayName: string | null;
	avatarUrl: string | null;
	bannerUrl: string | null;
	bio: string | null;
	status: UserStatus;
	customStatus: string | null;
	createdAt: string;
}

export interface FullUser extends User {
	email: string;
	emailVerified: boolean;
	twoFactorEnabled: boolean;
	isAdmin: boolean;
	createdAt: string;
	updatedAt: string;
}

export type UserStatus = 'online' | 'away' | 'busy' | 'invisible' | 'offline';

export type RelationshipStatus =
	| 'none'
	| 'friends'
	| 'incoming_request'
	| 'outgoing_request'
	| 'blocked'
	| 'blocked_by';

export interface FriendRequest {
	user: User;
	createdAt: string;
}

export interface FriendRequestsResponse {
	incoming: FriendRequest[];
	outgoing: FriendRequest[];
}

export interface UserRelationship {
	userId: string;
	status: RelationshipStatus;
}

export type InstanceSelectorMode = 'disabled' | 'auto' | 'show';

export interface UserSettings {
	compactMode?: boolean;
	settings: Record<string, unknown> & {
		instanceSelectorMode?: InstanceSelectorMode;
		developerMode?: boolean;
	};
}

// Authentication types
export interface AuthResponse {
	user: FullUser;
	accessToken: string;
	refreshToken: string;
	expiresAt: string;
	requires2FA?: boolean;
}

export interface LoginRequest {
	login: string;
	password: string;
	totpCode?: string;
}

export interface RegisterRequest {
	username: string;
	email: string;
	password: string;
	captchaToken?: string;
}

export interface RegisterResponse {
	requiresEmailVerification: boolean;
	verificationSent: boolean;
	email: string;
	message: string;
}

// Community types
export interface Community {
	id: string;
	name: string;
	description: string | null;
	iconUrl: string | null;
	bannerUrl: string | null;
	ownerId: string;
	isPublic: boolean;
	isOpen: boolean;
	memberCount: number;
	createdAt: string;
	updatedAt: string;
}

export interface CommunityMember {
	userId: string;
	communityId: string;
	nickname: string | null;
	joinedAt: string;
	roles: Role[];
	user?: User;
}

export interface CommunityInvite {
	id: string;
	code: string;
	communityId: string;
	createdBy: string;
	maxUses: number | null;
	useCount: number;
	expiresAt: string | null;
	createdAt: string;
}

export interface CommunityBan {
	id: string;
	communityId: string;
	userId: string;
	bannedBy: string;
	reason: string | null;
	createdAt: string;
	user?: User;
	bannedByUser?: User;
}

export interface AuditLogEntry {
	id: string;
	communityId: string | null;
	actorId: string;
	action: string;
	targetType: string | null;
	targetId: string | null;
	details: Record<string, unknown> | null;
	createdAt: string;
	actor?: User;
}

// Channel types
export interface Channel {
	id: string;
	communityId: string;
	categoryId: string | null;
	name: string;
	topic: string | null;
	type: ChannelType;
	position: number;
	isNsfw: boolean;
	slowmodeSeconds: number;
	metadata: Record<string, unknown>;
	createdAt: string;
	updatedAt: string;
}

export type ChannelType = string;

// Capability flags - mirrors the backend bitmask
export const ChannelCapability = {
	Messages: 1,
	Threads: 2,
	Media: 4,
	Voice: 8,
	Video: 16,
	Embeds: 32,
	Pins: 64,
	Reactions: 128,
	Slowmode: 256,
	ReadOnly: 512,
	Topics: 1024
} as const;

// A registered channel type definition from the backend
export interface ChannelTypeDefinition {
	id: string;
	name: string;
	description: string;
	icon: string;
	capabilities: number;
	defaultMetadata: Record<string, unknown>;
	builtIn: boolean;
	pluginId: string | null;
	createdAt: string;
}

export interface ChannelCategory {
	id: string;
	communityId: string;
	name: string;
	position: number;
	createdAt: string;
}

// Voice types
export interface IceServer {
	urls: string[];
	username?: string;
	credential?: string;
}

export interface VoiceState {
	id: string;
	channelId: string;
	userId: string;
	isMuted: boolean;
	isDeafened: boolean;
	isSelfMuted: boolean;
	isSelfDeafened: boolean;
	isScreenSharing: boolean;
	isWebcamOn: boolean;
	joinedAt: string;
	user?: User;
}

export interface VoiceJoinEvent {
	channelId: string;
	userId: string;
	state: VoiceState;
	user?: User;
	participants?: VoiceState[];
}

export interface VoiceLeaveEvent {
	channelId: string;
	userId: string;
}

export interface VoiceStateUpdateEvent {
	channelId: string;
	userId: string;
	state: VoiceState;
}

export interface VoiceSignalEvent {
	channelId: string;
	fromUserId: string;
	targetUserId: string;
	signalType: 'offer' | 'answer' | 'ice-candidate';
	signal: unknown;
}

// Message types
export interface Message {
	id: string;
	channelId: string;
	authorId: string;
	content: string | null;
	replyToId: string | null;
	isEdited: boolean;
	isPinned: boolean;
	reactions: Reaction[];
	author: User;
	attachments: Attachment[];
	linkPreviews?: LinkPreview[];
	replyTo?: Message;
	createdAt: string;
	updatedAt: string;
}

export interface Reaction {
	emoji: string;
	count: number;
	reacted: boolean;
}

export interface Attachment {
	id: string;
	filename: string;
	contentType: string | null;
	size: number;
	url: string;
	thumbnailUrl?: string;
	width?: number;
	height?: number;
}

export interface LinkPreview {
	url: string;
	title?: string;
	description?: string;
	siteName?: string;
	imageUrl?: string;
	faviconUrl?: string;
}

export interface SendMessageRequest {
	content: string;
	replyToId?: string;
	attachments?: string[];
}

export interface Webhook {
	id: string;
	channelId: string;
	communityId: string;
	createdBy: string;
	name: string;
	avatarUrl?: string;
	providerHint?: string;
	tokenPreview: string;
	isActive: boolean;
	lastUsedAt?: string;
	createdAt: string;
	updatedAt: string;
}

export interface CreateWebhookRequest {
	name?: string;
	avatarUrl?: string;
	providerHint?: string;
}

export interface UpdateWebhookRequest {
	name?: string;
	avatarUrl?: string;
	providerHint?: string;
	channelId?: string;
	isActive?: boolean;
}

export interface WebhookSecretResponse {
	webhook: Webhook;
	token: string;
	url: string;
}

// Role and Permission types
export interface Role {
	id: string;
	communityId: string;
	name: string;
	color: string | null;
	position: number;
	permissions: number;
	isDefault: boolean;
	createdAt: string;
}

export interface PermissionOverwrite {
	targetType: 'role' | 'member';
	targetId: string;
	allow: number;
	deny: number;
}

export interface ChannelPermission {
	id: string;
	channelId: string;
	targetType: 'role' | 'member';
	targetId: string;
	allowPermissions: number;
	denyPermissions: number;
}

// Instance management
export interface Instance {
	id: string;
	url: string;
	name: string;
	iconUrl?: string;
	isOnline: boolean;
	lastChecked: string;
}

export interface InstanceAuth {
	instanceId: string;
	accessToken: string;
	refreshToken: string;
	expiresAt: string;
	user: FullUser;
}

// API response types
export interface ApiResponse<T> {
	data: T;
}

export interface PaginatedResponse<T> {
	data: T[];
	total: number;
	page: number;
	pageSize: number;
	totalPages: number;
}

export interface ApiError {
	error: string;
	code: string;
	details?: Record<string, string[] | string>;
}

// WebSocket event types
export type WebSocketEventType =
	| 'READY'
	| 'MESSAGE_CREATE'
	| 'MESSAGE_UPDATE'
	| 'MESSAGE_DELETE'
	| 'DM_MESSAGE_CREATE'
	| 'DM_MESSAGE_UPDATE'
	| 'DM_MESSAGE_DELETE'
	| 'DM_REACTION_ADD'
	| 'DM_REACTION_REMOVE'
	| 'TYPING_START'
	| 'PRESENCE_UPDATE'
	| 'CHANNEL_CREATE'
	| 'CHANNEL_UPDATE'
	| 'CHANNEL_DELETE'
	| 'COMMUNITY_UPDATE'
	| 'USER_UPDATE'
	| 'MEMBER_JOIN'
	| 'MEMBER_LEAVE'
	| 'REACTION_ADD'
	| 'REACTION_REMOVE'
	| 'NOTIFICATION'
	| 'NOTIFICATION_READ'
	| 'HEARTBEAT_ACK'
	| 'FRIEND_STATE_UPDATE'
	| 'VOICE_JOIN'
	| 'VOICE_LEAVE'
	| 'VOICE_STATE_UPDATE'
	| 'VOICE_SIGNAL'
	| 'VOICE_ERROR';

export interface WebSocketEvent<T = unknown> {
	type: WebSocketEventType;
	data: T;
}

export interface ReadyEvent {
	user: FullUser;
	sessionId: string;
}

export interface TypingEvent {
	channelId: string;
	userId: string;
	user: User;
}

export interface PresenceEvent {
	userId: string;
	status: UserStatus;
	customStatus?: string;
}

export interface FriendStateEvent {
	affectedUserIds: string[];
}

export interface ToastMessage {
	id: string;
	type: 'success' | 'error' | 'warning' | 'info';
	message: string;
	duration?: number;
}

// Direct Message types

export interface DMConversation {
	id: string;
	participants: User[];
	lastMessage?: Message;
	unreadCount: number;
	createdAt: string;
	updatedAt: string;
}

// Notification types

export type NotificationType =
	| 'mention_user'
	| 'mention_role'
	| 'mention_everyone'
	| 'mention_here'
	| 'reply'
	| 'dm_message';

export interface Notification {
	id: string;
	userId: string;
	type: NotificationType;
	title: string;
	body: string | null;
	communityId: string | null;
	channelId: string | null;
	messageId: string | null;
	actorId: string | null;
	metadata: Record<string, unknown>;
	isRead: boolean;
	createdAt: string;
	actor?: User | null;
}

export type MentionType = 'user' | 'role' | 'everyone' | 'here';

export interface ParsedMention {
	type: MentionType;
	userId?: string;
	roleId?: string;
}

// Custom emoji types

export interface CustomEmoji {
	id: string;
	communityId: string;
	name: string;
	imageUrl: string;
	uploaderId: string;
	animated: boolean;
	createdAt: string;
	updatedAt: string;
}

export interface CustomEmojiWithCommunity extends CustomEmoji {
	communityName: string;
}

// Plugin types

// What a plugin is allowed to do - matches backend bitmask exactly
export const PluginPermission = {
	ReadMessages: 1 << 0,
	SendMessages: 1 << 1,
	ManageMessages: 1 << 2,
	ReadMembers: 1 << 3,
	ManageMembers: 1 << 4,
	ReadChannels: 1 << 5,
	ManageChannels: 1 << 6,
	AddChannelTypes: 1 << 7,
	AddCommands: 1 << 8,
	ServerInfo: 1 << 9,
	Webhooks: 1 << 10,
	ReactToMessages: 1 << 11
} as const;

// Human-readable labels for each permission
export const PluginPermissionLabels: Record<
	number,
	{ label: string; description: string; risky: boolean }
> = {
	[PluginPermission.ReadMessages]: {
		label: 'Read Messages',
		description: 'Can read messages in channels',
		risky: false
	},
	[PluginPermission.SendMessages]: {
		label: 'Send Messages',
		description: 'Can send messages on behalf of the plugin',
		risky: false
	},
	[PluginPermission.ManageMessages]: {
		label: 'Manage Messages',
		description: 'Can delete or edit messages',
		risky: true
	},
	[PluginPermission.ReadMembers]: {
		label: 'Read Members',
		description: 'Can see member list and profiles',
		risky: false
	},
	[PluginPermission.ManageMembers]: {
		label: 'Manage Members',
		description: 'Can kick or ban members',
		risky: true
	},
	[PluginPermission.ReadChannels]: {
		label: 'Read Channels',
		description: 'Can see channel list and info',
		risky: false
	},
	[PluginPermission.ManageChannels]: {
		label: 'Manage Channels',
		description: 'Can create, edit, or delete channels',
		risky: true
	},
	[PluginPermission.AddChannelTypes]: {
		label: 'Custom Channel Types',
		description: 'Can register its own channel types',
		risky: false
	},
	[PluginPermission.AddCommands]: {
		label: 'Commands',
		description: 'Can register slash commands',
		risky: false
	},
	[PluginPermission.ServerInfo]: {
		label: 'Server Info',
		description: 'Can read community metadata',
		risky: false
	},
	[PluginPermission.Webhooks]: {
		label: 'Webhooks',
		description: 'Can create and use webhooks',
		risky: true
	},
	[PluginPermission.ReactToMessages]: {
		label: 'React to Messages',
		description: 'Can add emoji reactions',
		risky: false
	}
};

export interface ArgDef {
	name: string;
	type: string;
	required: boolean;
	description?: string;
}

export interface CommandDef {
	name: string;
	description: string;
	args?: ArgDef[];
	permissions?: number;
}

export interface ChannelTypeDef {
	id: string;
	name: string;
	description: string;
	icon: string;
	viewFrame?: string;
}

export interface EventTrigger {
	event: string;
	filter?: string;
}

export interface PluginManifest {
	channelTypes?: ChannelTypeDef[] | string[];
	commands?: CommandDef[] | string[];
	triggers?: EventTrigger[] | string[];
	hooks?: string[];
	frontendBundle?: string;
	wasmModule?: string;
}

export interface Plugin {
	id: string;
	slug: string;
	name: string;
	description: string;
	author: string;
	version: string;
	homepageUrl?: string;
	sourceUrl?: string;
	iconUrl?: string;
	requestedPermissions: number;
	manifest: PluginManifest;
	source: string;
	isVerified: boolean;
	createdAt: string;
	updatedAt: string;
}

export interface CommunityPlugin {
	id: string;
	communityId: string;
	pluginId: string;
	enabled: boolean;
	grantedPermissions: number;
	config: Record<string, unknown>;
	installedBy: string;
	installedAt: string;
	updatedAt: string;
	plugin?: Plugin;
}

export interface PluginSource {
	id: string;
	communityId: string;
	name: string;
	url: string;
	enabled: boolean;
	addedBy: string;
	createdAt: string;
}

export interface PluginAuditEntry {
	id: string;
	communityId: string;
	pluginId: string;
	actorId: string;
	action: string;
	details: Record<string, unknown>;
	createdAt: string;
}

// Admin types
export interface AdminUser {
	id: string;
	username: string;
	avatarUrl: string | null;
	createdAt: string;
}

export interface AdminUserListItem {
	id: string;
	username: string;
	displayName: string | null;
	avatarUrl: string | null;
	email: string;
	emailVerified: boolean;
	status: UserStatus;
	isAdmin: boolean;
	createdAt: string;
	lastSeenAt: string | null;
	deletedAt: string | null;
}

export interface AdminUserDetail {
	id: string;
	username: string;
	email: string;
	displayName: string | null;
	avatarUrl: string | null;
	bio: string | null;
	status: UserStatus;
	customStatus: string | null;
	emailVerified: boolean;
	twoFactorEnabled: boolean;
	isAdmin: boolean;
	createdAt: string;
	updatedAt: string;
	lastSeenAt: string | null;
	deletedAt: string | null;
}

export interface AdminUpdateUserRequest {
	username?: string;
	displayName?: string | null;
	bio?: string | null;
	email?: string;
	emailVerified?: boolean;
	customStatus?: string | null;
}

export interface AdminAuditActor {
	id: string;
	username: string;
	displayName?: string | null;
	avatarUrl?: string | null;
}

export interface AdminAuditLogEntry {
	id: string;
	communityId?: string | null;
	communityName?: string | null;
	actorId: string;
	actor?: AdminAuditActor | null;
	action: string;
	targetType?: string | null;
	targetId?: string | null;
	details?: Record<string, unknown> | string | null;
	createdAt: string;
}

export interface AdminPluginAuditLogEntry {
	id: string;
	communityId: string;
	communityName: string;
	pluginId: string;
	pluginName: string;
	pluginSlug: string;
	actorId: string;
	actor?: AdminAuditActor | null;
	action: string;
	details?: Record<string, unknown> | string | null;
	createdAt: string;
}

export interface AuditFilterOption {
	id: string;
	name: string;
}

export interface AuditLogFilters {
	actions: string[];
	communities: AuditFilterOption[];
}

export interface AdminPlugin extends Plugin {
	installCount: number;
}

export interface AdminPluginInstallation {
	id: string;
	communityId: string;
	communityName: string;
	pluginId: string;
	pluginName: string;
	pluginSlug: string;
	enabled: boolean;
	grantedPermissions: number;
	installedBy: string;
	installedAt: string;
	updatedAt: string;
}

export interface AdminPluginSource {
	id: string;
	communityId: string;
	communityName: string;
	name: string;
	url: string;
	enabled: boolean;
	addedBy: string;
	createdAt: string;
}

export type AdminSettingType = 'bool' | 'int' | 'string' | 'text' | 'select';

export interface AdminSetting {
	key: string;
	category: string;
	label: string;
	description: string;
	type: AdminSettingType;
	value: unknown;
	defaultValue: unknown;
	editable: boolean;
	sensitive: boolean;
	options?: string[];
	min?: number;
	max?: number;
	unit?: string;
	overridden: boolean;
}

export interface InstancePublicInfo {
	name: string;
	description: string;
	version: string;
	registrationEnabled: boolean;
	captchaEnabled: boolean;
	emailVerificationRequired: boolean;
}

export interface DataPoint {
	date: string;
	count: number;
}

export interface DashboardStats {
	totalUsers: number;
	totalMessages: number;
	totalCommunities: number;
	usersOverTime: DataPoint[];
	messagesOverTime: DataPoint[];
	communitiesOverTime: DataPoint[];
}

export interface CommunityStat {
	id: string;
	name: string;
	memberCount: number;
	messageCount: number;
	createdAt: string;
}

export interface HourlyStat {
	hour: string;
	count: number;
}

export interface DailyStat {
	day: string;
	count: number;
}

export interface AnalyticsStats {
	totalUsers: number;
	totalMessages: number;
	totalCommunities: number;
	totalChannels: number;
	onlineUsers: number;
	messagesToday: number;
	newUsersToday: number;
	activeUsers7d: number;
	newUsers7d: number;
	newUsers30d: number;
	messages7d: number;
	messages30d: number;
	avgMessagesPerUser: number;
	avgMembersPerCommunity: number;
	userGrowthRate: number;
	messageGrowthRate: number;
	communityGrowthRate: number;
	usersOverTime: DataPoint[];
	messagesOverTime: DataPoint[];
	communitiesOverTime: DataPoint[];
	activeUsersOverTime: DataPoint[];
	topCommunities: CommunityStat[];
	activeHours: HourlyStat[];
	activeWeekdays: DailyStat[];
}

// Server management types
export interface ServiceStatus {
	status: 'connected' | 'disconnected' | 'error';
	latency?: string;
	error?: string;
}

export interface ServerInfo {
	version: string;
	goVersion: string;
	os: string;
	arch: string;
	cpuCount: number;
	goRoutines: number;
	uptime: number;
	startTime: string;
	database: ServiceStatus;
	redis: ServiceStatus;
	updateMethod: string;
}

export interface ServerConfig {
	registrationOpen: boolean;
	captchaEnabled: boolean;
	emailVerificationRequired: boolean;
	maintenanceMode: boolean;
	maintenanceMessage?: string;
}

export interface UpdateServerConfigRequest {
	maintenanceEnabled?: boolean;
	maintenanceMessage?: string;
}

export type ServerUpdateTarget = 'backend' | 'frontend' | 'all';

export type ServerUpdateStatusEnum = 'pending' | 'running' | 'completed' | 'failed';

export interface ServerUpdateStatus {
	id: string;
	target: ServerUpdateTarget;
	status: ServerUpdateStatusEnum;
	message: string;
	output?: string;
	startedAt: string;
	finishedAt?: string;
}

// Changelog types
export interface ChangelogChange {
	type: string;
	title: string;
	hash: string;
	url: string;
}

export interface ChangelogRelease {
	version: string;
	date: string;
	changes: ChangelogChange[];
}

// Public GitHub stats used on the landing page
export interface GithubContributor {
	login: string;
	avatar_url: string;
	html_url: string;
	contributions: number;
}

export interface GithubStats {
	stars: number;
	forks: number;
	contributors: GithubContributor[];
	updatedAt?: string;
}
