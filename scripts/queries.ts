import { rmSync } from 'node:fs';
import { migratedDatabase } from './database.ts';

const path = 'db/schema.local';
rmSync(path, { force: true });
migratedDatabase(path).close();
