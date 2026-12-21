import tailwindcss from '@tailwindcss/vite';
import { sveltekit } from '@sveltejs/kit/vite';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { defineConfig } from 'vite';

function formatVersion(date: Date): string {
	const y = date.getUTCFullYear();
	const m = String(date.getUTCMonth() + 1).padStart(2, '0');
	const day = String(date.getUTCDate()).padStart(2, '0');
	const h = String(date.getUTCHours()).padStart(2, '0');
	const min = String(date.getUTCMinutes()).padStart(2, '0');
	return `${y}.${m}.${day}.${h}${min}`;
}

function getVersion(): string {
	try {
		const stdout = execSync('git log -1 --format="%ct" HEAD', { encoding: 'utf-8' }).trim();
		return formatVersion(new Date(parseInt(stdout, 10) * 1000));
	} catch {
		return '0.0.0';
	}
}

interface ChangelogChange {
	type: string;
	title: string;
	hash: string;
	url: string;
}

interface ChangelogRelease {
	version: string;
	date: string;
	changes: ChangelogChange[];
}

// The web frontend repository, used for commit links. ZENTRA_REPO_URL lets a
// fork point at its own repository.
const repoUrl = (process.env.ZENTRA_REPO_URL?.trim() || 'https://github.com/zentra-chat/web').replace(
	/\/+$/,
	''
);

// Builds the changelog from the git history. Commits are grouped by day, and
// each group is labelled with the version of its newest commit, so the newest
// release always matches __APP_VERSION__.
function getChangelog(): ChangelogRelease[] {
	try {
		const stdout = execSync('git log --no-merges -n 5000 --format=%H%x1f%ct%x1f%s%x1e', {
			encoding: 'utf-8',
			maxBuffer: 32 * 1024 * 1024
		});

		const releases = new Map<string, ChangelogRelease>();

		for (const record of stdout.split('\x1e')) {
			const line = record.trim();
			if (!line) continue;

			const [hash, rawTimestamp, ...subjectParts] = line.split('\x1f');
			const subject = subjectParts.join('\x1f').trim();
			if (!hash || !rawTimestamp || !subject) continue;

			const date = new Date(parseInt(rawTimestamp, 10) * 1000);
			const dayKey = date.toISOString().slice(0, 10);
			const version = formatVersion(date);

			let release = releases.get(dayKey);
			if (!release) {
				release = { version, date: date.toISOString(), changes: [] };
				releases.set(dayKey, release);
			} else if (version > release.version) {
				// git log is newest first, but keep the guarantee explicit.
				release.version = version;
				release.date = date.toISOString();
			}

			const match = subject.match(/^(\w+)(?:\([^)]*\))?!?:\s*(.+)$/);
			const shortHash = hash.slice(0, 7);
			release.changes.push({
				type: match ? match[1].toLowerCase() : 'other',
				title: match ? match[2] : subject,
				hash: shortHash,
				url: `${repoUrl}/commit/${shortHash}`
			});
		}

		return Array.from(releases.values()).sort((a, b) => (a.version < b.version ? 1 : -1));
	} catch {
		return [];
	}
}

const pluginSdkPath = process.env.ZENTRA_PLUGIN_SDK_PATH?.trim();
const useLocalPluginSdk = Boolean(pluginSdkPath) && process.env.NODE_ENV !== 'production';
const localPluginSdkRoot = useLocalPluginSdk
	? path.resolve(process.cwd(), pluginSdkPath as string)
	: '';

const pluginSdkAlias = useLocalPluginSdk
	? {
			'@zentra/plugin-sdk/runtime': path.join(localPluginSdkRoot, 'src/runtime.ts'),
			'@zentra/plugin-sdk': path.join(localPluginSdkRoot, 'src'),
			'@zentra-chat/plugin-sdk/runtime': path.join(localPluginSdkRoot, 'src/runtime.ts'),
			'@zentra-chat/plugin-sdk': path.join(localPluginSdkRoot, 'src')
		}
	: {
			'@zentra/plugin-sdk/runtime': '@zentra-chat/plugin-sdk/runtime',
			'@zentra/plugin-sdk': '@zentra-chat/plugin-sdk'
		};

const fsAllow = useLocalPluginSdk ? ['.', '..', localPluginSdkRoot] : ['.', '..'];

export default defineConfig({
	define: {
		__APP_VERSION__: JSON.stringify(getVersion()),
		__CHANGELOG__: JSON.stringify(getChangelog())
	},
	plugins: [tailwindcss(), sveltekit()],
	resolve: {
		alias: {
			...pluginSdkAlias
		}
	},
	server: {
		fs: {
			allow: fsAllow
		}
	},
	build: {
		rollupOptions: {
			external: ['@tauri-apps/api', '@tauri-apps/api/window', '@tauri-apps/plugin-notification']
		}
	},
	optimizeDeps: {
		include: ['@emoji-mart/data', 'markdown-it', 'markdown-it-ins'],
		exclude: ['@tauri-apps/api']
	}
});
