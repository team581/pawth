import type variables from '../env.ts';
export type Env = typeof variables & { DB: D1Database };
export const issuer = 'https://pawth.frc581.com';
export const googleGroups: Record<string, string[]> = { students: ['students@team581.com'] };
export function slackGroups(env: Env): Record<string, (string | undefined)[]> {
	return { coaches: [env.SLACK_COACHES_CHANNEL], leadership: [env.SLACK_LEADERSHIP_CHANNEL] };
}
export type Client = {
	id: string;
	name: string;
	redirectUris: string[];
	requiredGroups?: string[];
	identities?: boolean;
	secretHash?: string;
	development?: boolean;
};
export const clients: Client[] = [];
