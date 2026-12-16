import { defineConfig } from 'void/config';

export default defineConfig({
	target: 'cloudflare',
	inference: { bindings: { db: 'DB' } },
	cloudflare: {
		name: 'pawth',
		main: './src/server.ts',
		compatibility_date: '2026-12-01',
		compatibility_flags: ['nodejs_compat'],
		workers_dev: false,
		preview_urls: false,
		routes: [{ pattern: 'pawth.frc581.com', custom_domain: true }],
		d1_databases: [{ binding: 'DB', database_name: 'pawth', migrations_dir: 'db/migrations' }],
		upload_source_maps: true,
		observability: {
			enabled: true,
			issues: { enabled: true },
			logs: { enabled: true, invocation_logs: false },
			traces: { enabled: true, head_sampling_rate: 0.1 },
		},
	},
});
