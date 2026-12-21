<script lang="ts">
	import { format } from 'date-fns';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { Button, Modal } from '$lib/components/ui';
	import {
		unreadReleases,
		whatsNewOpen,
		acknowledgeChangelog,
		requestedSettingsTab,
		changelogTypeClass
	} from '$lib/stores/changelog';

	const MAX_RELEASES = 3;
	const MAX_CHANGES = 8;

	let shownReleases = $derived($unreadReleases.slice(0, MAX_RELEASES));
	let hiddenReleases = $derived(Math.max($unreadReleases.length - MAX_RELEASES, 0));

	function close() {
		whatsNewOpen.set(false);
	}

	function handleGotIt() {
		acknowledgeChangelog();
		close();
	}

	function handleViewAll() {
		acknowledgeChangelog();
		close();
		requestedSettingsTab.set('versions');
		goto(resolve('/app/settings'));
	}
</script>

<Modal isOpen={$whatsNewOpen} title="What's new" size="sm" onclose={close}>
	{#snippet children()}
		{#if shownReleases.length === 0}
			<p class="text-sm text-text-muted">You're all caught up.</p>
		{:else}
			<div class="space-y-5 max-h-[50vh] overflow-y-auto pr-1">
				{#each shownReleases as release (release.version)}
					<section>
						<div class="flex items-center gap-2 mb-2">
							<span
								class="px-2 py-0.5 rounded-full bg-primary/10 text-primary text-xs font-semibold"
							>
								v{release.version}
							</span>
							<time class="text-xs text-text-muted">
								{format(new Date(release.date), 'MMM d, yyyy')}
							</time>
						</div>
						<ul class="space-y-1.5">
							{#each release.changes.slice(0, MAX_CHANGES) as change (`${change.hash}-${change.title}`)}
								<li>
									<a
										href={change.url}
										target="_blank"
										rel="noreferrer"
										class="flex items-start gap-2 text-sm text-text-secondary hover:text-text-primary transition-colors"
									>
										<span
											class="mt-0.5 shrink-0 px-1.5 py-0.5 rounded text-[10px] font-semibold uppercase {changelogTypeClass(
												change.type
											)}"
										>
											{change.type}
										</span>
										<span class="min-w-0">{change.title}</span>
									</a>
								</li>
							{/each}
						</ul>
						{#if release.changes.length > MAX_CHANGES}
							<p class="text-xs text-text-muted mt-1.5 pl-1">
								and {release.changes.length - MAX_CHANGES} more changes
							</p>
						{/if}
					</section>
				{/each}
				{#if hiddenReleases > 0}
					<p class="text-xs text-text-muted">
						{hiddenReleases} more
						{hiddenReleases === 1 ? 'version' : 'versions'} in Settings
					</p>
				{/if}
			</div>
		{/if}
	{/snippet}
	{#snippet footer()}
		<div class="flex justify-between gap-2">
			<Button variant="ghost" onclick={handleViewAll}>View all versions</Button>
			<Button onclick={handleGotIt}>Got it</Button>
		</div>
	{/snippet}
</Modal>
