<script lang="ts">
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { Input, Textarea, Button, Spinner, Avatar, Modal } from '$lib/components/ui';
	import { Image, X, Trash, LogOut, Clock, Copy, Check, Download, ShieldCheck } from 'lucide-svelte';
	import {
		addToast,
		instanceSelectorMode,
		userSettings,
		applyUserSettings,
		compactMode
	} from '$lib/stores/ui';
	import {
		activeInstance,
		currentUser,
		updateCurrentUser,
		logout,
		activeInstanceSavedAccounts,
		switchActiveAccount,
		removeSavedAccount
	} from '$lib/stores/instance';
	import { api } from '$lib/api';
	import { updateMemberUser } from '$lib/stores/community';
	import { updateDmUser } from '$lib/stores/dm';
	import {
		changelogReleases,
		unreadReleases,
		requestedSettingsTab,
		changelogTypeClass
	} from '$lib/stores/changelog';
	import { getErrorMessage } from '$lib/utils/apiError';
	import { isDesktop } from '$lib/utils/platform';
	import { format } from 'date-fns';
	import type { InstanceSelectorMode } from '$lib/types';

	let displayName = $state('');
	let username = $state('');
	let bio = $state('');
	let customStatus = $state('');
	let avatar = $state<File | null>(null);
	let avatarPreview = $state<string | null>(null);
	let banner = $state<File | null>(null);
	let bannerPreview = $state<string | null>(null);
	let activeTab = $state<
		'profile' | 'account' | 'appearance' | 'developer' | 'versions' | 'legal'
	>('profile');
	let unreadVersions = $derived(new Set($unreadReleases.map((release) => release.version)));

	// Another surface (the What's new popup) can ask for a tab before navigating here.
	$effect(() => {
		const tab = $requestedSettingsTab;
		if (tab) {
			activeTab = tab;
			requestedSettingsTab.set(null);
		}
	});
	let isSubmitting = $state(false);
	let errors = $state<Record<string, string>>({});
	let isSavingAppearance = $state(false);
	let isSavingDeveloperMode = $state(false);
	let isLoggingOut = $state(false);
	let switchingAccountId = $state<string | null>(null);
	let platform = $derived(typeof window !== 'undefined' && (window as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ ? 'Zentra Desktop' : 'Zentra Web');
	let previewInitials = $derived(
		(displayName || username || 'U')
			.split(' ')
			.map((n) => n[0])
			.join('')
			.slice(0, 2)
			.toUpperCase()
	);

	let fileInputRef: HTMLInputElement | null = $state(null);
	let bannerFileInputRef: HTMLInputElement | null = $state(null);

	onMount(() => {
		if ($currentUser) {
			displayName = $currentUser.displayName || '';
			username = $currentUser.username || '';
			bio = $currentUser.bio || '';
			customStatus = $currentUser.customStatus || '';
			avatarPreview = $currentUser.avatarUrl || null;
			bannerPreview = $currentUser.bannerUrl || null;
		}

		api.getCurrentUser()
			.then((user) => {
				updateCurrentUser(user);
				displayName = user.displayName || '';
				username = user.username || '';
				bio = user.bio || '';
				customStatus = user.customStatus || '';
				avatarPreview = user.avatarUrl || null;
				bannerPreview = user.bannerUrl || null;
			})
			.catch((err) => {
				console.error('Failed to fetch latest user data:', err);
			});
	});

	async function handlePasswordChange() {
		const newPassword = prompt('Enter new password:');
		if (!newPassword) return;

		try {
			await api.changePassword(newPassword);
			addToast({
				type: 'success',
				message: 'Password changed successfully'
			});
		} catch (err) {
			console.error('Failed to change password:', err);
			addToast({
				type: 'error',
				message: getErrorMessage(err, 'Failed to change password')
			});
		}
	}

	async function handleToggle2FA() {
		openTwoFactorModal();
	}

	type TwoFactorView =
		| 'confirm'
		| 'setup'
		| 'backup-codes'
		| 'manage'
		| 'disable'
		| 'regenerate';
	let twoFactorModalOpen = $state(false);
	let twoFactorView = $state<TwoFactorView>('manage');
	let twoFactorSetup = $state<{ secret: string; qrCode: string } | null>(null);
	let twoFactorCode = $state('');
	let twoFactorPassword = $state('');
	let twoFactorBackupCodes = $state<string[]>([]);
	let twoFactorError = $state('');
	let twoFactorLoading = $state(false);
	let copiedBackupCodes = $state(false);
	let twoFactorTitle = $derived(
		twoFactorView === 'setup'
			? 'Set up two-factor authentication'
			: twoFactorView === 'backup-codes'
				? 'Save your backup codes'
				: twoFactorView === 'disable'
					? 'Disable two-factor authentication'
					: twoFactorView === 'regenerate'
						? 'Regenerate backup codes'
						: 'Two-factor authentication'
	);

	function openTwoFactorModal() {
		twoFactorError = '';
		twoFactorCode = '';
		twoFactorPassword = '';
		twoFactorBackupCodes = [];
		twoFactorSetup = null;
		copiedBackupCodes = false;
		twoFactorModalOpen = true;
		if ($currentUser?.twoFactorEnabled) {
			twoFactorView = 'manage';
		} else {
			twoFactorView = 'confirm';
		}
	}

	function closeTwoFactorModal() {
		twoFactorModalOpen = false;
		twoFactorSetup = null;
		twoFactorBackupCodes = [];
		twoFactorCode = '';
		twoFactorPassword = '';
		twoFactorError = '';
	}

	async function startTwoFactorSetup() {
		if (!twoFactorPassword) {
			twoFactorError = 'Enter your password to continue';
			return;
		}
		twoFactorLoading = true;
		twoFactorError = '';
		try {
			twoFactorSetup = await api.enable2FA(twoFactorPassword);
			twoFactorPassword = '';
			twoFactorView = 'setup';
		} catch (err) {
			twoFactorError = getErrorMessage(err, 'Failed to start 2FA setup');
		} finally {
			twoFactorLoading = false;
		}
	}

	async function confirmTwoFactorSetup() {
		const code = twoFactorCode.trim();
		if (!/^\d{6}$/.test(code)) {
			twoFactorError = 'Enter the 6-digit code from your authenticator app';
			return;
		}
		twoFactorLoading = true;
		twoFactorError = '';
		try {
			const { backupCodes } = await api.verify2FA(code);
			twoFactorBackupCodes = backupCodes;
			twoFactorCode = '';
			twoFactorView = 'backup-codes';
			updateCurrentUser({ twoFactorEnabled: true });
			addToast({ type: 'success', message: 'Two-factor authentication enabled' });
		} catch (err) {
			twoFactorError = getErrorMessage(err, 'Failed to verify code');
		} finally {
			twoFactorLoading = false;
		}
	}

	async function confirmTwoFactorDisable() {
		if (!twoFactorPassword || !twoFactorCode.trim()) {
			twoFactorError = 'Enter your password and a 2FA or backup code';
			return;
		}
		twoFactorLoading = true;
		twoFactorError = '';
		try {
			await api.disable2FA(twoFactorPassword, twoFactorCode.trim());
			updateCurrentUser({ twoFactorEnabled: false });
			addToast({ type: 'success', message: 'Two-factor authentication disabled' });
			closeTwoFactorModal();
		} catch (err) {
			twoFactorError = getErrorMessage(err, 'Failed to disable 2FA');
		} finally {
			twoFactorLoading = false;
		}
	}

	async function regenerateTwoFactorCodes() {
		if (!twoFactorPassword || !twoFactorCode.trim()) {
			twoFactorError = 'Enter your password and a 2FA or backup code';
			return;
		}
		twoFactorLoading = true;
		twoFactorError = '';
		try {
			const { backupCodes } = await api.regenerateBackupCodes(
				twoFactorPassword,
				twoFactorCode.trim()
			);
			twoFactorBackupCodes = backupCodes;
			twoFactorCode = '';
			twoFactorPassword = '';
			copiedBackupCodes = false;
			twoFactorView = 'backup-codes';
			addToast({ type: 'success', message: 'New backup codes generated' });
		} catch (err) {
			twoFactorError = getErrorMessage(err, 'Failed to regenerate backup codes');
		} finally {
			twoFactorLoading = false;
		}
	}

	async function copyBackupCodes() {
		try {
			await navigator.clipboard.writeText(twoFactorBackupCodes.join('\n'));
			copiedBackupCodes = true;
			setTimeout(() => (copiedBackupCodes = false), 2000);
		} catch {
			addToast({ type: 'error', message: 'Failed to copy backup codes' });
		}
	}

	function downloadBackupCodes() {
		const content = [
			'Zentra backup codes',
			`Generated for @${$currentUser?.username ?? 'account'}`,
			'',
			'Each code can be used once to sign in or manage 2FA.',
			'',
			...twoFactorBackupCodes
		].join('\n');
		const url = URL.createObjectURL(new Blob([content], { type: 'text/plain' }));
		const link = document.createElement('a');
		link.href = url;
		link.download = 'zentra-backup-codes.txt';
		link.click();
		URL.revokeObjectURL(url);
	}

	async function saveAppearanceSettings(mode: InstanceSelectorMode) {
		if (isSavingAppearance) return;
		isSavingAppearance = true;
		try {
			const existingSettings = ($userSettings?.settings ?? {}) as Record<string, unknown>;
			const updated = await api.updateUserSettings({
				settings: { ...existingSettings, instanceSelectorMode: mode }
			});
			applyUserSettings(updated);
			addToast({ type: 'success', message: 'Appearance updated' });
		} catch (err) {
			console.error('Failed to update appearance settings:', err);
			addToast({ type: 'error', message: getErrorMessage(err, 'Failed to update appearance settings') });
		} finally {
			isSavingAppearance = false;
		}
	}

	function handleInstanceSelectorModeChange(mode: InstanceSelectorMode) {
		if (mode === $instanceSelectorMode) return;
		instanceSelectorMode.set(mode);
		saveAppearanceSettings(mode);
	}

	async function handleCompactModeChange(enabled: boolean) {
		if (isSavingAppearance || enabled === $compactMode) return;
		isSavingAppearance = true;
		compactMode.set(enabled);
		try {
			const updated = await api.updateUserSettings({ compactMode: enabled });
			applyUserSettings(updated);
			addToast({ type: 'success', message: `Compact mode ${enabled ? 'enabled' : 'disabled'}` });
		} catch (err) {
			compactMode.set(!enabled);
			console.error('Failed to update compact mode:', err);
			addToast({ type: 'error', message: getErrorMessage(err, 'Failed to update compact mode') });
		} finally {
			isSavingAppearance = false;
		}
	}

	let developerModeEnabled = $derived(Boolean($userSettings?.settings?.developerMode));

	async function handleDeveloperModeChange(enabled: boolean) {
		if (isSavingDeveloperMode || enabled === developerModeEnabled) return;
		isSavingDeveloperMode = true;
		try {
			const existingSettings = ($userSettings?.settings ?? {}) as Record<string, unknown>;
			const updated = await api.updateUserSettings({
				settings: { ...existingSettings, developerMode: enabled }
			});
			applyUserSettings(updated);
			addToast({ type: 'success', message: `Developer mode ${enabled ? 'enabled' : 'disabled'}` });
		} catch (err) {
			console.error('Failed to update developer mode:', err);
			addToast({ type: 'error', message: getErrorMessage(err, 'Failed to update developer mode') });
		} finally {
			isSavingDeveloperMode = false;
		}
	}

	async function handleCopyCurrentUserId() {
		const userId = $currentUser?.id;
		if (!userId) {
			addToast({ type: 'warning', message: 'User ID unavailable' });
			return;
		}

		try {
			await navigator.clipboard.writeText(userId);
			addToast({ type: 'success', message: 'User ID copied' });
		} catch (err) {
			console.error('Failed to copy user ID:', err);
			addToast({ type: 'error', message: 'Failed to copy user ID' });
		}
	}

	function handleAvatarSelect(e: Event) {
		const input = e.target as HTMLInputElement;
		if (input.files && input.files[0]) {
			const file = input.files[0];

			if (!file.type.startsWith('image/')) {
				errors = { ...errors, avatar: 'Please select an image file' };
				return;
			}

			if (file.size > 5 * 1024 * 1024) {
				errors = { ...errors, avatar: 'Image must be less than 5MB' };
				return;
			}

			avatar = file;
			avatarPreview = URL.createObjectURL(file);
			delete errors.avatar;
		}
	}

	function removeAvatar() {
		avatar = null;
		avatarPreview = null;
		if (fileInputRef) fileInputRef.value = '';
	}

	function handleBannerSelect(e: Event) {
		const input = e.target as HTMLInputElement;
		if (input.files && input.files[0]) {
			const file = input.files[0];

			if (!file.type.startsWith('image/')) {
				errors = { ...errors, banner: 'Please select an image file' };
				return;
			}

			if (file.size > 10 * 1024 * 1024) {
				errors = { ...errors, banner: 'Image must be less than 10MB' };
				return;
			}

			banner = file;
			bannerPreview = URL.createObjectURL(file);
			delete errors.banner;
		}
	}

	function removeBanner() {
		banner = null;
		bannerPreview = null;
		if (bannerFileInputRef) bannerFileInputRef.value = '';
	}

	function validate(): boolean {
		const newErrors: Record<string, string> = {};

		if (displayName && displayName.length > 32) {
			newErrors.displayName = 'Display name must be less than 32 characters';
		}

		if (!username.trim()) {
			newErrors.username = 'Username is required';
		} else if (username.length < 3) {
			newErrors.username = 'Username must be at least 3 characters';
		} else if (username.length > 32) {
			newErrors.username = 'Username must be less than 32 characters';
		} else if (!/^[a-zA-Z0-9_]+$/.test(username)) {
			newErrors.username = 'Username can only contain letters, numbers, and underscores';
		}

		if (bio && bio.length > 200) {
			newErrors.bio = 'Bio must be less than 200 characters';
		}

		if (customStatus && customStatus.length > 128) {
			newErrors.customStatus = 'Custom status must be less than 128 characters';
		}

		errors = newErrors;
		return Object.keys(newErrors).length === 0;
	}

	async function handleSubmit() {
		if (!validate() || isSubmitting) return;

		isSubmitting = true;
		try {
			const user = await api.updateProfile({
				displayName: displayName.trim() || undefined,
				bio: bio.trim() || undefined,
				customStatus: customStatus.trim() || undefined
			});

			if (avatar) {
				try {
					const avatarUrl = await api.updateAvatar(avatar);
					user.avatarUrl = avatarUrl;
				} catch (err) {
					console.error('Failed to upload avatar:', err);
				}
			} else if (avatarPreview === null && $currentUser?.avatarUrl) {
				try {
					await api.removeAvatar();
					user.avatarUrl = null;
				} catch (err) {
					console.error('Failed to remove avatar:', err);
				}
			}

			if (banner) {
				try {
					const bannerUrl = await api.updateBanner(banner);
					user.bannerUrl = bannerUrl;
				} catch (err) {
					console.error('Failed to upload banner:', err);
				}
			} else if (bannerPreview === null && $currentUser?.bannerUrl) {
				try {
					await api.removeBanner();
					user.bannerUrl = null;
				} catch (err) {
					console.error('Failed to remove banner:', err);
				}
			}

			updateCurrentUser(user);
			updateMemberUser(user.id, user);
			updateDmUser(user.id, user);
			addToast({ type: 'success', message: 'Profile updated!' });
		} catch (err: unknown) {
			console.error('Failed to update profile:', err);
			errors = { submit: getErrorMessage(err, 'Failed to update profile. Please try again.') };
		} finally {
			isSubmitting = false;
		}
	}

	async function handleDeleteAccount() {
		const confirmed = confirm(
			'Are you absolutely sure you want to delete your account? This action cannot be undone.'
		);
		if (!confirmed) return;

		const doubleConfirmed = confirm(
			'This will permanently delete all your data. Type "DELETE" to confirm.'
		);
		if (!doubleConfirmed) return;

		try {
			await api.deleteAccount();
			logout({ removeSavedAccount: true });
			addToast({ type: 'success', message: 'Account deleted' });
			goto(resolve('/login'));
		} catch (err) {
			console.error('Failed to delete account:', err);
			addToast({ type: 'error', message: getErrorMessage(err, 'Failed to delete account') });
		}
	}

	async function handleLogout() {
		if (isLoggingOut) return;
		isLoggingOut = true;

		try {
			await api.logout();
			addToast({ type: 'success', message: 'Logged out' });
		} catch (err) {
			console.error('Failed to log out cleanly:', err);
			addToast({ type: 'warning', message: 'Logged out locally' });
		} finally {
			isLoggingOut = false;
			goto(resolve('/login'));
		}
	}

	function handleSwitchAccount(userId: string) {
		if (switchingAccountId) return;
		if ($currentUser?.id === userId) return;

		switchingAccountId = userId;
		try {
			const switched = switchActiveAccount(userId);
			if (!switched) {
				addToast({ type: 'error', message: 'Saved session expired. Please sign in again.' });
				return;
			}

			window.location.assign('/app');
		} finally {
			switchingAccountId = null;
		}
	}

	function handleRemoveSavedAccount(userId: string) {
		if (!$activeInstance) return;
		removeSavedAccount($activeInstance.id, userId);
		addToast({ type: 'info', message: 'Saved account removed' });
	}
</script>

<div class="flex-1 min-h-0 overflow-y-auto bg-background">
	<div class="max-w-7xl mx-auto px-6 py-6 md:px-8 md:py-8">
		<h1 class="text-2xl font-bold text-text-primary mb-6">Settings</h1>
		<div class="flex gap-6">
			<div class="w-40 space-y-1">
				<button onclick={() => activeTab = 'profile'} class="w-full text-left px-3 py-2 rounded-lg text-sm transition-colors {activeTab === 'profile' ? 'bg-surface-hover text-text-primary' : 'text-text-muted hover:text-text-primary hover:bg-surface'}">Profile</button>
				<button onclick={() => activeTab = 'account'} class="w-full text-left px-3 py-2 rounded-lg text-sm transition-colors {activeTab === 'account' ? 'bg-surface-hover text-text-primary' : 'text-text-muted hover:text-text-primary hover:bg-surface'}">Account</button>
				<button onclick={() => activeTab = 'appearance'} class="w-full text-left px-3 py-2 rounded-lg text-sm transition-colors {activeTab === 'appearance' ? 'bg-surface-hover text-text-primary' : 'text-text-muted hover:text-text-primary hover:bg-surface'}">Appearance</button>
				<button onclick={() => activeTab = 'developer'} class="w-full text-left px-3 py-2 rounded-lg text-sm transition-colors {activeTab === 'developer' ? 'bg-surface-hover text-text-primary' : 'text-text-muted hover:text-text-primary hover:bg-surface'}">Developer</button>
				<button onclick={() => activeTab = 'legal'} class="w-full text-left px-3 py-2 rounded-lg text-sm transition-colors {activeTab === 'legal' ? 'bg-surface-hover text-text-primary' : 'text-text-muted hover:text-text-primary hover:bg-surface'}">Legal</button>
				<p class="text-xs text-secondary px-3 pt-4">{platform}</p>
				<button onclick={() => activeTab = 'versions'} class="block text-xs text-secondary px-3 hover:text-text-primary transition-colors">v{__APP_VERSION__}</button>
				{#if isDesktop()}
					<button onclick={() => import('$lib/utils/update').then(m => m.checkForUpdates(true))} class="w-full mt-3 px-3 py-1.5 text-xs text-primary bg-primary/10 hover:bg-primary/20 rounded-lg transition-colors">
						Check for Updates
					</button>
				{/if}
			</div>

			<div class="flex-1 min-w-0">
				{#if activeTab === 'profile'}
					<input bind:this={fileInputRef} type="file" accept="image/*" onchange={handleAvatarSelect} class="hidden" />
					<input bind:this={bannerFileInputRef} type="file" accept="image/*" onchange={handleBannerSelect} class="hidden" />

					<div class="flex flex-col md:flex-row gap-6">
						<div class="flex-1 min-w-0">
							<form onsubmit={(e) => { e.preventDefault(); handleSubmit(); }} class="space-y-4">
								<Input label="Display Name" bind:value={displayName} placeholder="How you want to be shown" error={errors.displayName} maxlength={32} />
								<Input label="Username" bind:value={username} placeholder="your_username" error={errors.username} required maxlength={32} />
								<Textarea label="Bio" bind:value={bio} placeholder="Tell us about yourself" rows={3} maxlength={200} error={errors.bio} />
								<Input label="Custom Status" bind:value={customStatus} placeholder="What are you up to?" error={errors.customStatus} maxlength={128} />

								{#if errors.submit}<p class="text-sm text-error">{errors.submit}</p>{/if}

								<div class="flex justify-end pt-4">
									<Button type="submit" disabled={isSubmitting}>
										{#if isSubmitting}<Spinner size="sm" />Saving...{:else}Save Changes{/if}
									</Button>
								</div>
							</form>
						</div>

						<div class="w-75 shrink-0 hidden md:block">
							<div class="bg-background-secondary rounded-xl border border-border overflow-hidden bg-background sticky top-6">
								<!-- Banner -->
								<div onclick={() => bannerFileInputRef?.click()} role="button" tabindex="0" onkeydown={(e) => { if (e.key === 'Enter' || e.key === ' ') bannerFileInputRef?.click(); }} class="relative group cursor-pointer">
									{#if bannerPreview}
										<div class="h-26 bg-surface-hover overflow-hidden">
											<img src={bannerPreview} alt="" class="w-full h-full object-cover" />
										</div>
									{:else}
										<div class="h-24 bg-primary/20"></div>
									{/if}
									<div class="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-2">
										<Image size={20} class="text-white" />
										<span class="text-white text-sm font-medium">Change Banner</span>
									</div>
									{#if bannerPreview}
										<button type="button" onclick={(e) => { e.stopPropagation(); removeBanner(); }} class="absolute top-2 right-2 w-6 h-6 bg-error/80 hover:bg-error text-white rounded-full flex items-center justify-center transition-colors" aria-label="Remove banner">
											<X size={14} />
										</button>
									{/if}
								</div>

								<!-- Avatar -->
								<div class="flex items-start -mt-10 px-4">
									<div onclick={() => fileInputRef?.click()} role="button" tabindex="0" onkeydown={(e) => { if (e.key === 'Enter' || e.key === ' ') fileInputRef?.click(); }} class="relative group border-4 border-background-secondary rounded-full bg-background-secondary overflow-hidden shrink-0 cursor-pointer">
										{#if avatarPreview}
											<img src={avatarPreview} alt="" class="w-16 h-16 rounded-full object-cover" />
										{:else}
											<div class="w-16 h-16 rounded-full bg-linear-to-br from-primary/20 to-secondary/20 flex items-center justify-center text-xl font-medium text-primary">
												{previewInitials}
											</div>
										{/if}
										<div class="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity rounded-full flex items-center justify-center">
											<Image size={18} class="text-white" />
										</div>
										{#if avatarPreview}
											<button type="button" onclick={(e) => { e.stopPropagation(); removeAvatar(); }} class="absolute -top-1 -right-1 w-5 h-5 bg-error text-white rounded-full flex items-center justify-center" aria-label="Remove avatar">
												<X size={12} />
											</button>
										{/if}
									</div>
								</div>

								<!-- Content -->
								<div class="px-4 pb-4">
									<div class="mb-4">
										<h2 class="text-xl font-bold text-text-primary truncate">{displayName || username || 'User'}</h2>
										<p class="text-sm text-text-muted">@{username}</p>
									</div>

									{#if customStatus}
										<div class="mb-4 p-2 bg-background-tertiary rounded-lg text-sm text-text-secondary italic">{customStatus}</div>
									{/if}

									{#if bio}
										<div class="mb-4">
											<h3 class="text-xs font-bold uppercase text-text-muted mb-1">About Me</h3>
											<p class="text-sm text-text-secondary whitespace-pre-wrap">{bio}</p>
										</div>
									{/if}

									<div class="flex items-center gap-2 text-xs text-text-muted pt-2 border-t border-border">
										<Clock size={12} />
										<span>Member since {format(new Date($currentUser?.createdAt || new Date()), 'MMM d, yyyy')}</span>
									</div>
								</div>
							</div>
						</div>
					</div>
				{:else if activeTab === 'account'}
					<div class="space-y-6">
						<div>
							<h3 class="text-lg font-semibold text-text-primary mb-2">Session</h3>
							<p class="text-sm text-text-muted mb-3">Sign out from the current account on this device.</p>
							<Button variant="secondary" onclick={handleLogout} disabled={isLoggingOut}><LogOut size={16} />{isLoggingOut ? 'Logging out...' : 'Log Out'}</Button>
						</div>

						<div>
							<h3 class="text-lg font-semibold text-text-primary mb-2">Email</h3>
							<p class="text-text-muted">{$currentUser?.email || 'Not set'}</p>
						</div>

						<div>
							<h3 class="text-lg font-semibold text-text-primary mb-2">Password</h3>
							<Button variant="secondary" onclick={handlePasswordChange}>Change Password</Button>
						</div>

						<div>
							<h3 class="text-lg font-semibold text-text-primary mb-2">Two-Factor Authentication</h3>
							<p class="text-sm text-text-muted mb-2">{$currentUser?.twoFactorEnabled ? 'Two-factor authentication is enabled. Manage your authenticator and backup codes here.' : 'Add an extra layer of security to your account.'}</p>
							<Button variant="secondary" onclick={handleToggle2FA}>{$currentUser?.twoFactorEnabled ? 'Manage 2FA' : 'Enable 2FA'}</Button>
						</div>

						<div>
							<h3 class="text-lg font-semibold text-text-primary mb-2">Quick Account Switch</h3>
							<p class="text-sm text-text-muted mb-3">Switch instantly between saved accounts on this instance.</p>
							{#if $activeInstanceSavedAccounts.length > 0}
								<div class="space-y-2">
									{#each $activeInstanceSavedAccounts as account (account.userId)}
										<div class="flex items-center justify-between p-2 rounded-lg border border-border bg-surface">
											<div class="flex items-center gap-3 min-w-0">
												<Avatar src={account.avatarUrl} alt={account.displayName} size="sm" />
												<div class="min-w-0"><p class="text-sm text-text-primary truncate">{account.displayName}</p><p class="text-xs text-text-muted truncate">@{account.username}</p></div>
											</div>
											<div class="flex items-center gap-2">
												{#if account.userId === $currentUser?.id}
													<span class="text-xs px-2 py-1 rounded bg-primary/20 text-primary">Current</span>
												{:else}
													<button onclick={() => handleSwitchAccount(account.userId)} class="text-xs px-2 py-1 rounded bg-surface-hover text-text-primary hover:bg-surface-active" disabled={switchingAccountId !== null}>{switchingAccountId === account.userId ? 'Switching...' : 'Switch'}</button>
												{/if}
												<button onclick={() => handleRemoveSavedAccount(account.userId)} class="text-xs px-2 py-1 rounded text-text-muted hover:text-text-primary hover:bg-surface-hover" disabled={switchingAccountId !== null}>Remove</button>
											</div>
										</div>
									{/each}
								</div>
							{:else}
								<p class="text-sm text-text-muted">No saved accounts for this instance yet.</p>
							{/if}
						</div>

						<div class="pt-6 border-t border-border">
							<h3 class="text-lg font-semibold text-danger mb-2">Danger Zone</h3>
							<p class="text-sm text-text-muted mb-4">Once you delete your account, there is no going back. Please be certain.</p>
							<Button variant="danger" onclick={handleDeleteAccount}><Trash size={16} />Delete Account</Button>
						</div>
					</div>
				{:else if activeTab === 'appearance'}
					<div class="space-y-6">
						<div>
							<h3 class="text-lg font-semibold text-text-primary mb-2">Theme</h3>
							<p class="text-sm text-text-muted mb-4">Currently using dark theme (default)</p>
							<div class="flex gap-2">
								<button class="px-4 py-2 bg-surface border-2 border-primary rounded-lg text-sm text-text-primary">Dark</button>
								<button class="px-4 py-2 bg-surface border border-border rounded-lg text-sm text-text-muted opacity-50 cursor-not-allowed">Light (Coming soon)</button>
							</div>
						</div>
						<div>
							<h3 class="text-lg font-semibold text-text-primary mb-2">Compact Mode</h3>
							<p class="text-sm text-text-muted mb-4">Reduce spacing and show more content</p>
							<label class="flex items-center gap-3 cursor-pointer">
								<div class="relative">
									<input
										type="checkbox"
										class="sr-only peer"
										checked={$compactMode}
										onchange={(e) => handleCompactModeChange(e.currentTarget.checked)}
										disabled={isSavingAppearance}
									/>
									<div class="w-10 h-6 bg-surface-hover rounded-full transition-colors peer-checked:bg-primary"></div>
									<div class="absolute left-1 top-1 w-4 h-4 bg-white rounded-full transition-transform peer-checked:translate-x-4"></div>
								</div>
								<span class="text-text-primary">{$compactMode ? 'Enabled' : 'Disabled'}</span>
							</label>
						</div>
						<div>
							<h3 class="text-lg font-semibold text-text-primary mb-2">Instance Selector</h3>
							<p class="text-sm text-text-muted mb-4">Control when the instance selector is visible</p>
							<div class="flex flex-wrap gap-2">
								<button onclick={() => handleInstanceSelectorModeChange('disabled')} class="px-4 py-2 rounded-lg text-sm border transition-colors { $instanceSelectorMode === 'disabled' ? 'bg-primary text-background border-primary' : 'bg-surface border-border text-text-muted hover:text-text-primary hover:bg-surface-hover' }" aria-pressed={$instanceSelectorMode === 'disabled'} disabled={isSavingAppearance}>Disabled (default)</button>
								<button onclick={() => handleInstanceSelectorModeChange('auto')} class="px-4 py-2 rounded-lg text-sm border transition-colors { $instanceSelectorMode === 'auto' ? 'bg-primary text-background border-primary' : 'bg-surface border-border text-text-muted hover:text-text-primary hover:bg-surface-hover' }" aria-pressed={$instanceSelectorMode === 'auto'} disabled={isSavingAppearance}>Auto Hide</button>
								<button onclick={() => handleInstanceSelectorModeChange('show')} class="px-4 py-2 rounded-lg text-sm border transition-colors { $instanceSelectorMode === 'show' ? 'bg-primary text-background border-primary' : 'bg-surface border-border text-text-muted hover:text-text-primary hover:bg-surface-hover' }" aria-pressed={$instanceSelectorMode === 'show'} disabled={isSavingAppearance}>Show</button>
							</div>
						</div>
					</div>
				{:else if activeTab === 'developer'}
					<div class="space-y-6">
						<div>
							<h3 class="text-lg font-semibold text-text-primary mb-2">Your User ID</h3>
							<div class="flex items-center gap-2 p-2 rounded border border-border bg-surface"><p class="flex-1 text-sm text-text-primary truncate">{$currentUser?.id || 'Unavailable'}</p><Button variant="secondary" size="sm" onclick={handleCopyCurrentUserId}>Copy</Button></div>
						</div>
						<div>
							<h3 class="text-lg font-semibold text-text-primary mb-2">Developer Mode</h3>
							<p class="text-sm text-text-muted mb-4">Enable right-click and profile menu options for copying IDs.</p>
							<label class="flex items-center gap-3 cursor-pointer">
								<div class="relative">
									<input type="checkbox" class="sr-only peer" checked={developerModeEnabled} onchange={(e) => handleDeveloperModeChange((e.target as HTMLInputElement).checked)} disabled={isSavingDeveloperMode} />
									<div class="w-10 h-6 bg-surface-hover rounded-full transition-colors peer-checked:bg-primary"></div>
									<div class="absolute left-1 top-1 w-4 h-4 bg-white rounded-full transition-transform peer-checked:translate-x-4"></div>
								</div>
								<span class="text-text-primary">{developerModeEnabled ? 'Enabled' : 'Disabled'}</span>
							</label>
						</div>
						<div class="pt-4 border-t border-border">
							<p class="text-sm text-text-muted">When enabled, you can:<br />• Right-click a server to copy server ID<br />• Right-click a channel to copy channel ID<br />• Use the profile three-dot menu to copy user ID</p>
						</div>
					</div>
				{:else if activeTab === 'versions'}
					<div class="space-y-4">
						<div>
							<h3 class="text-lg font-semibold text-text-primary">Version History</h3>
							<p class="text-sm text-text-muted mt-1">Every version of the app, newest first.</p>
						</div>
						<div class="max-h-[calc(100vh-18rem)] overflow-y-auto rounded-xl border border-border bg-surface/40 divide-y divide-border">
							{#each changelogReleases as release (release.version)}
								<section class="p-4">
									<div class="flex items-center gap-2 mb-2">
										<span class="px-2 py-0.5 rounded-full bg-primary/10 text-primary text-xs font-semibold">v{release.version}</span>
										<time class="text-xs text-text-muted">{format(new Date(release.date), 'MMM d, yyyy')}</time>
										{#if unreadVersions.has(release.version)}
											<span class="ml-auto flex items-center gap-1 text-[11px] text-primary"><span class="w-1.5 h-1.5 rounded-full bg-primary"></span>New</span>
										{/if}
									</div>
									<ul class="space-y-1">
										{#each release.changes as change (`${change.hash}-${change.title}`)}
											<li>
												<a
													href={change.url}
													target="_blank"
													rel="noreferrer"
													class="flex items-start gap-2 text-sm text-text-secondary hover:text-text-primary transition-colors"
												>
													<span class="mt-0.5 shrink-0 px-1.5 py-0.5 rounded text-[10px] font-semibold uppercase {changelogTypeClass(change.type)}">{change.type}</span>
													<span class="min-w-0">{change.title}</span>
													<span class="ml-auto shrink-0 text-[10px] text-text-muted font-mono">{change.hash}</span>
												</a>
											</li>
										{/each}
									</ul>
								</section>
							{:else}
								<p class="p-6 text-sm text-text-muted">No version history available.</p>
							{/each}
						</div>
					</div>
				{:else if activeTab === 'legal'}
					<div class="space-y-6">
						<div>
							<h3 class="text-lg font-semibold text-text-primary mb-2">Policies</h3>
							<p class="text-sm text-text-muted mb-4">Review the Terms of Service and Privacy Policy for how the Service works and how data is handled.</p>
							<div class="flex flex-col gap-2"><a href={resolve("/terms")} class="text-primary hover:underline">Terms of Service</a><a href={resolve("/privacy")} class="text-primary hover:underline">Privacy Policy</a></div>
						</div>
						<div class="pt-6 border-t border-border"><h3 class="text-lg font-semibold text-text-primary mb-2">Contact</h3><p class="text-sm text-text-muted">For legal or privacy requests, contact contact@abstractmelon.net.</p></div>
					</div>
				{/if}
			</div>
		</div>
	</div>

	<Modal
		isOpen={twoFactorModalOpen}
		title={twoFactorTitle}
		size="sm"
		onclose={closeTwoFactorModal}
	>
		{#if twoFactorView === 'confirm'}
			<div class="space-y-4">
				<p class="text-sm text-text-secondary">
					Confirm your password to start setting up two-factor authentication.
				</p>
				<Input
					type="password"
					label="Password"
					bind:value={twoFactorPassword}
					autocomplete="current-password"
					onkeydown={(e) => e.key === 'Enter' && startTwoFactorSetup()}
				/>
				{#if twoFactorError}
					<p class="text-sm text-danger">{twoFactorError}</p>
				{/if}
				<div class="flex justify-end gap-2">
					<Button variant="ghost" onclick={closeTwoFactorModal}>Cancel</Button>
					<Button onclick={startTwoFactorSetup} loading={twoFactorLoading}>Continue</Button>
				</div>
			</div>
		{:else if twoFactorView === 'setup'}
			<div class="space-y-5">
				{#if !twoFactorSetup}
					<div class="flex justify-center py-8">
						{#if twoFactorError}
							<p class="text-sm text-danger">{twoFactorError}</p>
						{:else}
							<Spinner />
						{/if}
					</div>
				{:else}
					<div class="flex flex-col items-center gap-5 sm:flex-row sm:items-start">
						<img
							src={twoFactorSetup.qrCode}
							alt="QR code for your authenticator app"
							class="h-40 w-40 shrink-0 rounded-lg border border-border bg-white p-2"
						/>
						<div class="min-w-0 space-y-2 text-sm text-text-secondary">
							<p>Scan this QR code with an authenticator app like Aegis, 1Password or Google Authenticator.</p>
							<p class="text-text-muted">Can't scan it? Enter this key manually:</p>
							<code class="block rounded-lg border border-border bg-background px-3 py-2 font-mono text-xs break-all text-text-primary">{twoFactorSetup.secret}</code>
						</div>
					</div>
					<Input
						label="Verification code"
						bind:value={twoFactorCode}
						placeholder="000000"
						maxlength={6}
						autocomplete="one-time-code"
						onkeydown={(e) => e.key === 'Enter' && confirmTwoFactorSetup()}
					/>
					{#if twoFactorError}
						<p class="text-sm text-danger">{twoFactorError}</p>
					{/if}
				{/if}
				<div class="flex justify-end gap-2">
					<Button variant="ghost" onclick={closeTwoFactorModal}>Cancel</Button>
					<Button
						onclick={confirmTwoFactorSetup}
						loading={twoFactorLoading}
						disabled={!twoFactorSetup}
					>
						Verify and enable
					</Button>
				</div>
			</div>
		{:else if twoFactorView === 'backup-codes'}
			<div class="space-y-5">
				<p class="text-sm text-text-secondary">
					Store these codes somewhere safe. Each one can be used once if you lose
					access to your authenticator app. They won't be shown again.
				</p>
				<div
					class="grid grid-cols-2 gap-2 rounded-lg border border-border bg-background p-3 font-mono text-sm text-text-primary"
				>
					{#each twoFactorBackupCodes as backupCode (backupCode)}
						<span>{backupCode}</span>
					{/each}
				</div>
				<div class="flex flex-wrap justify-end gap-2">
					<Button variant="secondary" onclick={copyBackupCodes}>
						{#if copiedBackupCodes}<Check size={16} />Copied{:else}<Copy size={16} />Copy{/if}
					</Button>
					<Button variant="secondary" onclick={downloadBackupCodes}>
						<Download size={16} />Download
					</Button>
					<Button onclick={closeTwoFactorModal}>I saved my codes</Button>
				</div>
			</div>
		{:else if twoFactorView === 'disable'}
			<div class="space-y-4">
				<p class="text-sm text-text-secondary">
					Disabling 2FA makes your account less secure. Confirm with your password and a
					code from your authenticator app or a backup code.
				</p>
				<Input
					type="password"
					label="Password"
					bind:value={twoFactorPassword}
					autocomplete="current-password"
				/>
				<Input
					label="2FA or backup code"
					bind:value={twoFactorCode}
					placeholder="000000 or XXXX-XXXX-XXXX"
					autocomplete="one-time-code"
				/>
				{#if twoFactorError}
					<p class="text-sm text-danger">{twoFactorError}</p>
				{/if}
				<div class="flex justify-end gap-2">
					<Button variant="ghost" onclick={() => (twoFactorView = 'manage')}>Back</Button>
					<Button variant="danger" onclick={confirmTwoFactorDisable} loading={twoFactorLoading}>
						Disable 2FA
					</Button>
				</div>
			</div>
		{:else if twoFactorView === 'regenerate'}
			<div class="space-y-4">
				<p class="text-sm text-text-secondary">
					Your current backup codes stop working once new ones are generated. Confirm
					with your password and a code from your authenticator app or a backup code.
				</p>
				<Input
					type="password"
					label="Password"
					bind:value={twoFactorPassword}
					autocomplete="current-password"
				/>
				<Input
					label="2FA or backup code"
					bind:value={twoFactorCode}
					placeholder="000000 or XXXX-XXXX-XXXX"
					autocomplete="one-time-code"
				/>
				{#if twoFactorError}
					<p class="text-sm text-danger">{twoFactorError}</p>
				{/if}
				<div class="flex justify-end gap-2">
					<Button variant="ghost" onclick={() => (twoFactorView = 'manage')}>Back</Button>
					<Button onclick={regenerateTwoFactorCodes} loading={twoFactorLoading}>
						Generate new codes
					</Button>
				</div>
			</div>
		{:else}
			<div class="space-y-5">
				<div class="flex items-center gap-3 rounded-lg border border-border bg-background p-3">
					<ShieldCheck size={20} class="text-success" />
					<div>
						<p class="text-sm font-medium text-text-primary">Two-factor authentication is on</p>
						<p class="text-xs text-text-muted">
							You'll be asked for a code from your authenticator app when signing in.
						</p>
					</div>
				</div>
				<div class="flex flex-wrap gap-2">
					<Button
						variant="secondary"
						onclick={() => {
							twoFactorView = 'regenerate';
							twoFactorCode = '';
							twoFactorPassword = '';
							twoFactorError = '';
						}}
					>
						Regenerate backup codes
					</Button>
					<Button
						variant="danger"
						onclick={() => {
							twoFactorView = 'disable';
							twoFactorCode = '';
							twoFactorPassword = '';
							twoFactorError = '';
						}}
					>
						Disable 2FA
					</Button>
				</div>
			</div>
		{/if}
	</Modal>
</div>
