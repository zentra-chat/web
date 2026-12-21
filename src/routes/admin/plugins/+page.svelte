<script lang="ts">
	import { onMount } from 'svelte';
	import {
		Puzzle,
		Search,
		RefreshCw,
		BadgeCheck,
		BadgeX,
		Trash2,
		Link2,
		ChevronLeft,
		ChevronRight,
		Download,
		Package,
		ExternalLink
	} from 'lucide-svelte';
	import { api } from '$lib/api';
	import { showToast } from '$lib/stores/ui';
	import Button from '$lib/components/ui/Button.svelte';
	import type {
		AdminPlugin,
		AdminPluginInstallation,
		AdminPluginSource
	} from '$lib/types';

	type Tab = 'catalog' | 'installations' | 'sources';

	let tab = $state<Tab>('catalog');

	// Catalog
	let plugins = $state<AdminPlugin[]>([]);
	let catalogLoading = $state(true);
	let catalogSearch = $state('');
	let updatingPluginId = $state<string | null>(null);
	let catalogSearchTimeout: ReturnType<typeof setTimeout> | null = null;

	// Installations
	let installations = $state<AdminPluginInstallation[]>([]);
	let installationsTotal = $state(0);
	let installationsPage = $state(1);
	const installationsPageSize = 20;
	let installationsLoading = $state(false);
	let installationsLoaded = $state(false);
	let enabledFilter = $state('');
	let updatingInstallationId = $state<string | null>(null);
	let removingInstallationId = $state<string | null>(null);

	// Sources
	let sources = $state<AdminPluginSource[]>([]);
	let sourcesLoading = $state(false);
	let sourcesLoaded = $state(false);
	let newSourceUrl = $state('');
	let syncingSource = $state(false);
	let removingSourceId = $state<string | null>(null);

	onMount(() => {
		loadCatalog();
	});

	async function loadCatalog() {
		catalogLoading = true;
		try {
			plugins = await api.listAdminPlugins(catalogSearch);
		} catch (e) {
			showToast('error', 'Failed to load plugin catalog');
			console.error(e);
		} finally {
			catalogLoading = false;
		}
	}

	function onCatalogSearchInput() {
		if (catalogSearchTimeout) clearTimeout(catalogSearchTimeout);
		catalogSearchTimeout = setTimeout(loadCatalog, 300);
	}

	async function toggleVerified(plugin: AdminPlugin) {
		updatingPluginId = plugin.id;
		try {
			await api.setAdminPluginVerified(plugin.id, !plugin.isVerified);
			plugins = plugins.map((p) =>
				p.id === plugin.id ? { ...p, isVerified: !p.isVerified } : p
			);
			showToast(
				'success',
				`${plugin.name} is ${plugin.isVerified ? 'no longer' : 'now'} verified`
			);
		} catch (e) {
			showToast('error', 'Failed to update plugin');
			console.error(e);
		} finally {
			updatingPluginId = null;
		}
	}

	async function loadInstallations() {
		installationsLoading = true;
		try {
			const result = await api.listAdminPluginInstallations(
				installationsPage,
				installationsPageSize,
				{ enabled: enabledFilter }
			);
			installations = result.data;
			installationsTotal = result.total;
			installationsLoaded = true;
		} catch (e) {
			showToast('error', 'Failed to load plugin installations');
			console.error(e);
		} finally {
			installationsLoading = false;
		}
	}

	async function toggleInstallation(installation: AdminPluginInstallation) {
		updatingInstallationId = installation.id;
		try {
			await api.setAdminPluginInstallationEnabled(installation.id, !installation.enabled);
			installations = installations.map((i) =>
				i.id === installation.id ? { ...i, enabled: !i.enabled } : i
			);
			showToast(
				'success',
				`${installation.pluginName} ${installation.enabled ? 'disabled' : 'enabled'} in ${installation.communityName}`
			);
		} catch (e) {
			showToast('error', 'Failed to update installation');
			console.error(e);
		} finally {
			updatingInstallationId = null;
		}
	}

	async function uninstall(installation: AdminPluginInstallation) {
		if (!confirm(`Uninstall ${installation.pluginName} from ${installation.communityName}?`)) {
			return;
		}
		removingInstallationId = installation.id;
		try {
			await api.deleteAdminPluginInstallation(installation.id);
			showToast('success', `${installation.pluginName} uninstalled`);
			loadInstallations();
		} catch (e) {
			showToast('error', 'Failed to uninstall plugin');
			console.error(e);
		} finally {
			removingInstallationId = null;
		}
	}

	async function loadSources() {
		sourcesLoading = true;
		try {
			sources = await api.listAdminPluginSources();
			sourcesLoaded = true;
		} catch (e) {
			showToast('error', 'Failed to load plugin sources');
			console.error(e);
		} finally {
			sourcesLoading = false;
		}
	}

	async function syncSource() {
		const url = newSourceUrl.trim();
		if (!url) {
			showToast('warning', 'Enter a source URL first');
			return;
		}
		syncingSource = true;
		try {
			const count = await api.syncAdminPluginSource(url);
			showToast('success', `Synced ${count} plugin${count === 1 ? '' : 's'} from source`);
			newSourceUrl = '';
			loadCatalog();
		} catch (e) {
			showToast('error', 'Failed to sync plugin source');
			console.error(e);
		} finally {
			syncingSource = false;
		}
	}

	async function removeSource(source: AdminPluginSource) {
		if (!confirm(`Remove the source "${source.name}" from ${source.communityName}?`)) return;
		removingSourceId = source.id;
		try {
			await api.removeAdminPluginSource(source.id);
			showToast('success', 'Source removed');
			sources = sources.filter((s) => s.id !== source.id);
		} catch (e) {
			showToast('error', 'Failed to remove source');
			console.error(e);
		} finally {
			removingSourceId = null;
		}
	}

	function switchTab(next: Tab) {
		tab = next;
		if (next === 'installations' && !installationsLoaded) loadInstallations();
		if (next === 'sources' && !sourcesLoaded) loadSources();
	}

	function onInstallationFilterChange() {
		installationsPage = 1;
		loadInstallations();
	}

	function countPermissions(mask: number): number {
		let count = 0;
		while (mask) {
			count += mask & 1;
			mask >>>= 1;
		}
		return count;
	}

	function formatDate(dateStr: string): string {
		return new Date(dateStr).toLocaleDateString('en-US', {
			year: 'numeric',
			month: 'short',
			day: 'numeric'
		});
	}

	function pageCount(total: number, size: number): number {
		return Math.max(1, Math.ceil(total / size));
	}
</script>

<div class="p-8 max-w-[1600px] mx-auto">
	<div class="flex items-center justify-between mb-6">
		<div>
			<h1 class="text-2xl font-bold text-text-primary">Plugins</h1>
			<p class="text-sm text-text-muted mt-1">
				Manage the instance plugin catalog, installations, and sources
			</p>
		</div>
		<Button
			variant="secondary"
			size="sm"
			onclick={() => {
				if (tab === 'catalog') loadCatalog();
				else if (tab === 'installations') loadInstallations();
				else loadSources();
			}}
		>
			<RefreshCw size={14} />
			Refresh
		</Button>
	</div>

	<div class="flex gap-1 mb-6 border-b border-border">
		<button
			onclick={() => switchTab('catalog')}
			class="flex items-center gap-2 px-4 py-2.5 text-sm font-medium border-b-2 -mb-px transition-colors
				{tab === 'catalog'
					? 'border-primary text-primary'
					: 'border-transparent text-text-muted hover:text-text-primary'}"
		>
			<Puzzle size={16} />
			Catalog
		</button>
		<button
			onclick={() => switchTab('installations')}
			class="flex items-center gap-2 px-4 py-2.5 text-sm font-medium border-b-2 -mb-px transition-colors
				{tab === 'installations'
					? 'border-primary text-primary'
					: 'border-transparent text-text-muted hover:text-text-primary'}"
		>
			<Download size={16} />
			Installations
		</button>
		<button
			onclick={() => switchTab('sources')}
			class="flex items-center gap-2 px-4 py-2.5 text-sm font-medium border-b-2 -mb-px transition-colors
				{tab === 'sources'
					? 'border-primary text-primary'
					: 'border-transparent text-text-muted hover:text-text-primary'}"
		>
			<Link2 size={16} />
			Sources
		</button>
	</div>

	{#if tab === 'catalog'}
		<div class="flex items-center gap-3 mb-4">
			<div class="relative flex-1 max-w-md">
				<Search
					size={16}
					class="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted pointer-events-none"
				/>
				<input
					type="text"
					placeholder="Search plugins by name, slug, author, or description..."
					bind:value={catalogSearch}
					oninput={onCatalogSearchInput}
					class="w-full bg-background border border-border rounded-lg pl-10 pr-4 py-2.5 text-sm text-text-primary placeholder:text-text-muted focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent transition-all"
				/>
			</div>
			<span class="text-sm text-text-muted">
				{plugins.length} plugin{plugins.length === 1 ? '' : 's'}
			</span>
		</div>

		{#if catalogLoading}
			<div class="flex items-center justify-center py-32">
				<div
					class="w-8 h-8 border-2 border-primary border-t-transparent rounded-full animate-spin"
				></div>
			</div>
		{:else if plugins.length === 0}
			<div class="bg-surface border border-border rounded-xl text-center py-16 text-text-muted">
				<Package size={32} class="mx-auto mb-3 opacity-50" />
				<p class="font-medium">No plugins in the catalog</p>
				<p class="text-sm mt-1">Sync a source to pull plugins into this instance</p>
			</div>
		{:else}
			<div class="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-4">
				{#each plugins as plugin (plugin.id)}
					<div class="bg-surface border border-border rounded-xl p-5 flex flex-col gap-3">
						<div class="flex items-start gap-3">
							{#if plugin.iconUrl}
								<img
									src={plugin.iconUrl}
									alt=""
									class="w-11 h-11 rounded-lg object-cover shrink-0"
								/>
							{:else}
								<div
									class="w-11 h-11 rounded-lg bg-primary/10 flex items-center justify-center shrink-0"
								>
									<Puzzle size={20} class="text-primary" />
								</div>
							{/if}
							<div class="min-w-0 flex-1">
								<div class="flex items-center gap-1.5">
									<p class="text-sm font-semibold text-text-primary truncate">
										{plugin.name}
									</p>
									{#if plugin.isVerified}
										<BadgeCheck size={15} class="text-success shrink-0" />
									{/if}
								</div>
								<p class="text-xs text-text-muted truncate">
									{plugin.slug} · v{plugin.version}
								</p>
								<p class="text-xs text-text-muted truncate">by {plugin.author}</p>
							</div>
						</div>

						<p class="text-xs text-text-secondary line-clamp-2 min-h-8">
							{plugin.description || 'No description provided.'}
						</p>

						<div class="flex items-center gap-3 text-xs text-text-muted">
							<span class="flex items-center gap-1">
								<Download size={12} />
								{plugin.installCount} install{plugin.installCount === 1 ? '' : 's'}
							</span>
							<span class="flex items-center gap-1 truncate">
								<Link2 size={12} />
								{plugin.source}
							</span>
							{#if plugin.homepageUrl}
								<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
								<a href={plugin.homepageUrl} target="_blank" rel="noreferrer" class="ml-auto hover:text-text-primary transition-colors" aria-label="Open plugin homepage">
									<ExternalLink size={13} />
								</a>
							{/if}
						</div>

						<div class="flex items-center justify-between pt-2 border-t border-border mt-auto">
							<span
								class="inline-flex items-center gap-1 text-[11px] font-medium
									{plugin.isVerified ? 'text-success' : 'text-text-muted'}"
							>
								{#if plugin.isVerified}
									<BadgeCheck size={12} />
									Verified
								{:else}
									<BadgeX size={12} />
									Unverified
								{/if}
							</span>
							<Button
								variant="ghost"
								size="sm"
								disabled={updatingPluginId === plugin.id}
								loading={updatingPluginId === plugin.id}
								onclick={() => toggleVerified(plugin)}
							>
								{plugin.isVerified ? 'Unverify' : 'Verify'}
							</Button>
						</div>
					</div>
				{/each}
			</div>
		{/if}
	{:else if tab === 'installations'}
		<div class="flex items-center gap-3 mb-4">
			<select
				bind:value={enabledFilter}
				onchange={onInstallationFilterChange}
				class="bg-background border border-border rounded-lg px-3 py-2.5 text-sm text-text-primary focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent transition-all"
			>
				<option value="">All installations</option>
				<option value="true">Enabled</option>
				<option value="false">Disabled</option>
			</select>
		</div>

		<div class="bg-surface border border-border rounded-xl overflow-hidden">
			{#if installationsLoading}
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
									class="text-left text-xs font-medium text-text-muted uppercase tracking-wider px-6 py-4"
								>
									Permissions
								</th>
								<th
									class="text-left text-xs font-medium text-text-muted uppercase tracking-wider px-6 py-4"
								>
									Installed
								</th>
								<th
									class="text-left text-xs font-medium text-text-muted uppercase tracking-wider px-6 py-4"
								>
									Status
								</th>
								<th
									class="text-right text-xs font-medium text-text-muted uppercase tracking-wider px-6 py-4"
								>
									Actions
								</th>
							</tr>
						</thead>
						<tbody class="divide-y divide-border">
							{#each installations as installation (installation.id)}
								<tr class="hover:bg-surface-hover transition-colors">
									<td class="px-6 py-4">
										<p class="text-sm font-medium text-text-primary">
											{installation.pluginName}
										</p>
										<p class="text-xs text-text-muted">{installation.pluginSlug}</p>
									</td>
									<td class="px-6 py-4">
										<span class="text-sm text-text-secondary">
											{installation.communityName}
										</span>
									</td>
									<td class="px-6 py-4">
										<span class="text-sm text-text-secondary tabular-nums">
											{countPermissions(installation.grantedPermissions)} granted
										</span>
									</td>
									<td class="px-6 py-4">
										<span class="text-sm text-text-secondary">
											{formatDate(installation.installedAt)}
										</span>
									</td>
									<td class="px-6 py-4">
										<button
											onclick={() => toggleInstallation(installation)}
											disabled={updatingInstallationId === installation.id}
											aria-label={installation.enabled ? 'Disable plugin' : 'Enable plugin'}
											class="relative inline-flex h-5 w-9 items-center rounded-full transition-colors
												{installation.enabled ? 'bg-green-500' : 'bg-border'}
												{updatingInstallationId === installation.id
													? 'opacity-50 cursor-not-allowed'
													: ''}"
										>
											<span
												class="inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform
													{installation.enabled
													? 'translate-x-[18px]'
													: 'translate-x-[3px]'}"
											></span>
										</button>
									</td>
									<td class="px-6 py-4 text-right">
										<Button
											variant="ghost"
											size="sm"
											disabled={removingInstallationId === installation.id}
											loading={removingInstallationId === installation.id}
											onclick={() => uninstall(installation)}
										>
											<Trash2 size={14} />
											Uninstall
										</Button>
									</td>
								</tr>
							{/each}

							{#if installations.length === 0}
								<tr>
									<td colspan="6" class="px-6 py-16 text-center text-text-muted">
										<Download size={32} class="mx-auto mb-3 opacity-50" />
										<p class="font-medium">No installations</p>
										<p class="text-sm mt-1">
											Communities that install plugins will show up here
										</p>
									</td>
								</tr>
							{/if}
						</tbody>
					</table>
				</div>
			{/if}
		</div>

		{#if installationsTotal > installationsPageSize}
			<div class="flex items-center justify-between mt-4 px-1">
				<p class="text-sm text-text-muted">
					Showing {(installationsPage - 1) * installationsPageSize + 1}-{Math.min(
						installationsPage * installationsPageSize,
						installationsTotal
					)} of {installationsTotal}
				</p>
				<div class="flex items-center gap-2">
					<Button
						variant="ghost"
						size="sm"
						disabled={installationsPage <= 1}
						onclick={() => {
							installationsPage--;
							loadInstallations();
						}}
					>
						<ChevronLeft size={16} />
						Previous
					</Button>
					<span class="text-sm text-text-muted px-2">
						Page {installationsPage} of {pageCount(installationsTotal, installationsPageSize)}
					</span>
					<Button
						variant="ghost"
						size="sm"
						disabled={installationsPage >= pageCount(installationsTotal, installationsPageSize)}
						onclick={() => {
							installationsPage++;
							loadInstallations();
						}}
					>
						Next
						<ChevronRight size={16} />
					</Button>
				</div>
			</div>
		{/if}
	{:else}
		<div class="bg-surface border border-border rounded-xl p-6 mb-6">
			<h2 class="text-sm font-semibold text-text-primary mb-1">Sync a plugin source</h2>
			<p class="text-xs text-text-muted mb-4">
				Fetches the source's catalog and upserts it into this instance.
			</p>
			<div class="flex items-center gap-3 max-w-3xl">
				<input
					type="url"
					placeholder="https://plugins.example.com"
					bind:value={newSourceUrl}
					class="flex-1 bg-background border border-border rounded-lg px-3 py-2.5 text-sm text-text-primary placeholder:text-text-muted focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent transition-all"
				/>
				<Button onclick={syncSource} loading={syncingSource}>
					<RefreshCw size={14} />
					Sync
				</Button>
			</div>
		</div>

		<div class="bg-surface border border-border rounded-xl overflow-hidden">
			{#if sourcesLoading}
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
									class="text-left text-xs font-medium text-text-muted uppercase tracking-wider px-6 py-4"
								>
									Source
								</th>
								<th
									class="text-left text-xs font-medium text-text-muted uppercase tracking-wider px-6 py-4"
								>
									URL
								</th>
								<th
									class="text-left text-xs font-medium text-text-muted uppercase tracking-wider px-6 py-4"
								>
									Community
								</th>
								<th
									class="text-left text-xs font-medium text-text-muted uppercase tracking-wider px-6 py-4"
								>
									Added
								</th>
								<th
									class="text-right text-xs font-medium text-text-muted uppercase tracking-wider px-6 py-4"
								>
									Actions
								</th>
							</tr>
						</thead>
						<tbody class="divide-y divide-border">
							{#each sources as source (source.id)}
								<tr class="hover:bg-surface-hover transition-colors">
									<td class="px-6 py-4">
										<span class="text-sm font-medium text-text-primary">{source.name}</span>
									</td>
									<td class="px-6 py-4">
										<span class="text-sm text-text-secondary font-mono">{source.url}</span>
									</td>
									<td class="px-6 py-4">
										<span class="text-sm text-text-secondary">
											{source.communityName}
										</span>
									</td>
									<td class="px-6 py-4">
										<span class="text-sm text-text-secondary">
											{formatDate(source.createdAt)}
										</span>
									</td>
									<td class="px-6 py-4 text-right">
										<Button
											variant="ghost"
											size="sm"
											disabled={removingSourceId === source.id}
											loading={removingSourceId === source.id}
											onclick={() => removeSource(source)}
										>
											<Trash2 size={14} />
											Remove
										</Button>
									</td>
								</tr>
							{/each}

							{#if sources.length === 0}
								<tr>
									<td colspan="5" class="px-6 py-16 text-center text-text-muted">
										<Link2 size={32} class="mx-auto mb-3 opacity-50" />
										<p class="font-medium">No sources registered</p>
										<p class="text-sm mt-1">
											Communities can add sources from their plugin settings
										</p>
									</td>
								</tr>
							{/if}
						</tbody>
					</table>
				</div>
			{/if}
		</div>
	{/if}
</div>
