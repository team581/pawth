import { APIError } from 'better-auth/api';
import { HTTPException } from 'hono/http-exception';
import { cors } from 'hono/cors';
import { Hono, type Context } from 'hono';
import { zValidator } from '@hono/zod-validator';
import { accountAction, accountResponse, redirectResponse, successResponse } from './account.ts';
import { batch } from 'reylo';
import {
	deleteSession,
	deleteSessions,
	deleteAccessTokens,
	deleteRefreshTokens,
	deleteSourceSessions,
	revokeSession,
	unlinkAccount,
} from '../db/queries.ts';
import { oauthProviderAuthServerMetadata, oauthProviderOpenIdConfigMetadata } from '@better-auth/oauth-provider';
import { accounts, makeAuth, recordActivity, sourceUnavailable, validSession } from './auth.ts';
import { clients, type Env, issuer } from './config.ts';
import { key, profile } from './membership.ts';

const error = (status = 403) => Response.json({ error: 'Access denied' }, { status });
const endpoints = new Set([
	'/jwks',
	'/oauth2/authorize',
	'/oauth2/token',
	'/oauth2/revoke',
	'/oauth2/userinfo',
	'/callback/google',
	'/callback/slack',
	'/sign-out',
]);
const publicEndpoints = [
	'/.well-known/openid-configuration',
	'/.well-known/oauth-authorization-server',
	'/api/auth/jwks',
	'/api/auth/oauth2/token',
	'/api/auth/oauth2/userinfo',
	'/api/auth/oauth2/revoke',
];
type ApiEnv = { Bindings: Env; Variables: { auth: ReturnType<typeof makeAuth>; origin: string } };
const app = new Hono<ApiEnv>();
// Let the Worker error boundary report unexpected failures.
app.onError((err) => {
	if (err instanceof HTTPException) return err.getResponse();
	throw err;
});
app.use(async (c, next) => {
	const request = c.req.raw;
	const url = new URL(request.url);
	const origin = import.meta.env.DEV ? url.origin : issuer;
	if (url.origin !== origin) return error();
	if (!c.env.BETTER_AUTH_SECRET) return error(503);
	c.set('origin', origin);
	c.set('auth', makeAuth(c.env, origin, url.pathname === '/api/auth/oauth2/token' ? request.clone() : request));
	await next();
});

const clientCors = cors({
	origin: (origin) =>
		clients.some((client) => client.redirectUris.some((uri) => new URL(uri).origin === origin)) ? origin : null,
	allowMethods: ['GET', 'POST', 'OPTIONS'],
	allowHeaders: ['Authorization', 'Content-Type'],
});
for (const path of publicEndpoints) app.use(path, clientCors);

async function protocol(c: Context<ApiEnv>) {
	const request = c.req.raw;
	const env = c.env;
	const { origin, auth } = c.var;
	const url = new URL(request.url);
	const path = url.pathname.replace(/^\/api\/auth/, '');
	if (path.startsWith('/.well-known/')) {
		const metadata =
			path === '/.well-known/openid-configuration'
				? oauthProviderOpenIdConfigMetadata(auth)
				: path === '/.well-known/oauth-authorization-server'
					? oauthProviderAuthServerMetadata(auth)
					: null;
		if (!metadata) return error(404);
		const document = (await (await metadata(request)).json()) as Record<string, unknown>;
		delete document.introspection_endpoint;
		delete document.introspection_endpoint_auth_methods_supported;
		delete document.end_session_endpoint;
		document.claims_parameter_supported = false;
		return Response.json(document);
	}
	const headers = request.headers;

	if (endpoints.has(path)) {
		if (path === '/oauth2/authorize') {
			const q = url.searchParams;
			const client = clients.find((c) => c.id === q.get('client_id'));
			if (
				request.method !== 'GET' ||
				!client ||
				!client.redirectUris.includes(q.get('redirect_uri') ?? '') ||
				(q.get('scope')?.split(' ').includes('identities') && !client.identities) ||
				q.has('claims') ||
				q.has('resource') ||
				!q.get('scope')?.split(' ').includes('openid') ||
				[...q.keys()].some((k) => q.getAll(k).length !== 1)
			)
				return error(400);
			const existing = await auth.api.getSession({ headers, query: { disableRefresh: true } });
			if (existing) {
				const { session } = existing;
				const linked = await accounts(env, session.userId);
				if (validSession(session) && sourceUnavailable(linked, session.source ?? '')) return error(503);
				if (!validSession(session) || !profile(linked, session.source ?? '')) {
					await deleteSession.run(env.DB, { id: session.id });
					return Response.redirect(url.toString(), 303);
				}
				if (!profile(linked, session.source ?? '', client.requiredGroups))
					return Response.redirect(origin + '/?denied=1');
			}
		}
		if (path === '/oauth2/token' && !headers.get('content-type')?.startsWith('application/x-www-form-urlencoded'))
			return error(400);
		const response = await auth.handler(request);
		if (path.startsWith('/callback/')) {
			const location = response.headers.get('location');
			const params = location && new URL(location, origin).searchParams;
			if (params && params.get('error') === 'account_already_linked_to_different_user')
				return Response.redirect(origin + '/?failed=linked');
			if (response.status >= 400 || (params && params.has('error'))) return Response.redirect(origin + '/?failed=1');
		}
		return response;
	}

	return error(404);
}
app.get('/.well-known/*', protocol);
app.all('/api/auth/*', protocol);
app.notFound(() => error(404));

async function currentAccount(c: Context<ApiEnv>) {
	const env = c.env;
	const headers = c.req.raw.headers;
	const { auth } = c.var;
	const existing = await auth.api.getSession({ headers, query: { disableRefresh: true } });
	if (!existing) return null;
	const { session } = existing;
	const list = await accounts(env, session.userId);
	if (validSession(session) && sourceUnavailable(list, session.source ?? '')) return 'membership_unavailable' as const;
	const info = profile(list, session.source ?? '');
	if (!info || !validSession(session)) {
		await deleteSession.run(env.DB, { id: session.id });
		return null;
	}
	await recordActivity(env, session.id, session.updatedAt);
	const fresh = Date.now() - session.createdAt.getTime() < 600000;

	return { session, list, info, fresh };
}

const routes = app
	.get('/api/account', async (c) => {
		const account = await currentAccount(c);
		if (account === 'membership_unavailable') return c.json({ error: account }, 503);
		if (!account) return c.json(null);
		const { session, list, info } = account;
		let fresh = account.fresh;
		const { auth } = c.var;
		const headers = c.req.raw.headers;
		let sessions = [session];
		if (fresh) {
			try {
				sessions = await auth.api.listSessions({ headers });
			} catch (err) {
				// The session can cross the freshness threshold between the two checks.
				if (!(err instanceof APIError) || err.body?.code !== 'SESSION_NOT_FRESH') throw err;
				fresh = false;
			}
		}
		const result = accountResponse.safeParse({
			name: info.name,
			groups: info.groups,
			fresh,
			accounts: list.map((a) => ({
				id: a.id,
				provider: a.providerId,
				name: a.displayName,
				active: a.groups !== null,
				current: key(a) === session.source,
			})),
			sessions: sessions
				.filter(validSession)
				.map((s) => ({ id: s.id, created: s.createdAt.toISOString(), current: s.id === session.id })),
		});
		return result.success ? c.json(result.data) : c.json({ error: 'Invalid account' }, 500);
	})
	.post(
		'/api/account',
		async (c, next) => {
			if (c.req.header('origin') !== c.var.origin || c.req.header('content-type') !== 'application/json')
				return c.json({ error: 'Access denied' }, 403);
			await next();
		},
		zValidator('json', accountAction, (result, c) => {
			if (!result.success) return c.json({ error: 'Invalid action' }, 400);
		}),
		async (c) => {
			const body = c.req.valid('json');
			const { origin, auth } = c.var;
			const headers = c.req.raw.headers;
			const env = c.env;
			async function post(route: 'sign-in/social' | 'link-social' | 'sign-out', data: unknown) {
				const h = new Headers(headers);
				h.delete('content-length');
				const response = await auth.handler(
					new Request(origin + '/api/auth/' + route, { method: 'POST', headers: h, body: JSON.stringify(data) }),
				);
				if (!response.ok) return c.json({ error: 'Access denied' }, 403);
				const schema = route === 'sign-out' ? successResponse : redirectResponse;
				const result = schema.safeParse(await response.json().catch(() => null));
				if (!result.success) return c.json({ error: 'Invalid auth response' }, 502);
				for (const cookie of response.headers.getSetCookie()) c.header('Set-Cookie', cookie, { append: true });
				return c.json(result.data);
			}
			if (body.action === 'login') {
				return post('sign-in/social', {
					provider: body.provider,
					callbackURL: '/',
					newUserCallbackURL: '/?welcome=1',
					errorCallbackURL: '/?failed=1',
					disableRedirect: true,
					...(body.query ? { oauth_query: body.query } : {}),
				});
			}

			if (body.action === 'logout') {
				const existing = await auth.api.getSession({ headers, query: { disableRefresh: true } });
				if (!existing || !validSession(existing.session)) return c.json({ error: 'Access denied' }, 401);
				const { userId } = existing.session;
				await batch(env.DB, [
					deleteRefreshTokens.bindParams({ userId }),
					deleteAccessTokens.bindParams({ userId }),
					deleteSessions.bindParams({ userId }),
				]);
				return post('sign-out', {});
			}

			const account = await currentAccount(c);
			if (account === 'membership_unavailable') return c.json({ error: account }, 503);
			if (!account) return c.json({ error: 'Access denied' }, 401);
			const { session, list, fresh } = account;
			if (body.action === 'revoke') {
				await revokeSession.run(env.DB, { id: body.id, userId: session.userId });
				return c.json({ success: true } as const);
			}
			if (!fresh) return c.json({ error: 'Access denied' }, 403);
			if (body.action === 'link') {
				return post('link-social', {
					provider: body.provider,
					callbackURL: '/',
					errorCallbackURL: '/?failed=1',
					disableRedirect: true,
				});
			}
			if (body.action === 'unlink') {
				const linked = list.find((a) => a.id === body.id);
				const other = list.find((a) => a.id !== body.id && a.groups !== null);
				if (!linked || !other) return c.json({ error: 'Access denied' }, 403);
				const { userId } = session;
				const [removed] = await batch(env.DB, [
					unlinkAccount.bindParams({ userId, id: body.id, otherId: other.id }),
					deleteSourceSessions.bindParams({ userId, source: key(linked) }),
				]);
				return removed ? c.json({ success: true } as const) : c.json({ error: 'Access denied' }, 403);
			}
			return c.json({ error: 'Access denied' }, 400);
		},
	);
export type Api = typeof routes;
export const handle = app.fetch;
