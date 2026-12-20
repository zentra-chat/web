<script lang="ts">
	import { File } from 'lucide-svelte';
	import type { Attachment, Message } from '$lib/types';
	import { filePreviewOpen, filePreviewData } from '$lib/stores/ui';

	interface Props {
		message: Message;
		hasContent: boolean;
	}

	let { message, hasContent }: Props = $props();

	function handleFileClick(event: MouseEvent, attachment: Attachment) {
		const contentType = attachment.contentType || '';
		const previewableTypes = [
			'text/',
			'application/json',
			'application/javascript',
			'application/x-typescript'
		];
		const isPreviewable = previewableTypes.some((type) => contentType.startsWith(type));

		if (isPreviewable) {
			event.preventDefault();
			filePreviewData.set(attachment);
			filePreviewOpen.set(true);
		}
	}

	function formatFileSize(bytes: number): string {
		if (bytes < 1024) return `${bytes} B`;
		if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
		return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
	}

	function isVideoAttachment(attachment: Attachment): boolean {
		return (attachment.contentType || '').startsWith('video/');
	}

	function isAudioAttachment(attachment: Attachment): boolean {
		return (attachment.contentType || '').startsWith('audio/');
	}

	function getPreviewSite(url: string, siteName?: string | null): string {
		if (siteName && siteName.trim().length > 0) return siteName;
		try {
			return new URL(url).hostname;
		} catch {
			return url;
		}
	}
</script>

<!-- Link previews -->
{#if message.linkPreviews && message.linkPreviews.length > 0}
	<div class="mt-2 flex flex-col gap-2">
		{#each message.linkPreviews as preview (preview.url)}
			<a
				href={preview.url}
				target="_blank"
				rel="noopener noreferrer external"
				class="group/link-preview block max-w-xl rounded-lg border border-border bg-surface/60 hover:border-primary transition-colors"
			>
				<div class="p-3" class:flex={!!preview.imageUrl} class:gap-3={!!preview.imageUrl}>
					{#if preview.imageUrl}
						<img
							src={preview.imageUrl}
							alt={preview.title || getPreviewSite(preview.url, preview.siteName)}
							class="h-24 w-auto rounded-md object-cover border border-border"
						/>
					{/if}
					<div class={preview.imageUrl ? 'min-w-0' : ''}>
						<div class="flex items-center gap-2 text-xs text-text-muted">
							{#if preview.faviconUrl}
								<img src={preview.faviconUrl} alt="" class="h-4 w-4 rounded-sm" />
							{/if}
							<span class="truncate">{getPreviewSite(preview.url, preview.siteName)}</span>
						</div>
						{#if preview.title}
							<div class="mt-1 text-sm font-semibold text-text-primary truncate">
								{preview.title}
							</div>
						{/if}
						{#if preview.description}
							<p class="mt-1 text-xs text-text-muted">
								{preview.description}
							</p>
						{/if}
					</div>
				</div>
			</a>
		{/each}
	</div>
{/if}

<!-- Attachments -->
{#if message.attachments && message.attachments.length > 0}
	<div class="{hasContent ? 'mt-2' : ''} flex flex-wrap gap-2">
		{#each message.attachments as attachment (attachment.id)}
			{#if attachment.contentType?.startsWith('image/')}
				<a
					href={attachment.url}
					target="_blank"
					rel="noopener noreferrer external"
					class="block max-w-md rounded-lg overflow-hidden border border-border hover:border-primary transition-colors"
				>
					<img src={attachment.url} alt={attachment.filename} class="max-h-80 object-contain" />
				</a>
			{:else if isVideoAttachment(attachment)}
				<div class="w-full max-w-xl rounded-lg overflow-hidden border border-border bg-surface/60">
					<video
						src={attachment.url}
						controls
						playsinline
						preload="metadata"
						class="w-full max-h-100 bg-background"
					>
						<track kind="captions" />
						<a href={attachment.url} target="_blank" rel="noopener noreferrer external">
							{attachment.filename}
						</a>
					</video>
					<div class="px-3 py-2 border-t border-border">
						<p class="text-sm text-text-primary truncate">{attachment.filename}</p>
						<p class="text-xs text-text-muted">{formatFileSize(attachment.size)}</p>
					</div>
				</div>
			{:else if isAudioAttachment(attachment)}
				<div class="w-full max-w-xl p-3 bg-surface border border-border rounded-lg">
					<p class="text-sm text-text-primary truncate mb-2">{attachment.filename}</p>
					<audio src={attachment.url} controls preload="metadata" class="w-full">
						<a href={attachment.url} target="_blank" rel="noopener noreferrer external">
							{attachment.filename}
						</a>
					</audio>
					<p class="text-xs text-text-muted mt-2">{formatFileSize(attachment.size)}</p>
				</div>
			{:else}
				<a
					href={attachment.url}
					target="_blank"
					rel="noopener noreferrer external"
					class="flex items-center gap-2 p-3 bg-surface border border-border rounded-lg hover:border-primary transition-colors"
					onclick={(e) => handleFileClick(e, attachment)}
				>
					<File size={24} class="text-text-muted" />
					<div class="min-w-0">
						<p class="text-sm text-text-primary truncate">{attachment.filename}</p>
						<p class="text-xs text-text-muted">{formatFileSize(attachment.size)}</p>
					</div>
				</a>
			{/if}
		{/each}
	</div>
{/if}
