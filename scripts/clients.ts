import { clients, type Client } from '../src/config.ts';
import { registerClient } from '../db/queries.ts';
import { migratedDatabase } from './database.ts';
export function registration(c: Client) {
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
	if (c.secretHash && !/^[\w-]{43}$/.test(c.secretHash)) throw Error('Expected base64url SHA256');
	const values: registerClient.Params = {
		id: c.id,
		name: c.name,
		redirectUris: JSON.stringify(c.redirectUris),
		clientSecret: c.secretHash ?? null,
		tokenEndpointAuthMethod: c.secretHash ? 'client_secret_basic' : 'none',
		applicationType: c.secretHash ? 'web' : 'user-agent-based',
		scopes: JSON.stringify(['openid', 'offline_access', ...(c.identities ? ['identities'] : [])]),
		metadata: JSON.stringify({ app: c.id }),
	};
	// SQLite renders the bound values for the standalone SQL registration script.
	const db = migratedDatabase(':memory:');
	try {
		const statement = db.prepare(registerClient.raw.trim().replaceAll(/\n\s*/g, ' '));
		statement.run(values);
		return statement.expandedSQL;
	} finally {
		db.close();
	}
}
if (import.meta.main) for (const c of clients) console.log(registration(c));
