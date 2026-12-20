<script lang="ts">
	import { X, Paperclip } from 'lucide-svelte';

	interface Props {
		attachments: File[];
		roundedTop: boolean;
		onRemove: (index: number) => void;
	}

	let { attachments, roundedTop, onRemove }: Props = $props();

	function isVideoFile(file: File): boolean {
		return file.type.toLowerCase().startsWith('video/');
	}

	function isAudioFile(file: File): boolean {
		return file.type.toLowerCase().startsWith('audio/');
	}
</script>

{#if attachments.length > 0}
	<div
		class="flex flex-wrap gap-2 px-4 py-2 bg-surface {roundedTop ? 'rounded-t-lg' : ''} border border-b-0 border-border"
	>
		{#each attachments as file, index (file.name + ':' + file.size + ':' + file.lastModified)}
			<div class="relative group">
				{#if file.type.startsWith('image/')}
					<div class="w-20 h-20 rounded bg-surface-hover overflow-hidden">
						<img src={URL.createObjectURL(file)} alt={file.name} class="w-full h-full object-cover" />
					</div>
				{:else if isVideoFile(file)}
					<div class="w-36 h-20 rounded bg-surface-hover overflow-hidden border border-border">
						<video
							src={URL.createObjectURL(file)}
							class="w-full h-full object-cover"
							muted
							playsinline
							preload="metadata"
						>
							<track kind="captions" />
						</video>
					</div>
				{:else if isAudioFile(file)}
					<div class="w-48 h-20 rounded bg-surface-hover border border-border px-2 py-1 flex flex-col justify-center gap-1">
						<div class="flex items-center gap-2 min-w-0">
							<Paperclip size={16} class="text-text-muted shrink-0" />
							<span class="text-[10px] text-text-muted truncate">{file.name}</span>
						</div>
						<audio src={URL.createObjectURL(file)} controls preload="metadata" class="w-full h-7"></audio>
					</div>
				{:else}
					<div class="w-20 h-20 rounded bg-surface-hover flex flex-col items-center justify-center p-2">
						<Paperclip size={20} class="text-text-muted mb-1" />
						<span class="text-[10px] text-text-muted truncate w-full text-center">{file.name}</span>
					</div>
				{/if}
				<div class="absolute bottom-1 left-1 right-1 flex justify-between items-center gap-1">
					<span class="text-[9px] text-text-muted bg-surface/80 px-1 rounded truncate max-w-[60%]">{file.name}</span>
					<span class="text-[9px] text-text-muted bg-surface/80 px-1 rounded shrink-0">
						{file.size < 1024 * 1024
							? (file.size / 1024).toFixed(0) + ' KB'
							: (file.size / (1024 * 1024)).toFixed(1) + ' MB'}
					</span>
				</div>
				<button
					onclick={() => onRemove(index)}
					class="absolute -top-1 -right-1 w-5 h-5 bg-error text-white rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity"
					aria-label="Remove attachment"
				>
					<X size={12} />
				</button>
			</div>
		{/each}
	</div>
{/if}
