import { clients, type Client } from '../src/config.ts';
import { registerClient } from '../db/queries.ts';
import { migratedDatabase } from './database.ts';
function registration(c: Client): registerClient.Params {
	if (!c.redirectUris.length || !/^[a-z0-9-]+$/.test(c.id)) throw Error('Invalid client');
	for (const uri of c.redirectUris) {
		const url = new URL(uri);
		const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
		if (
			url.username ||
			url.password ||
			uri.includes('*') ||
			uri.includes('#') ||
			local !== !!c.development ||
			(url.protocol !== 'https:' && !(local && url.protocol === 'http:'))
		)
			throw Error('Invalid callback');
	}
	if (c.secretHash !== undefined && !/^[\w-]{43}$/.test(c.secretHash))
		throw Error(`Use a base64url-encoded SHA-256 hash for ${c.id}.`);
	return {
		id: c.id,
		name: c.name,
		redirectUris: JSON.stringify(c.redirectUris),
		clientSecret: c.secretHash ?? null,
		tokenEndpointAuthMethod: c.secretHash ? 'client_secret_basic' : 'none',
		applicationType: c.secretHash ? 'web' : 'user-agent-based',
		scopes: JSON.stringify(['openid', 'offline_access', ...(c.identities ? ['identities'] : [])]),
		metadata: JSON.stringify({ app: c.id }),
	};
}

export function syncClients(config: Client[]) {
	const ids = config.map((client) => client.id);
	if (new Set(ids).size !== ids.length) throw Error('Duplicate client ID in src/config.ts');
	// Let SQLite escape client values for Void’s SQL file.
	using db = migratedDatabase(':memory:');
	const statement = db.prepare(registerClient.raw.trim().replaceAll(/\n\s*/g, ' '));
	const sql = config.map((client) => {
		statement.run(registration(client));
		return statement.expandedSQL;
	});
	const disable = db.prepare(
		'UPDATE oauthClient SET disabled = 1 WHERE clientId NOT IN (SELECT value FROM json_each(?)) AND disabled IS NOT 1;',
	);
	disable.run(JSON.stringify(ids));
	return [...sql, disable.expandedSQL].join('\n');
}
if (import.meta.main) console.log(syncClients(clients));
