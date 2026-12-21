import { derived, get, writable } from 'svelte/store';
import type { ChangelogRelease } from '$lib/types';

const SEEN_KEY = 'zentra_changelog_seen';

// Newest first, embedded at build time from the git history.
export const changelogReleases: ChangelogRelease[] = __CHANGELOG__;

function latestVersion(): string {
	return changelogReleases[0]?.version ?? '';
}

function loadSeenVersion(): string {
	if (typeof localStorage === 'undefined') return latestVersion();
	return localStorage.getItem(SEEN_KEY) ?? latestVersion();
}

// The newest version the user has acknowledged.
export const changelogLastSeen = writable<string>(loadSeenVersion());

// Releases published after the last acknowledged version.
export const unreadReleases = derived(changelogLastSeen, ($lastSeen) =>
	changelogReleases.filter((release) => release.version > $lastSeen)
);

export const whatsNewOpen = writable(false);

// A settings tab requested from another surface, such as the What's new popup.
export const requestedSettingsTab = writable<'versions' | null>(null);

// Badge colors for a change type in the version history.
export function changelogTypeClass(type: string): string {
	switch (type) {
		case 'feat':
			return 'bg-success/10 text-success';
		case 'fix':
			return 'bg-info/10 text-info';
		case 'perf':
			return 'bg-warning/10 text-warning';
		case 'revert':
			return 'bg-danger/10 text-danger';
		default:
			return 'bg-surface-hover text-text-muted';
	}
}

let openedThisSession = false;

// Opens the popup once per session when there is something new. With no
// stored version (fresh install or cleared storage) the newest release is
// shown, and everything before it counts as seen.
export function maybeOpenWhatsNew(): void {
	if (openedThisSession) return;
	openedThisSession = true;

	if (changelogReleases.length === 0) return;

	const hasStoredVersion =
		typeof localStorage !== 'undefined' && localStorage.getItem(SEEN_KEY) !== null;

	if (!hasStoredVersion) {
		changelogLastSeen.set(changelogReleases[1]?.version ?? '');
		whatsNewOpen.set(true);
		return;
	}

	if (get(unreadReleases).length > 0) {
		whatsNewOpen.set(true);
	}
}

export function acknowledgeChangelog(): void {
	const version = latestVersion();
	changelogLastSeen.set(version);
	if (typeof localStorage !== 'undefined') {
		localStorage.setItem(SEEN_KEY, version);
	}
}
