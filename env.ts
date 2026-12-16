import { defineEnv, string } from 'void/env';
export default defineEnv({
	BETTER_AUTH_SECRET: string(),
	GOOGLE_CLIENT_ID: string(),
	GOOGLE_CLIENT_SECRET: string(),
	GOOGLE_SERVICE_EMAIL: string(),
	GOOGLE_PRIVATE_KEY: string(),
	GOOGLE_ADMIN: string(),
	SLACK_CLIENT_ID: string(),
	SLACK_CLIENT_SECRET: string(),
	SLACK_TEAM_ID: string(),
	SLACK_BOT_TOKEN: string(),
	SLACK_COACHES_CHANNEL: string().optional(),
	SLACK_LEADERSHIP_CHANNEL: string().optional(),
	SENTRY_DSN: string().optional(),
});
