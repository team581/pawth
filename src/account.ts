import { z } from 'zod';

export const providers = ['google', 'slack'] as const;
const provider = z.enum(providers);
const id = z.string().min(1);

export const accountAction = z.discriminatedUnion('action', [
	z.object({ action: z.literal('login'), provider, query: z.string().optional() }),
	z.object({ action: z.literal('link'), provider }),
	z.object({ action: z.literal('logout') }),
	z.object({ action: z.literal('unlink'), id }),
	z.object({ action: z.literal('revoke'), id }),
]);

export const accountResponse = z
	.object({
		name: z.string(),
		groups: z.array(z.string()),
		fresh: z.boolean(),
		accounts: z.array(z.object({ name: z.string(), id, provider, active: z.boolean(), current: z.boolean() })),
		sessions: z.array(z.object({ id, created: z.iso.datetime(), current: z.boolean() })),
	})
	.nullable();

export const redirectResponse = z.object({ url: z.url({ protocol: /^https$/ }) });
export const successResponse = z.object({ success: z.literal(true) });
