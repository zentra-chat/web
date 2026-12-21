// See https://svelte.dev/docs/kit/types#app.d.ts
// for information about these interfaces
import type { ChangelogRelease } from '$lib/types';

declare global {
	// Injected by vite.config.ts at build time.
	const __APP_VERSION__: string;
	const __CHANGELOG__: ChangelogRelease[];

	namespace App {
		interface Error {
			status: number;
			message: string;
		}
		// interface Locals {}
		// interface PageData {}
		// interface PageState {}
		// interface Platform {}
	}

	interface Window {
		__ZENTRA_WAYLAND__?: boolean;
		turnstile?: {
			render: (
				element: HTMLElement,
				options: {
					sitekey: string;
					callback?: (token: string) => void;
					'expired-callback'?: () => void;
					'error-callback'?: (errorCode?: string) => void;
				}
			) => string;
			reset: (widgetId?: string) => void;
			remove?: (widgetId: string) => void;
		};
	}
}

declare module 'markdown-it';
declare module 'markdown-it-ins';

export {};
