import start from '@tanstack/react-start/server-entry';
import { withSentry } from '@sentry/cloudflare';
import { handle } from './api';
import type { Env } from './config';
export default withSentry(
	(env: Env) => ({
		dsn: env.SENTRY_DSN,
		enabled: !!env.SENTRY_DSN,
		environment: import.meta.env.DEV ? 'development' : 'production',
		release: import.meta.env.VITE_SENTRY_RELEASE,
		tracesSampleRate: import.meta.env.DEV ? 1 : 0.1,
		tracePropagationTargets: [],
		dataCollection: {
			userInfo: false,
			cookies: false,
			httpHeaders: false,
			urlQueryParams: false,
			stackFrameVariables: false,
		},
		beforeSendSpan(span) {
			// Directory and OAuth URLs can contain member IDs and credentials.
			const op = span.attributes['sentry.op'];
			span.name = span.is_segment ? 'Pawth request' : typeof op === 'string' ? op : 'Worker operation';
			span.attributes = Object.fromEntries(
				Object.entries(span.attributes).filter(([key]) =>
					['sentry.op', 'sentry.origin', 'http.response.status_code', 'http.request.method'].includes(key),
				),
			);
			return span;
		},
		beforeSend(event) {
			delete event.request;
			delete event.user;
			delete event.breadcrumbs;
			return event;
		},
	}),
	{
		async fetch(request: Request, env: Env) {
			const path = new URL(request.url).pathname;
			const res =
				path.startsWith('/api/') || path.startsWith('/.well-known/')
					? await handle(request, env)
					: await start.fetch(request);
			const response = new Response(res.body, res);
			response.headers.set('Cache-Control', 'no-store');
			response.headers.set('Referrer-Policy', 'no-referrer');
			response.headers.set('X-Frame-Options', 'DENY');
			return response;
		},
	},
);
