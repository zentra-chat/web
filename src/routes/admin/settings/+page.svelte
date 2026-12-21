<script lang="ts">
	import { onMount } from 'svelte';
	import {
		Settings as SettingsIcon,
		Shield,
		Users,
		UserPlus,
		Trash2,
		Search,
		AlertTriangle,
		Save,
		X,
		Lock,
		Gauge,
		Mail,
		Server,
		RotateCcw
	} from 'lucide-svelte';
	import { api } from '$lib/api';
	import { showToast, maintenanceMode } from '$lib/stores/ui';
	import { currentUserId } from '$lib/stores/instance';
	import Button from '$lib/components/ui/Button.svelte';
	import Modal from '$lib/components/ui/Modal.svelte';
	import type {
		AdminSetting,
		AdminUser,
		AdminUserListItem,
		ServerConfig
	} from '$lib/types';

	let loading = $state(true);
	let saving = $state(false);
	let resettingKey = $state<string | null>(null);

	let settings = $state<AdminSetting[]>([]);
	let draft = $state<Record<string, unknown>>({});
	let activeCategory = $state('General');

	let config = $state<ServerConfig | null>(null);
	let maintenanceEnabled = $state(false);
	let maintenanceMessage = $state('');
	let savingMaintenance = $state(false);

	let admins = $state<AdminUser[]>([]);
	let showAddAdmin = $state(false);
	let adminSearch = $state('');
	let adminSearchResults = $state<AdminUserListItem[]>([]);
	let searchingAdmins = $state(false);
	let addingAdminId = $state<string | null>(null);
	let removingAdminId = $state<string | null>(null);
	let adminSearchTimeout: ReturnType<typeof setTimeout> | null = null;

	const categoryIcons: Record<string, typeof SettingsIcon> = {
		General: SettingsIcon,
		Maintenance: AlertTriangle,
		'Registration & Access': UserPlus,
		Limits: Gauge,
		Security: Shield,
		Email: Mail,
		'Server Environment': Server,
		Administrators: Users
	};

	let navCategories = $derived.by(() => {
		const categories: string[] = [];
		for (const setting of settings) {
			if (!categories.includes(setting.category)) categories.push(setting.category);
		}

		const order = [
			'General',
			'Registration & Access',
			'Limits',
			'Security',
			'Email',
			'Server Environment'
		];
		categories.sort((a, b) => order.indexOf(a) - order.indexOf(b));

		const generalIndex = categories.indexOf('General');
		categories.splice(generalIndex + 1, 0, 'Maintenance');
		categories.push('Administrators');
		return categories;
	});

	let categorySettings = $derived(settings.filter((s) => s.category === activeCategory));

	let dirtyKeys = $derived(
		settings
			.filter((setting) => setting.editable && !sameValue(draft[setting.key], setting.value))
			.map((setting) => setting.key)
	);

	onMount(async () => {
		try {
			const [settingList, serverConfig, adminList] = await Promise.all([
				api.getAdminSettings(),
				api.getServerConfig(),
				api.getAdminUsers()
			]);
			settings = settingList;
			syncDraft();
			config = serverConfig;
			maintenanceEnabled = serverConfig.maintenanceMode;
			maintenanceMessage = serverConfig.maintenanceMessage ?? '';
			admins = adminList;
		} catch (e) {
			showToast('error', 'Failed to load instance settings');
			console.error(e);
		} finally {
			loading = false;
		}
	});

	function syncDraft() {
		draft = Object.fromEntries(
			settings.filter((setting) => setting.editable).map((setting) => [setting.key, setting.value])
		);
	}

	function sameValue(a: unknown, b: unknown): boolean {
		return a === b;
	}

	function setDraft(key: string, value: unknown) {
		draft = { ...draft, [key]: value };
	}

	function discardChanges() {
		syncDraft();
	}

	async function saveAll() {
		if (dirtyKeys.length === 0) return;
		saving = true;
		try {
			const values = Object.fromEntries(dirtyKeys.map((key) => [key, draft[key]]));
			settings = await api.updateAdminSettings(values);
			syncDraft();
			showToast(
				'success',
				`Saved ${Object.keys(values).length} setting${Object.keys(values).length === 1 ? '' : 's'}`
			);
		} catch (e) {
			showToast('error', 'Failed to save settings. Check the values and try again.');
			console.error(e);
		} finally {
			saving = false;
		}
	}

	async function resetSetting(key: string) {
		resettingKey = key;
		try {
			settings = await api.resetAdminSetting(key);
			const reset = settings.find((setting) => setting.key === key);
			draft = { ...draft, [key]: reset?.value };
			showToast('success', 'Reset to the environment default');
		} catch (e) {
			showToast('error', 'Failed to reset setting');
			console.error(e);
		} finally {
			resettingKey = null;
		}
	}

	async function saveMaintenance() {
		savingMaintenance = true;
		try {
			const result = await api.updateServerConfig({
				maintenanceEnabled,
				maintenanceMessage: maintenanceMessage || undefined
			});
			config = result;
			maintenanceMode.set({
				active: result.maintenanceMode,
				message: result.maintenanceMessage ?? ''
			});
			showToast(
				'success',
				maintenanceEnabled ? 'Maintenance mode enabled' : 'Maintenance mode disabled'
			);
		} catch (e) {
			showToast('error', 'Failed to update maintenance mode');
			console.error(e);
		} finally {
			savingMaintenance = false;
		}
	}

	function openAddAdmin() {
		adminSearch = '';
		adminSearchResults = [];
		showAddAdmin = true;
		searchAdminUsers();
	}

	function onAdminSearchInput() {
		if (adminSearchTimeout) clearTimeout(adminSearchTimeout);
		adminSearchTimeout = setTimeout(searchAdminUsers, 300);
	}

	async function searchAdminUsers() {
		searchingAdmins = true;
		try {
			const result = await api.listAdminUsers(1, 20, adminSearch);
			const adminIds = new Set(admins.map((a) => a.id));
			adminSearchResults = result.data.filter(
				(u) => !adminIds.has(u.id) && u.id !== $currentUserId && !u.deletedAt
			);
		} catch (e) {
			showToast('error', 'Failed to search users');
			console.error(e);
		} finally {
			searchingAdmins = false;
		}
	}

	async function addAdmin(user: AdminUserListItem) {
		addingAdminId = user.id;
		try {
			await api.addAdmin(user.id);
			showToast('success', `${user.username} is now an administrator`);
			admins = await api.getAdminUsers();
			showAddAdmin = false;
		} catch (e) {
			showToast('error', 'Failed to add administrator');
			console.error(e);
		} finally {
			addingAdminId = null;
		}
	}

	async function removeAdmin(admin: AdminUser) {
		if (!confirm(`Remove ${admin.username} as administrator?`)) return;
		removingAdminId = admin.id;
		try {
			await api.removeAdmin(admin.id);
			showToast('success', `${admin.username} is no longer an administrator`);
			admins = await api.getAdminUsers();
		} catch (e) {
			showToast('error', 'Failed to remove administrator');
			console.error(e);
		} finally {
			removingAdminId = null;
		}
	}

	function displayValue(setting: AdminSetting): string {
		const value = setting.value;
		if (value === null || value === undefined || value === '') return 'Not set';
		if (typeof value === 'boolean') return value ? 'Yes' : 'No';
		return String(value);
	}

	function getInitials(name: string): string {
		return name.charAt(0).toUpperCase();
	}

	function formatDate(dateStr: string): string {
		return new Date(dateStr).toLocaleDateString('en-US', {
			year: 'numeric',
			month: 'short',
			day: 'numeric'
		});
	}
</script>

{#snippet switchControl(checked: boolean, onToggle: () => void, label: string)}
	<button
		onclick={onToggle}
		aria-label={label}
		aria-pressed={checked}
		class="relative inline-flex h-6 w-11 items-center rounded-full transition-colors shrink-0
			{checked ? 'bg-primary' : 'bg-border'}"
	>
		<span
			class="inline-block h-4 w-4 transform rounded-full bg-white transition-transform
				{checked ? 'translate-x-[26px]' : 'translate-x-[4px]'}"
		></span>
	</button>
{/snippet}

<div class="p-8 max-w-[1600px] mx-auto">
	<div class="sticky top-0 z-20 -mx-8 -mt-8 px-8 py-4 mb-8 bg-background/95 backdrop-blur border-b border-border flex flex-wrap items-center justify-between gap-4">
		<div>
			<h1 class="text-2xl font-bold text-text-primary">Instance Settings</h1>
			<p class="text-sm text-text-muted mt-1">
				Configure how this instance behaves, what it allows, and who administers it
			</p>
		</div>

		<div class="flex items-center gap-2">
			{#if dirtyKeys.length > 0}
				<Button variant="secondary" onclick={discardChanges}>
					<X size={14} />
					Discard
				</Button>
			{/if}
			<Button onclick={saveAll} loading={saving} disabled={dirtyKeys.length === 0}>
				<Save size={14} />
				Save{dirtyKeys.length > 0 ? ` (${dirtyKeys.length})` : ''}
			</Button>
		</div>
	</div>

	{#if loading}
		<div class="flex items-center justify-center py-32">
			<div class="w-8 h-8 border-2 border-primary border-t-transparent rounded-full animate-spin"></div>
		</div>
	{:else}
		<div class="flex flex-col lg:flex-row gap-8">
			<!-- Category navigation -->
			<nav class="lg:w-60 shrink-0">
				<div class="lg:sticky lg:top-8 space-y-1">
					{#each navCategories as category (category)}
						{@const CategoryIcon = categoryIcons[category] ?? SettingsIcon}
						<button
							onclick={() => (activeCategory = category)}
							class="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium text-left transition-colors
								{activeCategory === category
									? 'bg-primary/10 text-primary'
									: 'text-text-secondary hover:bg-surface-hover hover:text-text-primary'}"
						>
							<CategoryIcon size={17} />
							{category}
							{#if category === 'General' && dirtyKeys.length > 0}
								<span class="ml-auto w-1.5 h-1.5 rounded-full bg-primary"></span>
							{/if}
						</button>
					{/each}
				</div>
			</nav>

			<!-- Content -->
			<div class="flex-1 min-w-0">
				{#if activeCategory === 'Maintenance'}
					<div class="bg-surface border border-border rounded-xl p-6">
						<div class="flex items-center gap-3 mb-5">
							<div
								class="p-2 rounded-lg {maintenanceEnabled ? 'bg-danger/10' : 'bg-surface-hover'}"
							>
								<AlertTriangle
									size={20}
									class={maintenanceEnabled ? 'text-danger' : 'text-text-muted'}
								/>
							</div>
							<div>
								<h2 class="text-lg font-semibold text-text-primary">Maintenance Mode</h2>
								<p class="text-xs text-text-muted">
									Block access for non-admin users and show a maintenance message
								</p>
							</div>
						</div>

						<div class="space-y-4 max-w-2xl">
							<div class="flex items-center justify-between py-3 px-4 rounded-lg bg-background/50">
								<div>
									<p class="text-sm font-medium text-text-primary">Enable Maintenance</p>
									<p class="text-xs text-text-muted">Administrators can still sign in</p>
								</div>
								{@render switchControl(
									maintenanceEnabled,
									() => {
										maintenanceEnabled = !maintenanceEnabled;
									},
									'Toggle maintenance mode'
								)}
							</div>

							{#if maintenanceEnabled}
								<div>
									<label
										for="maintenance-message"
										class="block text-xs font-medium text-text-muted mb-1.5"
									>
										Maintenance Message
									</label>
									<textarea
										id="maintenance-message"
										bind:value={maintenanceMessage}
										placeholder="We are currently undergoing maintenance. Please check back shortly."
										rows={3}
										class="w-full bg-background border border-border rounded-lg px-3 py-2 text-sm text-text-primary placeholder:text-text-muted focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent transition-all resize-none"
									></textarea>
								</div>
							{/if}

							<Button
								onclick={saveMaintenance}
								loading={savingMaintenance}
								disabled={!maintenanceEnabled && config?.maintenanceMode === maintenanceEnabled}
							>
								<Save size={14} />
								Save Maintenance Settings
							</Button>
						</div>
					</div>
				{:else if activeCategory === 'Administrators'}
					<div class="bg-surface border border-border rounded-xl">
						<div class="flex items-center justify-between p-6 border-b border-border">
							<div>
								<h2 class="text-lg font-semibold text-text-primary">Administrators</h2>
								<p class="text-xs text-text-muted">
									Users with full access to this instance
								</p>
							</div>
							<Button size="sm" onclick={openAddAdmin}>
								<UserPlus size={14} />
								Add Administrator
							</Button>
						</div>

						<div class="divide-y divide-border">
							{#each admins as admin (admin.id)}
								<div class="flex items-center justify-between px-6 py-4">
									<div class="flex items-center gap-3">
										{#if admin.avatarUrl}
											<img
												src={admin.avatarUrl}
												alt={admin.username}
												class="w-10 h-10 rounded-full object-cover"
											/>
										{:else}
											<div
												class="w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center text-sm font-medium text-primary"
											>
												{getInitials(admin.username)}
											</div>
										{/if}
										<div>
											<p class="text-sm font-medium text-text-primary">
												{admin.username}
												{#if admin.id === $currentUserId}
													<span class="text-xs text-text-muted font-normal">(you)</span>
												{/if}
											</p>
											<p class="text-xs text-text-muted">
												Admin since {formatDate(admin.createdAt)}
											</p>
										</div>
									</div>

									{#if admin.id !== $currentUserId}
										<Button
											variant="ghost"
											size="sm"
											disabled={removingAdminId === admin.id}
											loading={removingAdminId === admin.id}
											onclick={() => removeAdmin(admin)}
										>
											<Trash2 size={14} />
											Remove
										</Button>
									{/if}
								</div>
							{/each}
						</div>
					</div>
				{:else}
					<div class="flex items-center justify-between mb-4">
						<div>
							<h2 class="text-lg font-semibold text-text-primary">{activeCategory}</h2>
							<p class="text-xs text-text-muted">
								{activeCategory === 'Server Environment'
									? 'Read-only values loaded from the deployment environment.'
									: 'Changes apply immediately without restarting the server.'}
							</p>
						</div>
					</div>

					<div
						class="grid grid-cols-1 md:grid-cols-2 2xl:grid-cols-3 gap-4 items-start"
					>
						{#each categorySettings as setting (setting.key)}
							<div class="bg-surface border border-border rounded-xl p-5 flex flex-col gap-3">
								<div class="flex items-start justify-between gap-3">
									<div class="min-w-0">
										<p class="text-sm font-medium text-text-primary">{setting.label}</p>
										<p class="text-xs text-text-muted mt-0.5">{setting.description}</p>
									</div>
									{#if setting.overridden}
										<span
											class="text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded bg-primary/10 text-primary shrink-0"
										>
											Overridden
										</span>
									{/if}
								</div>

								<div class="mt-1">
									{#if !setting.editable}
										{#if setting.type === 'bool'}
											{#if setting.value}
												<span
													class="inline-flex items-center gap-1.5 text-xs font-medium text-green-500"
												>
													<Lock size={11} />
													Configured
												</span>
											{:else}
												<span
													class="inline-flex items-center gap-1.5 text-xs font-medium text-text-muted"
												>
													<Lock size={11} />
													Not configured
												</span>
											{/if}
										{:else}
											<span
												class="inline-flex items-center gap-1.5 text-xs text-text-secondary font-mono break-all"
											>
												<Lock size={11} class="shrink-0" />
												{displayValue(setting)}
											</span>
										{/if}
									{:else if setting.type === 'bool'}
										<div class="flex items-center gap-3">
											{@render switchControl(
												Boolean(draft[setting.key]),
												() => setDraft(setting.key, !draft[setting.key]),
												setting.label
											)}
											<span class="text-xs text-text-muted">
												{draft[setting.key] ? 'Enabled' : 'Disabled'}
											</span>
										</div>
									{:else if setting.type === 'int'}
										<div class="flex items-center gap-2">
											<input
												type="number"
												min={setting.min}
												max={setting.max || undefined}
												value={Number(draft[setting.key] ?? 0)}
												oninput={(e) =>
													setDraft(setting.key, Number(e.currentTarget.value))}
												class="w-full bg-background border border-border rounded-lg px-3 py-2 text-sm text-text-primary focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent transition-all"
											/>
											{#if setting.unit}
												<span class="text-xs text-text-muted shrink-0">{setting.unit}</span>
											{/if}
										</div>
										{#if setting.max}
											<p class="text-[11px] text-text-muted mt-1">
												{setting.min} to {setting.max}
											</p>
										{/if}
									{:else if setting.type === 'text'}
										<textarea
											rows={3}
											value={String(draft[setting.key] ?? '')}
											oninput={(e) => setDraft(setting.key, e.currentTarget.value)}
											class="w-full bg-background border border-border rounded-lg px-3 py-2 text-sm text-text-primary focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent transition-all resize-none"
										></textarea>
									{:else if setting.type === 'select'}
										<select
											value={String(draft[setting.key] ?? '')}
											onchange={(e) => setDraft(setting.key, e.currentTarget.value)}
											class="w-full bg-background border border-border rounded-lg px-3 py-2 text-sm text-text-primary focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent transition-all"
										>
											{#each setting.options ?? [] as option (option)}
												<option value={option}>{option}</option>
											{/each}
										</select>
									{:else}
										<input
											type="text"
											value={String(draft[setting.key] ?? '')}
											oninput={(e) => setDraft(setting.key, e.currentTarget.value)}
											class="w-full bg-background border border-border rounded-lg px-3 py-2 text-sm text-text-primary focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent transition-all"
										/>
									{/if}
								</div>

								<div class="flex items-center justify-between gap-2 mt-auto pt-2">
									<code class="text-[11px] text-text-muted font-mono truncate">
										{setting.key}
									</code>
									{#if setting.editable && setting.overridden}
										<button
											onclick={() => resetSetting(setting.key)}
											disabled={resettingKey === setting.key}
											class="inline-flex items-center gap-1 text-[11px] text-text-muted hover:text-text-primary transition-colors disabled:opacity-50"
										>
											<RotateCcw size={11} />
											Reset
										</button>
									{/if}
								</div>
							</div>
						{/each}
					</div>
				{/if}
			</div>
		</div>
	{/if}
</div>

<!-- Add administrator modal -->
<Modal isOpen={showAddAdmin} title="Add Administrator" size="sm" onclose={() => (showAddAdmin = false)}>
	<div class="space-y-4">
		<div class="relative">
			<Search
				size={16}
				class="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted pointer-events-none"
			/>
			<input
				type="text"
				placeholder="Search by username, display name, or email..."
				bind:value={adminSearch}
				oninput={onAdminSearchInput}
				class="w-full bg-background border border-border rounded-lg pl-10 pr-4 py-2.5 text-sm text-text-primary placeholder:text-text-muted focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent transition-all"
			/>
		</div>

		<div class="max-h-80 overflow-y-auto space-y-1">
			{#if searchingAdmins}
				<div class="flex items-center justify-center py-8">
					<div
						class="w-6 h-6 border-2 border-primary border-t-transparent rounded-full animate-spin"
					></div>
				</div>
			{:else if adminSearchResults.length === 0}
				<div class="text-center py-8 text-text-muted text-sm">
					No users available to promote
				</div>
			{:else}
				{#each adminSearchResults as user (user.id)}
					<div
						class="flex items-center justify-between py-2.5 px-3 rounded-lg hover:bg-surface-hover transition-colors"
					>
						<div class="flex items-center gap-3 min-w-0">
							{#if user.avatarUrl}
								<img
									src={user.avatarUrl}
									alt={user.username}
									class="w-8 h-8 rounded-full object-cover shrink-0"
								/>
							{:else}
								<div
									class="w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center text-xs font-medium text-primary shrink-0"
								>
									{getInitials(user.username)}
								</div>
							{/if}
							<div class="min-w-0">
								<p class="text-sm font-medium text-text-primary truncate">
									{user.displayName || user.username}
								</p>
								<p class="text-xs text-text-muted truncate">{user.email}</p>
							</div>
						</div>
						<Button
							size="sm"
							disabled={addingAdminId === user.id}
							loading={addingAdminId === user.id}
							onclick={() => addAdmin(user)}
						>
							Promote
						</Button>
					</div>
				{/each}
			{/if}
		</div>
	</div>
</Modal>
