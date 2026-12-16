import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

export function migratedDatabase(path: string) {
	const db = new DatabaseSync(path);
	for (const file of readdirSync('db/migrations')
		.filter((file) => file.endsWith('.sql'))
		.sort()) {
		db.exec(readFileSync('db/migrations/' + file, 'utf8'));
	}
	return db;
}
