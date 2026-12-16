import { z } from 'zod';
import { admin, auth } from '@googleapis/admin';
import { getMembership, saveMembership } from '../db/queries.ts';
import { type Env, googleGroups, slackGroups } from './config.ts';

export type Identity = {
	providerId: string;
	accountId: string;
	displayName: string;
	workspace: boolean;
};
export const key = (a: Pick<Identity, 'providerId' | 'accountId'>) => a.providerId + ':' + a.accountId;
const directoryUser = z.object({
	id: z.string(),
	suspended: z.boolean().optional(),
	archived: z.boolean().optional(),
	primaryEmail: z.string(),
});
const groupMember = z.object({ id: z.string(), type: z.string(), status: z.string() });
async function google(env: Env, a: Identity) {
	const directory = admin({
		version: 'directory_v1',
		auth: new auth.JWT({
			email: env.GOOGLE_SERVICE_EMAIL,
			key: env.GOOGLE_PRIVATE_KEY.replaceAll('\\n', '\n'),
			subject: env.GOOGLE_ADMIN,
			scopes: [
				'https://www.googleapis.com/auth/admin.directory.group.member.readonly',
				'https://www.googleapis.com/auth/admin.directory.user.readonly',
			],
			transporterOptions: { fetchImplementation: fetch },
		}),
		validateStatus: (status) => status === 200 || status === 404,
	});
	if (a.workspace) {
		const response = await directory.users.get({ userKey: a.accountId, fields: 'id,suspended,archived,primaryEmail' });
		if (response.status === 404) return null;
		const user = directoryUser.parse(response.data);
		if (user.id !== a.accountId || user.suspended || user.archived || !user.primaryEmail.endsWith('@team581.com'))
			return null;
	}
	const groups: string[] = [];
	for (const [name, addresses] of Object.entries(googleGroups)) {
		for (const address of addresses) {
			// oxlint-disable-next-line no-await-in-loop -- stop on the first matching address.
			const response = await directory.members.get({
				groupKey: address,
				memberKey: a.accountId,
				fields: 'id,type,status',
			});
			if (response.status === 404) continue;
			const member = groupMember.parse(response.data);
			if (member.id === a.accountId && member.type === 'USER' && member.status === 'ACTIVE') {
				groups.push(name);
				break;
			}
		}
	}
	return a.workspace || groups.length ? groups : null;
}
const slackUser = z.object({
	id: z.string(),
	team_id: z.string(),
	deleted: z.boolean(),
	is_bot: z.boolean(),
	is_restricted: z.boolean(),
	is_ultra_restricted: z.boolean(),
	is_stranger: z.boolean().optional(),
});
const userInfo = z.object({ ok: z.literal(true), user: slackUser });
const channelMembers = z.object({
	ok: z.literal(true),
	members: z.array(z.string()),
	response_metadata: z.object({ next_cursor: z.string().optional() }).optional(),
});
export function fullMember(user: z.infer<typeof slackUser>, team: string) {
	return (
		!!team &&
		user.team_id === team &&
		user.deleted === false &&
		user.is_bot === false &&
		user.is_restricted === false &&
		user.is_ultra_restricted === false &&
		!user.is_stranger
	);
}
async function slack(env: Env, a: Identity) {
	async function call<T>(method: string, args: Record<string, string>, schema: z.ZodType<T>) {
		const r = await fetch('https://slack.com/api/' + method + '?' + new URLSearchParams(args), {
			headers: { Authorization: 'Bearer ' + env.SLACK_BOT_TOKEN },
		});
		if (!r.ok) throw Error('Slack unavailable');
		return schema.parse(await r.json());
	}
	const { user } = await call('users.info', { user: a.accountId }, userInfo);
	if (user.id !== a.accountId || !fullMember(user, env.SLACK_TEAM_ID)) return null;
	const groups: string[] = [];
	for (const [name, channels] of Object.entries(slackGroups(env))) {
		for (const channel of channels) {
			if (!channel) continue;
			let cursor = '';
			do {
				// oxlint-disable-next-line no-await-in-loop -- Slack returns the cursor in the previous page.
				const page = await call('conversations.members', { channel, limit: '200', cursor }, channelMembers);
				if (page.members.includes(a.accountId)) {
					groups.push(name);
					break;
				}
				cursor = page.response_metadata?.next_cursor ?? '';
			} while (cursor);
			if (groups.includes(name)) break;
		}
	}
	return groups;
}
const cachedGroups = z.array(z.string());
export async function membership(env: Env, a: Identity) {
	const identity = key(a) + (a.workspace ? ':workspace' : '');
	const old = await getMembership.run(env.DB, { identity });
	const checked = Date.now();
	if (old && checked - old.checked < 300000) {
		if (old.groups === null) return null;
		return cachedGroups.parse(JSON.parse(old.groups));
	}
	const groups = await (a.providerId === 'google' ? google(env, a) : slack(env, a));
	await saveMembership.run(env.DB, { identity, groups: groups === null ? null : JSON.stringify(groups), checked });
	return groups;
}
export function profile(accounts: (Identity & { groups: string[] | null })[], source: string, required: string[] = []) {
	const eligible = accounts.filter((a) => a.groups !== null);
	if (!eligible.some((a) => key(a) === source)) return null;
	const groups = [...new Set(eligible.flatMap((a) => a.groups ?? []))].sort();
	if (required.length && !required.some((g) => groups.includes(g))) return null;
	const slack = eligible.find((a) => a.providerId === 'slack');
	const primary = slack ?? eligible.find((a) => a.workspace) ?? eligible[0]!;
	return { name: primary.displayName, groups, slack_id: slack?.accountId };
}
