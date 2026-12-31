import { z } from 'zod';
import {
	listAccounts,
	getRefreshGrant,
	getAccessGrant,
	getSession,
	deleteSession,
	updateAccount,
	touchSession,
} from '../db/queries.ts';
import { betterAuth } from 'better-auth';
import { APIError } from 'better-auth/api';
import { jwt } from 'better-auth/plugins';
import { oauthProvider } from '@better-auth/oauth-provider';
import { clients, issuer, type Env } from './config.ts';
import { key, membership, profile, type Identity } from './membership.ts';
import { base64url } from 'jose';

const day = 86400;
const googleProfile = z.object({
	sub: z.string().min(1),
	email_verified: z.boolean(),
	name: z.string(),
	hd: z.string().optional(),
});
const slackProfile = z.object({
	'https://slack.com/team_id': z.string().min(1),
	'https://slack.com/user_id': z.string().min(1),
	name: z.string(),
});
function deny(): never {
	throw new APIError('FORBIDDEN', { message: 'Sign in with an eligible Team 581 account.' });
}
export async function accounts(env: Env, userId: string) {
	const rows = await listAccounts.run(env.DB, { userId });
	return Promise.all(
		rows.map(async (row) => {
			const account = { ...row, displayName: row.displayName ?? '', workspace: row.workspace === 1 };
			// An unavailable account grants nothing for now, but unlike an ineligible one it must not end a session.
			return membership(env, account).then(
				(groups) => Object.assign(account, { groups, unavailable: false }),
				() => Object.assign(account, { groups: null, unavailable: true }),
			);
		}),
	);
}
/** Whether the session's own account couldn't be checked, so nothing is known about its eligibility. */
export function sourceUnavailable(linked: Awaited<ReturnType<typeof accounts>>, source: string) {
	return linked.some((a) => a.unavailable && key(a) === source);
}
async function digest(value: string) {
	return base64url.encode(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))));
}
export function makeAuth(env: Env, origin = issuer, request?: Pick<Request, 'headers' | 'formData'>) {
	// Each callback creates a new auth instance. Only the verified upstream profile can set the session source.
	let incoming: Identity | undefined;
	async function verify(a: Identity) {
		if (!(await membership(env, a).catch(() => null))) deny();
		incoming = a;
		return { name: a.displayName };
	}
	// Offline grants survive Better Auth logout. Require the original live session on every exchange.
	async function sessionFor(token: string, refresh: boolean) {
		const query = refresh ? getRefreshGrant : getAccessGrant;
		return query.run(env.DB, { token: await digest(token) });
	}
	async function resolve(userId: string, sid?: string | null, required?: string[]) {
		if (!sid) deny();
		const session = await getSession.run(env.DB, { id: sid, userId });
		if (!session?.source || !validSession(session)) deny();
		const linked = await accounts(env, userId);
		if (sourceUnavailable(linked, session.source))
			throw new APIError('SERVICE_UNAVAILABLE', { message: 'Membership cannot be checked. Try again shortly.' });
		if (!profile(linked, session.source)) {
			await deleteSession.run(env.DB, { id: sid });
			deny();
		}
		const result = profile(linked, session.source, required);
		if (!result) deny();
		await recordActivity(env, sid, session.updatedAt);
		return result;
	}
	let issued: Awaited<ReturnType<typeof resolve>> | undefined;
	function claims(info: NonNullable<typeof issued>, scopes: string[]) {
		return {
			name: info.name,
			groups: info.groups,
			...(scopes.includes('identities') && info.slack_id ? { slack_id: info.slack_id } : {}),
		};
	}
	return betterAuth({
		appName: 'Pawth',
		baseURL: origin,
		secret: env.BETTER_AUTH_SECRET,
		database: env.DB,
		// Auth instances are request-scoped. Validate migrations in tests instead of inspecting D1 on each request.
		advanced: { database: { validateSchema: false } },
		disabledPaths: ['/token'],
		session: {
			expiresIn: 90 * day,
			disableSessionRefresh: true,
			freshAge: 600,
			additionalFields: { source: { type: 'string', input: false, required: false } },
		},
		account: {
			encryptOAuthTokens: true,
			accountLinking: { enabled: true, disableImplicitLinking: true, allowDifferentEmails: true },
			additionalFields: {
				displayName: { type: 'string', input: false, required: false },
				workspace: { type: 'boolean', input: false, required: false },
			},
		},
		databaseHooks: {
			account: {
				create: {
					before: async (a) => {
						if (!incoming || key(a) !== key(incoming)) deny();
						return { data: { ...a, displayName: incoming.displayName, workspace: incoming.workspace } };
					},
				},
			},
			session: {
				create: {
					before: async (s) => {
						if (!incoming) deny();
						await updateAccount.run(env.DB, {
							displayName: incoming.displayName,
							workspace: Number(incoming.workspace),
							userId: s.userId,
							providerId: incoming.providerId,
							accountId: incoming.accountId,
						});
						return { data: { ...s, source: key(incoming) } };
					},
				},
			},
		},
		socialProviders: {
			google: {
				clientId: env.GOOGLE_CLIENT_ID,
				clientSecret: env.GOOGLE_CLIENT_SECRET,
				prompt: 'select_account',
				mapProfileToUser: (raw) => {
					const { success, data: p } = googleProfile.safeParse(raw);
					if (!success || !p.email_verified) deny();
					return verify({
						accountId: p.sub,
						providerId: 'google',
						displayName: p.name,
						workspace: p.hd === 'team581.com',
					});
				},
			},
			slack: {
				clientId: env.SLACK_CLIENT_ID,
				clientSecret: env.SLACK_CLIENT_SECRET,
				mapProfileToUser: (raw) => {
					const { success, data: p } = slackProfile.safeParse(raw);
					if (!success || p['https://slack.com/team_id'] !== env.SLACK_TEAM_ID) deny();
					return verify({
						accountId: p['https://slack.com/user_id'],
						providerId: 'slack',
						displayName: p.name,
						workspace: false,
					});
				},
			},
		},
		plugins: [
			jwt({ disableSettingJwtHeader: true, jwt: { issuer: origin }, jwks: { keyPairConfig: { alg: 'RS256' } } }),
			oauthProvider({
				loginPage: '/',
				consentPage: '/denied',
				scopes: ['openid', 'identities', 'offline_access'],
				grantTypes: ['authorization_code', 'refresh_token'],
				advertisedMetadata: {
					claims_supported: [
						'sub',
						'name',
						'groups',
						'slack_id',
						'iss',
						'aud',
						'exp',
						'iat',
						'nonce',
						'sid',
						'auth_time',
					],
				},
				allowDynamicClientRegistration: false,
				allowInsecureRedirectUri: (url) =>
					['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) &&
					clients.some((c) => c.development && c.redirectUris.includes(url.href)),
				accessTokenExpiresIn: 600,
				idTokenExpiresIn: 600,
				// A phone can lose the reply to a refresh. Repeating it soon after returns the same tokens. Any later reuse
				// is treated as theft and revokes the member's grants for that app on every device.
				refreshTokenReuseInterval: 300,
				customTokenResponseFields: async ({ user, verificationValue, metadata, scopes }) => {
					if (!user || !scopes.includes('openid')) deny();
					const client = clients.find((c) => c.id === metadata?.['app']);
					if (!client || (scopes.includes('identities') && !client.identities)) deny();
					let sid = verificationValue?.sessionId;
					if (!sid) {
						const token = (await request?.formData())?.get('refresh_token');
						if (typeof token !== 'string') deny();
						sid = (await sessionFor(token, true))?.sessionId ?? deny();
					}
					issued = await resolve(user.id, sid, client.requiredGroups);
					return {};
				},
				customIdTokenClaims: ({ scopes }) => claims(issued ?? deny(), scopes),
				customUserInfoClaims: async ({ user, scopes }) => {
					const grant = await sessionFor(request!.headers.get('authorization')?.slice(7) ?? '', false);
					const client = clients.find((c) => c.id === grant?.clientId);
					if (!client || (scopes.includes('identities') && !client.identities)) deny();
					return claims(await resolve(user.id, grant?.sessionId, client.requiredGroups), scopes);
				},
			}),
		],
	});
}

type Timestamp = Date | string | number;
export function validSession(session: { createdAt: Timestamp; updatedAt: Timestamp; expiresAt: Timestamp }) {
	const now = Date.now();
	return (
		+new Date(session.createdAt) + 90 * day * 1000 > now &&
		+new Date(session.updatedAt) + 30 * day * 1000 > now &&
		+new Date(session.expiresAt) > now
	);
}
export async function recordActivity(env: Env, id: string, last: Timestamp) {
	if (Date.now() - +new Date(last) < 60000) return;
	await touchSession.run(env.DB, { id, updatedAt: new Date().toISOString() });
}
