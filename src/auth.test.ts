import { saveMembership } from '../db/queries.ts';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { Miniflare } from 'miniflare';
import { expect, it, vi } from 'vite-plus/test';
import { createLocalJWKSet, jwtVerify, generateKeyPair, exportPKCS8, exportJWK, SignJWT } from 'jose';
import { hc, type InferRequestType } from 'hono/client';
import { type Api, handle } from './api.ts';
import { clients, issuer, type Env } from './config.ts';
import { fullMember, profile, key } from './membership.ts';
import { syncClients } from '../scripts/clients.ts';
import { migratedDatabase } from '../scripts/database.ts';
import { makeAuth, validSession } from './auth.ts';

const google = { providerId: 'google', accountId: 'g', displayName: 'Google', workspace: false, groups: ['students'] };
const slack = { providerId: 'slack', accountId: 's', displayName: 'Slack', workspace: false, groups: ['coaches'] };
it('uses eligible linked accounts without letting one rescue an invalid session', () => {
	expect(profile([google, slack], key(google), ['leadership', 'coaches'])).toEqual({
		name: 'Slack',
		slack_id: 's',
		groups: ['coaches', 'students'],
	});
	expect(profile([google, { ...slack, groups: null }], key(slack))).toBeNull();
	expect(profile([google, { ...slack, groups: null }], key(google), ['coaches'])).toBeNull();
});
it('requires a full active member of the correct Slack team', () => {
	const user = {
		team_id: 'T',
		id: 'S',
		deleted: false,
		is_bot: false,
		is_restricted: false,
		is_ultra_restricted: false,
	};
	expect(fullMember(user, 'T')).toBe(true);
	expect(fullMember(user, 'other')).toBe(false);
	for (const flag of ['deleted', 'is_bot', 'is_stranger', 'is_restricted', 'is_ultra_restricted'])
		expect(fullMember({ ...user, [flag]: true }, 'T')).toBe(false);
});
it('enforces expiry even for active sessions', () => {
	const now = Date.now();
	expect(
		validSession({ createdAt: now - 60 * 86400000, updatedAt: now - 31 * 86400000, expiresAt: now + 86400000 }),
	).toBe(false);
	expect(
		validSession({ createdAt: now - 60 * 86400000, updatedAt: now - 2 * 86400000, expiresAt: now + 86400000 }),
	).toBe(true);
	expect(validSession({ updatedAt: now, createdAt: now - 91 * 86400000, expiresAt: now + 86400000 })).toBe(false);
	expect(validSession({ updatedAt: now, createdAt: now - 86400000, expiresAt: now - 1 })).toBe(false);
});
const fixture = {
	id: 'fixture',
	name: 'Fixture',
	redirectUris: ['http://localhost:7777/callback'],
	development: true,
	identities: true,
};
it('syncs client changes repeatedly and re-enables returning clients', () => {
	using db = migratedDatabase(':memory:');
	const rows = db.prepare('SELECT clientId, name, disabled FROM oauthClient ORDER BY clientId');
	const other = { ...fixture, id: 'other' };
	const renamed = { ...fixture, name: "Team's app" };
	expect(() => syncClients([fixture, fixture])).toThrow('Duplicate client ID');
	db.exec(syncClients([fixture, other]));
	db.exec(syncClients([renamed]));
	db.exec(syncClients([renamed]));
	expect(rows.all()).toEqual([
		{ clientId: fixture.id, name: renamed.name, disabled: 0 },
		{ clientId: other.id, name: other.name, disabled: 1 },
	]);
	db.exec(syncClients([]));
	expect(rows.all().every((row) => row.disabled === 1)).toBe(true);
	db.exec(syncClients([other]));
	expect(rows.all()[1]?.disabled).toBe(0);
});
it('separates development and registered HTTPS callbacks', () => {
	for (const uri of ['http://localhost:5173/', 'https://*.example.org', 'http://example.org'])
		expect(() => syncClients([{ ...fixture, development: false, redirectUris: [uri] }])).toThrow();
});
it.each(['{', 'null', '{"action":"login","provider":"unknown"}', '{"action":"unlink"}', '{"action":"revoke","id":3}'])(
	'rejects malformed account actions before accessing a session (%s)',
	async (body) => {
		const origin = 'http://localhost:5173';
		const response = await handle(
			new Request(origin + '/api/account', {
				method: 'POST',
				headers: { origin, 'content-type': 'application/json' },
				body,
			}),
			{ BETTER_AUTH_SECRET: crypto.randomUUID() } as Env,
		);
		expect(response.status).toBe(400);
	},
);
it.each(['openid-configuration', 'oauth-authorization-server'])('serves %s without querying D1', async (document) => {
	const origin = 'http://localhost:5173';
	const DB = { prepare: vi.fn(), batch: vi.fn(), exec: vi.fn() };
	const response = await handle(new Request(origin + '/.well-known/' + document), {
		BETTER_AUTH_SECRET: crypto.randomUUID(),
		GOOGLE_CLIENT_ID: 'google',
		GOOGLE_CLIENT_SECRET: 'test',
		SLACK_CLIENT_ID: 'slack',
		SLACK_CLIENT_SECRET: 'test',
		DB,
	} as unknown as Env);
	expect(response.status).toBe(200);
	expect(await response.json()).toMatchObject({ issuer: origin, jwks_uri: origin + '/api/auth/jwks' });
	expect(DB.prepare).not.toHaveBeenCalled();
	expect(DB.batch).not.toHaveBeenCalled();
	expect(DB.exec).not.toHaveBeenCalled();
});
it.each([
	{ reason: 'logout', client: fixture, identities: true },
	{ reason: 'membership removal', client: clients.find((c) => c.id === 'doglog')!, identities: false },
	{ reason: 'malformed cached groups', client: fixture, identities: false },
	{ reason: 'concurrent refresh', client: fixture, identities: false },
	{ reason: 'lost refresh reply', client: fixture, identities: false },
	{ reason: 'unavailable membership', client: fixture, identities: false },
])(
	'authenticates a Slack member for $client.id and handles renewal after $reason',
	async ({ reason, client, identities }) => {
		const mf = new Miniflare({
			workers: [
				{
					config: {
						name: 'test',
						manifest: {
							mainModule: 'test.js',
							modulesRoot: process.cwd(),
							modules: { 'test.js': { type: 'esm', contents: 'export default {}' } },
						},
						compatibilityDate: '2026-12-01',
						env: { DB: { type: 'd1', name: 'test' } },
					},
				},
			],
		});
		const confidential = identities || client !== fixture;
		const secret = crypto.randomUUID();
		clients.push(fixture);
		const registrations = clients.map((c) =>
			c === client && confidential ? { ...c, secretHash: createHash('sha256').update(secret).digest('base64url') } : c,
		);
		try {
			if (client !== fixture) {
				expect(client).toHaveProperty('secretHash', expect.any(String));
				expect(client.redirectUris).toEqual(['https://api.doglog.studio/oauth/sso/581']);
			}
			const DB = (await mf.getD1Database('DB')) as unknown as D1Database;
			const { privateKey, publicKey } = await generateKeyPair('RS256', { extractable: true });
			const env = {
				GOOGLE_PRIVATE_KEY: await exportPKCS8(privateKey),
				GOOGLE_SERVICE_EMAIL: 'service@example.invalid',
				GOOGLE_ADMIN: 'admin@example.invalid',
				SLACK_LEADERSHIP_CHANNEL: undefined,
				SENTRY_DSN: undefined,
				DB,
				BETTER_AUTH_SECRET: crypto.randomUUID(),
				GOOGLE_CLIENT_ID: 'google',
				GOOGLE_CLIENT_SECRET: 'test',
				SLACK_CLIENT_ID: 'slack',
				SLACK_CLIENT_SECRET: 'test',
				SLACK_TEAM_ID: 'T',
				SLACK_BOT_TOKEN: 'test',
				SLACK_COACHES_CHANNEL: 'C',
			} satisfies Env;
			await DB.exec(
				readFileSync('db/migrations/0001.sql', 'utf8').trim().replaceAll('\n\n', '\n') +
					'\n' +
					syncClients(registrations),
			);
			const origin = client === fixture ? 'http://localhost:5173' : issuer;
			const context = await makeAuth(env, origin).$context;
			await context.explicitSchemaCheck!();
			const cookies = new Map<string, string>();
			async function send(path: string, body?: URLSearchParams | string, headers: Record<string, string> = {}) {
				const r = await handle(
					new Request(origin + path, {
						method: body ? 'POST' : 'GET',
						body,
						headers: { origin, cookie: [...cookies].map(([k, v]) => k + '=' + v).join('; '), ...headers },
					}),
					env,
				);
				for (const h of r.headers.getSetCookie()) {
					const [name, value] = h.split(';')[0]!.split('=');
					cookies.set(name!, value!);
				}
				return r;
			}
			let idToken = '';
			let slackDown = false;
			vi.stubGlobal('fetch', async (input: Request | string) => {
				const url = new URL(typeof input === 'string' ? input : (input.url ?? String(input)));
				const replies: Record<string, unknown> = {
					'/token': { access_token: 'test', token_type: 'Bearer', id_token: idToken },
					'/oauth2/v3/certs': { keys: [{ ...(await exportJWK(publicKey)), kid: 'test', alg: 'RS256' }] },
					'/admin/directory/v1/groups/students%40team581.com/members/g': { id: 'g', type: 'USER', status: 'ACTIVE' },
					'/api/openid.connect.token': { ok: true, access_token: 'fixture', token_type: 'Bearer' },
					'/api/openid.connect.userInfo': {
						ok: true,
						sub: 's',
						name: 'Sam',
						email: 'sam@example.invalid',
						email_verified: true,
						'https://slack.com/user_id': 's',
						'https://slack.com/team_id': 'T',
					},
					'/api/users.info': {
						ok: true,
						user: {
							team_id: 'T',
							id: 's',
							deleted: false,
							is_bot: false,
							is_restricted: false,
							is_ultra_restricted: false,
						},
					},
					'/api/conversations.members': { ok: true, members: ['s'] },
				};
				if (slackDown && url.pathname.startsWith('/api/')) return new Response(null, { status: 500 });
				if (!replies[url.pathname]) throw Error(url.pathname);
				return Response.json(replies[url.pathname]);
			});
			const verifier = 'x'.repeat(56);
			const params = new URLSearchParams({
				response_type: 'code',
				scope: 'openid offline_access' + (identities ? ' identities' : ''),
				client_id: client.id,
				redirect_uri: client.redirectUris[0]!,
				code_challenge_method: 'S256',
				code_challenge: Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))).toString(
					'base64url',
				),
				state: 'test',
				nonce: 'test-nonce',
			});
			const endpoint = '/api/auth/oauth2/';
			expect((await send(endpoint + 'authorize?' + params + '&claims=email')).status).toBe(400);
			const api = hc<Api>(origin, {
				fetch: (url: RequestInfo | URL, init?: RequestInit) =>
					send(new URL(String(url)).pathname, init?.body?.toString(), Object.fromEntries(new Headers(init?.headers))),
			}).api.account;
			async function redirect(json: InferRequestType<typeof api.$post>['json']) {
				const response = await api.$post({ json });
				expect(response.status).toBe(200);
				const data = await response.json();
				if (!('url' in data)) throw Error('Expected a provider redirect');
				return new URL(data.url);
			}
			const start = await send(endpoint + 'authorize?' + params, undefined, {
				accept: 'text/html',
				'sec-fetch-mode': 'navigate',
			});
			const query = new URL(start.headers.get('location')!, origin).search.slice(1);
			expect(query).toContain('sig=');
			const login = await redirect({ action: 'login', provider: 'slack', query });
			const state = login.searchParams.get('state');
			const callback = await send('/api/auth/callback/slack?code=fixture&state=' + state, undefined, {
				accept: 'text/html',
				'sec-fetch-mode': 'navigate',
			});
			expect(callback.headers.get('location')).toContain(client.redirectUris[0] + '?code=');
			expect(await (await api.$get()).json()).toMatchObject({ name: 'Sam', groups: ['coaches'] });
			async function connectGoogle(subject: string) {
				const url = await redirect({ action: 'link', provider: 'google' });
				idToken = await new SignJWT({
					email: subject + '@example.invalid',
					name: 'Personal',
					email_verified: true,
					nonce: url.searchParams.get('nonce') ?? undefined,
				})
					.setProtectedHeader({ alg: 'RS256', kid: 'test' })
					.setSubject(subject)
					.setAudience('google')
					.setIssuer('https://accounts.google.com')
					.setIssuedAt()
					.setExpirationTime('5m')
					.sign(privateKey);
				return send('/api/auth/callback/google?code=test&state=' + url.searchParams.get('state'));
			}
			const linked = await connectGoogle('g');
			expect(linked.headers.get('location')).not.toContain('failed');
			const response = await api.$get();
			if (!response.ok) throw Error('Account request failed');
			const portal = await response.json();
			if (!portal) throw Error('Expected signed-in account');
			expect(portal).toMatchObject({ name: 'Sam', groups: ['coaches', 'students'] });
			if (reason === 'logout') {
				await DB.prepare(
					"INSERT INTO user (id,name,email,emailVerified,createdAt,updatedAt) VALUES ('other','Fixture','taken@example.invalid',1,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)",
				).run();
				await DB.prepare(
					"INSERT INTO account (id,accountId,providerId,userId,createdAt,updatedAt) VALUES ('fixture','taken','google','other',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)",
				).run();
				await saveMembership.run(DB, { identity: 'google:taken', groups: '["students"]', checked: Date.now() });
				const conflict = await connectGoogle('taken');
				expect(conflict.headers.get('location')).toBe(origin + '/?failed=linked');
				expect(await (await api.$get()).json()).toMatchObject({ accounts: portal.accounts, fresh: true });
			}
			const id = portal.accounts.find((a) => a.provider === 'google')!.id;
			expect((await api.$post({ json: { action: 'unlink', id } })).ok).toBe(true);
			const grant = await send(endpoint + 'authorize?' + params, undefined, {
				accept: 'text/html',
				'sec-fetch-mode': 'navigate',
			});
			const code = new URL(grant.headers.get('location')!).searchParams.get('code')!;
			const token = (data: Record<string, string>) =>
				send(
					endpoint + 'token',
					new URLSearchParams(confidential ? data : { client_id: client.id, ...data }),
					confidential
						? { authorization: 'Basic ' + btoa(client.id + ':' + secret) }
						: { origin: 'http://localhost:7777', cookie: '' },
				);
			const initial = await token({
				grant_type: 'authorization_code',
				code,
				code_verifier: verifier,
				redirect_uri: client.redirectUris[0]!,
			});
			expect(initial.status).toBe(200);
			expect(
				(await send(endpoint + 'userinfo', undefined, { origin: 'http://localhost:7777' })).headers.get(
					'access-control-allow-origin',
				),
			).toBe('http://localhost:7777');
			const t = (await initial.json()) as { id_token: string; access_token: string; refresh_token: string };
			const jwks = (await (await send('/api/auth/jwks')).json()) as Parameters<typeof createLocalJWKSet>[0];
			const { payload } = await jwtVerify(t.id_token, createLocalJWKSet(jwks), { issuer: origin, audience: client.id });
			expect(payload.nonce).toBe('test-nonce');
			expect(payload.groups).toEqual(['coaches']);
			expect(payload.slack_id).toBe(identities ? 's' : undefined);
			for (const k of ['email', 'email_verified', 'picture', 'google_ids']) expect(payload).not.toHaveProperty(k);
			expect(
				await (await send(endpoint + 'userinfo', undefined, { authorization: 'Bearer ' + t.access_token })).json(),
			).toEqual({ sub: payload.sub, name: 'Sam', groups: ['coaches'], ...(identities ? { slack_id: 's' } : {}) });
			await saveMembership.run(DB, { identity: key(slack), groups: '[]', checked: Date.now() });
			const refreshed = await token({ grant_type: 'refresh_token', refresh_token: t.refresh_token });
			expect(refreshed.status).toBe(200);
			const next = (await refreshed.json()) as { refresh_token: string; id_token: string };
			expect(payload.sub).toBeTruthy();
			const renewed = await jwtVerify(next.id_token, createLocalJWKSet(jwks), { issuer: origin, audience: client.id });
			expect(renewed.payload).toMatchObject({ sub: payload.sub, groups: [] });
			if (reason === 'concurrent refresh') {
				const refresh = () => token({ grant_type: 'refresh_token', refresh_token: next.refresh_token });
				const responses = (await Promise.all([refresh(), refresh()])).filter((r) => r.ok);
				expect(responses.length).toBeGreaterThan(0);
				const tokens = await Promise.all(responses.map(async (r) => ((await r.json()) as typeof next).refresh_token));
				expect(new Set(tokens).size).toBe(1);
				expect((await token({ grant_type: 'refresh_token', refresh_token: tokens[0]! })).ok).toBe(true);
				return;
			}
			if (reason === 'lost refresh reply') {
				const repeated = await token({ grant_type: 'refresh_token', refresh_token: t.refresh_token });
				expect(repeated.status).toBe(200);
				expect(await repeated.json()).toMatchObject({ refresh_token: next.refresh_token, id_token: next.id_token });
				const later = await token({ grant_type: 'refresh_token', refresh_token: next.refresh_token });
				expect(later.status).toBe(200);
				const { refresh_token: latest } = (await later.json()) as typeof next;
				await DB.prepare('UPDATE oauthRefreshToken SET rotationReplayExpiresAt = ? WHERE rotatedAt IS NOT NULL')
					.bind(new Date(Date.now() - 1000).toISOString())
					.run();
				expect((await token({ grant_type: 'refresh_token', refresh_token: next.refresh_token })).status).toBe(400);
				expect((await token({ grant_type: 'refresh_token', refresh_token: latest })).status).toBe(400);
				return;
			}
			if (reason === 'unavailable membership') {
				const cached = (checked: number, groups: string | null = '[]') =>
					saveMembership.run(DB, { identity: key(slack), groups, checked });
				await cached(0);
				slackDown = true;
				const refresh = () => token({ grant_type: 'refresh_token', refresh_token: next.refresh_token });
				expect((await refresh()).status).toBe(503);
				const unavailable = await api.$get();
				expect(unavailable.status).toBe(503);
				expect(await unavailable.json()).toMatchObject({ error: 'membership_unavailable' });
				expect((await send(endpoint + 'authorize?' + params)).status).toBe(503);
				slackDown = false;
				const recovered = await refresh();
				expect(recovered.status).toBe(200);
				const latest = (await recovered.json()) as typeof next;
				expect(await (await api.$get()).json()).toMatchObject({ name: 'Sam' });
				await cached(0);
				slackDown = true;
				expect((await api.$post({ json: { action: 'logout' } })).ok).toBe(true);
				expect(await (await api.$get()).json()).toBeNull();
				expect((await token({ grant_type: 'refresh_token', refresh_token: latest.refresh_token })).status).toBe(400);
				return;
			}
			if (reason === 'membership removal' || reason === 'malformed cached groups') {
				await saveMembership.run(DB, {
					identity: key(slack),
					groups: reason === 'membership removal' ? null : '["coaches",false]',
					checked: Date.now(),
				});
			} else {
				await DB.prepare('UPDATE session SET createdAt = ? WHERE id = ?')
					.bind(new Date(Date.now() - 601000).toISOString(), portal.sessions.find((s) => s.current)!.id)
					.run();
				const stale = await api.$get();
				expect(stale.status).toBe(200);
				expect(await stale.json()).toMatchObject({
					name: 'Sam',
					fresh: false,
					sessions: [{ current: true }],
				});
				expect((await api.$post({ json: { action: 'link', provider: 'google' } })).status).toBe(403);
				expect((await api.$post({ json: { action: 'logout' } })).ok).toBe(true);
			}
			expect((await token({ grant_type: 'refresh_token', refresh_token: next.refresh_token })).ok).toBe(false);
		} finally {
			clients.pop();
			vi.unstubAllGlobals();
			await mf.dispose();
		}
	},
	15000,
);
