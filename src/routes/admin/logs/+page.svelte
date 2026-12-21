<script lang="ts">
	import { onMount } from 'svelte';
	import {
		ScrollText,
		Search,
		RefreshCw,
		ChevronLeft,
		ChevronRight,
		ChevronDown,
		User,
		Puzzle
	} from 'lucide-svelte';
	import { api } from '$lib/api';
	import { showToast } from '$lib/stores/ui';
	import Button from '$lib/components/ui/Button.svelte';
	import type {
		AdminAuditLogEntry,
		AdminPluginAuditLogEntry,
		AuditLogFilters
	} from '$lib/types';

	type Tab = 'server' | 'plugin';

	let tab = $state<Tab>('server');

	// Server activity
	let serverEntries = $state<AdminAuditLogEntry[]>([]);
	let serverTotal = $state(0);
	let serverPage = $state(1);
	let serverPageSize = $state(25);
	let serverLoading = $state(true);
	let actionFilter = $state('');
	let communityFilter = $state('');
	let serverSearch = $state('');
	let filters = $state<AuditLogFilters>({ actions: [], communities: [] });
	let serverSearchTimeout: ReturnType<typeof setTimeout> | null = null;

	// Plugin activity
	let pluginEntries = $state<AdminPluginAuditLogEntry[]>([]);
	let pluginTotal = $state(0);
	let pluginPage = $state(1);
	let pluginPageSize = $state(25);
	let pluginLoading = $state(false);
	let pluginSearch = $state('');
	let pluginLoaded = $state(false);
	let pluginSearchTimeout: ReturnType<typeof setTimeout> | null = null;

	let expanded = $state<Record<string, boolean>>({});

	onMount(() => {
		loadServerLog();
		loadFilters();
	});

	async function loadServerLog() {
		serverLoading = true;
		try {
			const result = await api.listAdminAuditLogs(serverPage, serverPageSize, {
				action: actionFilter,
				communityId: communityFilter,
				q: serverSearch
			});
			serverEntries = result.data;
			serverTotal = result.total;
		} catch (e) {
			showToast('error', 'Failed to load audit log');
			console.error(e);
		} finally {
			serverLoading = false;
		}
	}

	async function loadFilters() {
		try {
			filters = await api.getAdminAuditLogFilters();
		} catch (e) {
			console.error('Failed to load audit log filters', e);
		}
	}

	async function loadPluginLog() {
		pluginLoading = true;
		try {
			const result = await api.listAdminPluginAuditLogs(pluginPage, pluginPageSize, {
				q: pluginSearch
			});
			pluginEntries = result.data;
			pluginTotal = result.total;
			pluginLoaded = true;
		} catch (e) {
			showToast('error', 'Failed to load plugin audit log');
			console.error(e);
		} finally {
			pluginLoading = false;
		}
	}

	function switchTab(next: Tab) {
		tab = next;
		if (next === 'plugin' && !pluginLoaded) {
			loadPluginLog();
		}
	}

	function onServerSearchInput() {
		if (serverSearchTimeout) clearTimeout(serverSearchTimeout);
		serverSearchTimeout = setTimeout(() => {
			serverPage = 1;
			loadServerLog();
		}, 300);
	}

	function onPluginSearchInput() {
		if (pluginSearchTimeout) clearTimeout(pluginSearchTimeout);
		pluginSearchTimeout = setTimeout(() => {
			pluginPage = 1;
			loadPluginLog();
		}, 300);
	}

	function onServerFilterChange() {
		serverPage = 1;
		loadServerLog();
	}

	function toggleDetails(id: string) {
		expanded = { ...expanded, [id]: !expanded[id] };
	}

	function parseDetails(details: unknown): Record<string, unknown> | null {
		if (!details) return null;
		if (typeof details === 'object') return details as Record<string, unknown>;
		if (typeof details === 'string') {
			try {
				return JSON.parse(details);
			} catch {
				return null;
			}
		}
		return null;
	}

	function formatDetails(details: unknown): string {
		const parsed = parseDetails(details);
		if (!parsed) return typeof details === 'string' ? details : '';
		return JSON.stringify(parsed, null, 2);
	}

	function hasDetails(details: unknown): boolean {
		return formatDetails(details) !== '';
	}

	function formatDateTime(dateStr: string): string {
		return new Date(dateStr).toLocaleString('en-US', {
			year: 'numeric',
			month: 'short',
			day: 'numeric',
			hour: '2-digit',
			minute: '2-digit'
		});
	}

	function formatRelativeTime(dateStr: string): string {
		const diffMs = Date.now() - new Date(dateStr).getTime();
		const diffMin = Math.floor(diffMs / 60000);
		const diffHr = Math.floor(diffMin / 60);
		const diffDay = Math.floor(diffHr / 24);

		if (diffDay > 30) return new Date(dateStr).toLocaleDateString();
		if (diffDay > 0) return `${diffDay}d ago`;
		if (diffHr > 0) return `${diffHr}h ago`;
		if (diffMin > 0) return `${diffMin}m ago`;
		return 'just now';
	}

	function shortId(id?: string | null): string {
		if (!id) return '-';
		return id.slice(0, 8);
	}

	function pageCount(total: number, size: number): number {
		return Math.max(1, Math.ceil(total / size));
	}
</script>

{#snippet pagination(
	pageNum: number,
	totalCount: number,
	size: number,
	onPrev: () => void,
	onNext: () => void
)}
	{#if totalCount > size}
		<div class="flex items-center justify-between mt-4 px-1">
			<p class="text-sm text-text-muted">
				Showing {(pageNum - 1) * size + 1}-{Math.min(pageNum * size, totalCount)} of {totalCount}
			</p>
			<div class="flex items-center gap-2">
				<Button variant="ghost" size="sm" disabled={pageNum <= 1} onclick={onPrev}>
					<ChevronLeft size={16} />
					Previous
				</Button>
				<span class="text-sm text-text-muted px-2">
					Page {pageNum} of {pageCount(totalCount, size)}
				</span>
				<Button
					variant="ghost"
					size="sm"
					disabled={pageNum >= pageCount(totalCount, size)}
					onclick={onNext}
				>
					Next
					<ChevronRight size={16} />
				</Button>
			</div>
		</div>
	{/if}
{/snippet}

<div class="p-8 max-w-[1600px] mx-auto">
	<div class="flex items-center justify-between mb-6">
		<div>
			<h1 class="text-2xl font-bold text-text-primary">Audit Log</h1>
			<p class="text-sm text-text-muted mt-1">
				Every recorded action on this instance, newest first
			</p>
		</div>
		<Button
			variant="secondary"
			size="sm"
			onclick={() => (tab === 'server' ? loadServerLog() : loadPluginLog())}
		>
			<RefreshCw size={14} />
			Refresh
		</Button>
	</div>

	<div class="flex gap-1 mb-6 border-b border-border">
		<button
			onclick={() => switchTab('server')}
			class="flex items-center gap-2 px-4 py-2.5 text-sm font-medium border-b-2 -mb-px transition-colors
				{tab === 'server'
					? 'border-primary text-primary'
					: 'border-transparent text-text-muted hover:text-text-primary'}"
		>
			<ScrollText size={16} />
			Server Activity
		</button>
		<button
			onclick={() => switchTab('plugin')}
			class="flex items-center gap-2 px-4 py-2.5 text-sm font-medium border-b-2 -mb-px transition-colors
				{tab === 'plugin'
					? 'border-primary text-primary'
					: 'border-transparent text-text-muted hover:text-text-primary'}"
		>
			<Puzzle size={16} />
			Plugin Activity
		</button>
	</div>

	{#if tab === 'server'}
		<div class="flex flex-wrap items-center gap-3 mb-4">
			<div class="relative flex-1 min-w-56 max-w-md">
				<Search
					size={16}
					class="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted pointer-events-none"
				/>
				<input
					type="text"
					placeholder="Search action, actor, or community..."
					bind:value={serverSearch}
					oninput={onServerSearchInput}
					class="w-full bg-background border border-border rounded-lg pl-10 pr-4 py-2.5 text-sm text-text-primary placeholder:text-text-muted focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent transition-all"
				/>
			</div>

			<select
				bind:value={actionFilter}
				onchange={onServerFilterChange}
				class="bg-background border border-border rounded-lg px-3 py-2.5 text-sm text-text-primary focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent transition-all"
			>
				<option value="">All actions</option>
				{#each filters.actions as action (action)}
					<option value={action}>{action}</option>
				{/each}
			</select>

			<select
				bind:value={communityFilter}
				onchange={onServerFilterChange}
				class="bg-background border border-border rounded-lg px-3 py-2.5 text-sm text-text-primary focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent transition-all"
			>
				<option value="">All communities</option>
				{#each filters.communities as community (community.id)}
					<option value={community.id}>{community.name}</option>
				{/each}
			</select>
		</div>

		<div class="bg-surface border border-border rounded-xl overflow-hidden">
			{#if serverLoading}
				<div class="flex items-center justify-center py-32">
					<div
						class="w-8 h-8 border-2 border-primary border-t-transparent rounded-full animate-spin"
					></div>
				</div>
			{:else}
				<div class="overflow-x-auto">
					<table class="w-full">
						<thead>
							<tr class="border-b border-border">
								<th
									class="text-left text-xs font-medium text-text-muted uppercase tracking-wider px-6 py-4 w-44"
								>
									Time
								</th>
								<th
									class="text-left text-xs font-medium text-text-muted uppercase tracking-wider px-6 py-4"
								>
									Actor
								</th>
								<th
									class="text-left text-xs font-medium text-text-muted uppercase tracking-wider px-6 py-4"
								>
									Action
								</th>
								<th
									class="text-left text-xs font-medium text-text-muted uppercase tracking-wider px-6 py-4"
								>
									Scope
								</th>
								<th
									class="text-left text-xs font-medium text-text-muted uppercase tracking-wider px-6 py-4"
								>
									Target
								</th>
								<th
									class="text-right text-xs font-medium text-text-muted uppercase tracking-wider px-6 py-4 w-24"
								>
									Details
								</th>
							</tr>
						</thead>
						<tbody class="divide-y divide-border">
							{#each serverEntries as entry (entry.id)}
								<tr class="hover:bg-surface-hover/50 transition-colors align-top">
									<td class="px-6 py-4">
										<p class="text-sm text-text-secondary whitespace-nowrap">
											{formatDateTime(entry.createdAt)}
										</p>
										<p class="text-xs text-text-muted mt-0.5">
											{formatRelativeTime(entry.createdAt)}
										</p>
									</td>
									<td class="px-6 py-4">
										<div class="flex items-center gap-2.5">
											{#if entry.actor?.avatarUrl}
												<img
													src={entry.actor.avatarUrl}
													alt=""
													class="w-7 h-7 rounded-full object-cover shrink-0"
												/>
											{:else}
												<div
													class="w-7 h-7 rounded-full bg-surface-hover flex items-center justify-center shrink-0"
												>
													<User size={13} class="text-text-muted" />
												</div>
											{/if}
											<div class="min-w-0">
												<p class="text-sm text-text-primary truncate">
													{entry.actor?.displayName || entry.actor?.username || 'Unknown'}
												</p>
												{#if entry.actor?.username}
													<p class="text-xs text-text-muted">@{entry.actor.username}</p>
												{/if}
											</div>
										</div>
									</td>
									<td class="px-6 py-4">
										<span
											class="text-xs font-mono px-1.5 py-0.5 rounded bg-surface-hover text-text-secondary whitespace-nowrap"
										>
											{entry.action}
										</span>
									</td>
									<td class="px-6 py-4">
										{#if entry.communityName}
											<span class="text-sm text-text-secondary">{entry.communityName}</span>
										{:else}
											<span class="text-sm text-text-muted italic">Instance</span>
										{/if}
									</td>
									<td class="px-6 py-4">
										{#if entry.targetType}
											<p class="text-sm text-text-secondary">{entry.targetType}</p>
											<p class="text-xs text-text-muted font-mono">
												{shortId(entry.targetId)}
											</p>
										{:else}
											<span class="text-sm text-text-muted">-</span>
										{/if}
									</td>
									<td class="px-6 py-4 text-right">
										{#if hasDetails(entry.details)}
											<button
												onclick={() => toggleDetails(entry.id)}
												class="inline-flex items-center gap-1 text-xs text-text-muted hover:text-text-primary transition-colors"
											>
												<ChevronDown
													size={13}
													class="transition-transform {expanded[entry.id]
														? 'rotate-180'
														: ''}"
												/>
												{expanded[entry.id] ? 'Hide' : 'Show'}
											</button>
										{:else}
											<span class="text-xs text-text-muted">-</span>
										{/if}
									</td>
								</tr>
								{#if expanded[entry.id] && hasDetails(entry.details)}
									<tr class="bg-background/40">
										<td colspan="6" class="px-6 py-3">
											<pre
												class="p-3 bg-background rounded-lg text-xs text-text-muted font-mono overflow-x-auto whitespace-pre-wrap">{formatDetails(
													entry.details
												)}</pre>
										</td>
									</tr>
								{/if}
							{/each}

							{#if serverEntries.length === 0}
								<tr>
									<td colspan="6" class="px-6 py-16 text-center text-text-muted">
										<ScrollText size={32} class="mx-auto mb-3 opacity-50" />
										<p class="font-medium">No audit entries</p>
										<p class="text-sm mt-1">
											{serverSearch || actionFilter || communityFilter
												? 'Try clearing the filters'
												: 'Actions taken on this instance will appear here'}
										</p>
									</td>
								</tr>
							{/if}
						</tbody>
					</table>
				</div>
			{/if}
		</div>

		{@render pagination(
			serverPage,
			serverTotal,
			serverPageSize,
			() => {
				if (serverPage > 1) {
					serverPage--;
					loadServerLog();
				}
			},
			() => {
				if (serverPage < pageCount(serverTotal, serverPageSize)) {
					serverPage++;
					loadServerLog();
				}
			}
		)}
	{:else}
		<div class="flex flex-wrap items-center gap-3 mb-4">
			<div class="relative flex-1 min-w-56 max-w-md">
				<Search
					size={16}
					class="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted pointer-events-none"
				/>
				<input
					type="text"
					placeholder="Search plugin, action, community, or actor..."
					bind:value={pluginSearch}
					oninput={onPluginSearchInput}
					class="w-full bg-background border border-border rounded-lg pl-10 pr-4 py-2.5 text-sm text-text-primary placeholder:text-text-muted focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent transition-all"
				/>
			</div>
		</div>

		<div class="bg-surface border border-border rounded-xl overflow-hidden">
			{#if pluginLoading}
				<div class="flex items-center justify-center py-32">
					<div
						class="w-8 h-8 border-2 border-primary border-t-transparent rounded-full animate-spin"
					></div>
				</div>
			{:else}
				<div class="overflow-x-auto">
					<table class="w-full">
						<thead>
							<tr class="border-b border-border">
								<th
									class="text-left text-xs font-medium text-text-muted uppercase tracking-wider px-6 py-4 w-44"
								>
									Time
								</th>
								<th
									class="text-left text-xs font-medium text-text-muted uppercase tracking-wider px-6 py-4"
								>
									Actor
								</th>
								<th
									class="text-left text-xs font-medium text-text-muted uppercase tracking-wider px-6 py-4"
								>
									Action
								</th>
								<th
									class="text-left text-xs font-medium text-text-muted uppercase tracking-wider px-6 py-4"
								>
									Plugin
								</th>
								<th
									class="text-left text-xs font-medium text-text-muted uppercase tracking-wider px-6 py-4"
								>
									Community
								</th>
								<th
									class="text-right text-xs font-medium text-text-muted uppercase tracking-wider px-6 py-4 w-24"
								>
									Details
								</th>
							</tr>
						</thead>
						<tbody class="divide-y divide-border">
							{#each pluginEntries as entry (entry.id)}
								<tr class="hover:bg-surface-hover/50 transition-colors align-top">
									<td class="px-6 py-4">
										<p class="text-sm text-text-secondary whitespace-nowrap">
											{formatDateTime(entry.createdAt)}
										</p>
										<p class="text-xs text-text-muted mt-0.5">
											{formatRelativeTime(entry.createdAt)}
										</p>
									</td>
									<td class="px-6 py-4">
										<div class="flex items-center gap-2.5">
											{#if entry.actor?.avatarUrl}
												<img
													src={entry.actor.avatarUrl}
													alt=""
													class="w-7 h-7 rounded-full object-cover shrink-0"
												/>
											{:else}
												<div
													class="w-7 h-7 rounded-full bg-surface-hover flex items-center justify-center shrink-0"
												>
													<User size={13} class="text-text-muted" />
												</div>
											{/if}
											<div class="min-w-0">
												<p class="text-sm text-text-primary truncate">
													{entry.actor?.displayName || entry.actor?.username || 'Unknown'}
												</p>
												{#if entry.actor?.username}
													<p class="text-xs text-text-muted">@{entry.actor.username}</p>
												{/if}
											</div>
										</div>
									</td>
									<td class="px-6 py-4">
										<span
											class="text-xs font-mono px-1.5 py-0.5 rounded bg-surface-hover text-text-secondary whitespace-nowrap"
										>
											{entry.action}
										</span>
									</td>
									<td class="px-6 py-4">
										<p class="text-sm text-text-secondary">{entry.pluginName}</p>
										<p class="text-xs text-text-muted">{entry.pluginSlug}</p>
									</td>
									<td class="px-6 py-4">
										<span class="text-sm text-text-secondary">{entry.communityName}</span>
									</td>
									<td class="px-6 py-4 text-right">
										{#if hasDetails(entry.details)}
											<button
												onclick={() => toggleDetails(entry.id)}
												class="inline-flex items-center gap-1 text-xs text-text-muted hover:text-text-primary transition-colors"
											>
												<ChevronDown
													size={13}
													class="transition-transform {expanded[entry.id]
														? 'rotate-180'
														: ''}"
												/>
												{expanded[entry.id] ? 'Hide' : 'Show'}
											</button>
										{:else}
											<span class="text-xs text-text-muted">-</span>
										{/if}
									</td>
								</tr>
								{#if expanded[entry.id] && hasDetails(entry.details)}
									<tr class="bg-background/40">
										<td colspan="6" class="px-6 py-3">
											<pre
												class="p-3 bg-background rounded-lg text-xs text-text-muted font-mono overflow-x-auto whitespace-pre-wrap">{formatDetails(
													entry.details
												)}</pre>
										</td>
									</tr>
								{/if}
							{/each}

							{#if pluginEntries.length === 0}
								<tr>
									<td colspan="6" class="px-6 py-16 text-center text-text-muted">
										<Puzzle size={32} class="mx-auto mb-3 opacity-50" />
										<p class="font-medium">No plugin activity</p>
										<p class="text-sm mt-1">
											Installs, permission changes, and toggles will appear here
										</p>
									</td>
								</tr>
							{/if}
						</tbody>
					</table>
				</div>
			{/if}
		</div>

		{@render pagination(
			pluginPage,
			pluginTotal,
			pluginPageSize,
			() => {
				if (pluginPage > 1) {
					pluginPage--;
					loadPluginLog();
				}
			},
			() => {
				if (pluginPage < pageCount(pluginTotal, pluginPageSize)) {
					pluginPage++;
					loadPluginLog();
				}
			}
		)}
	{/if}
</div>
