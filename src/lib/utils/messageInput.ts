import type { CommunityMember, CustomEmoji, Role, User } from '$lib/types';
import { searchEmojis } from '$lib/utils/emoji';

export interface MentionEntry {
	id: string;
	label: string;
	insert: string;
}

export type MentionResult =
	| (MentionEntry & { type: 'special'; user: null })
	| (MentionEntry & { type: 'role'; user: null })
	| (MentionEntry & { type: 'member'; user: User | null });

export interface EmojiResult {
	id: string;
	label: string;
	insert: string;
	imageUrl?: string;
	native?: string;
	type: 'custom' | 'native';
}

export const SPECIAL_MENTIONS: MentionEntry[] = [
	{ id: 'everyone', label: '@everyone', insert: '@everyone' },
	{ id: 'here', label: '@here', insert: '@here' }
];

export function buildMentionResults(
	query: string,
	options: {
		isDm: boolean;
		participants: User[];
		currentUserId: string | null;
		roles: Role[];
		members: CommunityMember[];
	}
): MentionResult[] {
	const q = query.toLowerCase();

	if (options.isDm) {
		return options.participants
			.filter((participant) => participant.id !== options.currentUserId)
			.filter((participant) => {
				const displayName = (participant.displayName ?? '').toLowerCase();
				const username = participant.username.toLowerCase();
				return displayName.includes(q) || username.includes(q);
			})
			.slice(0, 10)
			.map((participant) => ({
				id: participant.id,
				label: `@${participant.displayName ?? participant.username}`,
				insert: `<@${participant.id}>`,
				type: 'member' as const,
				user: participant
			}));
	}

	const specials = SPECIAL_MENTIONS.filter((entry) => entry.label.includes(q)).map((entry) => ({
		...entry,
		type: 'special' as const,
		user: null
	}));

	const roles = options.roles
		.filter((role) => role.name.toLowerCase().includes(q))
		.slice(0, 5)
		.map((role) => ({
			id: role.id,
			label: `@${role.name}`,
			insert: `<@&${role.id}>`,
			type: 'role' as const,
			user: null
		}));

	const members = options.members
		.filter((member) => {
			const name = (member.nickname ?? member.user?.displayName ?? member.user?.username ?? '').toLowerCase();
			const username = (member.user?.username ?? '').toLowerCase();
			return name.includes(q) || username.includes(q);
		})
		.slice(0, 10)
		.map((member) => ({
			id: member.userId,
			label: `@${member.nickname ?? member.user?.displayName ?? member.user?.username ?? member.userId.slice(0, 8)}`,
			insert: `<@${member.userId}>`,
			type: 'member' as const,
			user: member.user ?? null
		}));

	return [...specials, ...roles, ...members].slice(0, 12);
}

export function buildEmojiResults(query: string, customEmojis: CustomEmoji[]): EmojiResult[] {
	const q = query.toLowerCase();

	const customs = customEmojis
		.filter((emoji) => emoji.name.toLowerCase().includes(q))
		.slice(0, 8)
		.map((emoji) => ({
			id: `custom-${emoji.id}`,
			label: `:${emoji.name}:`,
			insert: `:${emoji.name}:`,
			imageUrl: emoji.imageUrl,
			type: 'custom' as const
		}));

	const natives = searchEmojis(q)
		.slice(0, 8)
		.map((emoji) => ({
			id: `native-${emoji.id}`,
			label: `:${emoji.id}:`,
			insert: emoji.native,
			native: emoji.native,
			type: 'native' as const
		}));

	return [...customs, ...natives].slice(0, 10);
}

export function resolveMentions(
	text: string,
	options: {
		isDm: boolean;
		participants: User[];
		currentUserId: string | null;
		roles: Role[];
		members: CommunityMember[];
	}
): string {
	if (!text.includes('@')) return text;

	const lookup = new Map<string, string>();
	lookup.set('@everyone', '@everyone');
	lookup.set('@here', '@here');

	if (options.isDm) {
		for (const participant of options.participants) {
			if (participant.id === options.currentUserId) continue;
			const name = participant.displayName ?? participant.username;
			if (name) lookup.set(`@${name}`, `<@${participant.id}>`);
		}
	} else {
		for (const role of options.roles) {
			lookup.set(`@${role.name}`, `<@&${role.id}>`);
		}
		for (const member of options.members) {
			const name = member.nickname ?? member.user?.displayName ?? member.user?.username;
			if (name) lookup.set(`@${name}`, `<@${member.userId}>`);
		}
	}

	const sorted = [...lookup.entries()].sort((a, b) => b[0].length - a[0].length);

	let result = text;
	for (const [label, insert] of sorted) {
		const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
		result = result.replace(new RegExp(`(?<=^|[\\s])${escaped}(?=$|[\\s.,!?;:])`, 'g'), insert);
	}
	return result;
}

export function expandCustomEmojis(text: string, emojiByName: Map<string, CustomEmoji>): string {
	return text.replace(/:([a-zA-Z0-9_+-]{2,32}):/g, (match, name: string) => {
		const emoji = emojiByName.get(name.toLowerCase());
		return emoji ? `<:${emoji.name}:${emoji.id}>` : match;
	});
}

export function formatEditableContent(
	content: string,
	options: {
		roles: Role[];
		members: CommunityMember[];
		participants: User[];
	}
): string {
	return (
		content
			// Expand custom emoji wire format <:name:UUID> back to :name:
			.replace(/<:([a-zA-Z0-9_+-]{2,32}):([0-9a-f-]{36})>/gi, (_, name: string) => `:${name}:`)
			// Expand role mention wire format <@&UUID> back to @rolename
			.replace(/<@&([0-9a-f-]{36})>/gi, (_, id: string) => {
				const role = options.roles.find((r) => r.id === id);
				return `@${role?.name ?? id.slice(0, 8)}`;
			})
			// Expand user mention wire format <@UUID> back to @name
			.replace(/<@([0-9a-f-]{36})>/gi, (_, id: string) => {
				const member = options.members.find((m) => m.userId === id);
				if (member) {
					return `@${member.nickname ?? member.user?.displayName ?? member.user?.username ?? id.slice(0, 8)}`;
				}
				const participant = options.participants.find((p) => p.id === id);
				return `@${participant?.displayName ?? participant?.username ?? id.slice(0, 8)}`;
			})
	);
}

export function findMentionTrigger(text: string): { query: string; startIndex: number } | null {
	const match = text.match(/(?:^|[\s\n])@(\w*)$/);
	if (!match) return null;
	return { query: match[1], startIndex: text.lastIndexOf('@') };
}

export function findEmojiTrigger(text: string): { query: string; startIndex: number } | null {
	const match = text.match(/(?:^|[\s\n]):([a-zA-Z0-9_+-]{2,})$/);
	if (!match) return null;
	return { query: match[1], startIndex: text.lastIndexOf(':') };
}
