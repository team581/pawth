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
export const clients: Client[] = [
	{
		id: 'bolt',
		name: 'Bolt',
		redirectUris: ['https://bolt.frc581.com/api/auth/callback/pawth'],
		secretHash: 'Bc0eGWAMLDe9Yaula5cA2LeIhynZQHaYIKHLeBedxh8',
	},
	{
		id: 'bolt-local',
		name: 'Bolt (local)',
		redirectUris: ['http://localhost:3000/api/auth/callback/pawth'],
		development: true,
	},
	{
		id: 'doglog',
		name: 'DogLog Cloud',
		redirectUris: ['https://api.doglog.studio/oauth/sso/581'],
		secretHash: 'LLekr48NJoSztaSNMlS6JkMbxeO2AKK1t86JuXYDBGw',
	},
	{
		id: 'fetch',
		name: 'Fetch',
		redirectUris: ['https://fetch.frc581.com/api/auth/callback/pawth'],
		secretHash: 'pUGtaZ2WxVHKPnSVIiopLKHuZs5kgb-kkMqxevpb8tA',
	},
	{
		id: 'fetch-local',
		name: 'Fetch (local)',
		redirectUris: ['http://localhost:3000/api/auth/callback/pawth'],
		development: true,
	},
];
