import { astryxStylex } from '@astryxdesign/build/vite';
import { defineConfig } from 'vite-plus';
import react from '@vitejs/plugin-react';
import { tanstackStart } from '@tanstack/react-start/plugin/vite';
import { voidPlugin } from 'void';
export default defineConfig({
	// Reading the secrets pipe recreates .env and would force a restart loop.
	server: { watch: { ignored: ['**/.env'] } },
	environments: { ssr: { optimizeDeps: { exclude: ['@astryxdesign/core'] } } },
	plugins: process.env.VITEST ? [] : [voidPlugin(), tanstackStart(), astryxStylex(), react()],
	fmt: {
		singleQuote: true,
		useTabs: true,
		printWidth: 120,
		ignorePatterns: ['src/routeTree.gen.ts', 'void.lock.json'],
	},
	lint: { ignorePatterns: ['src/routeTree.gen.ts'], categories: { correctness: 'error', perf: 'error' } },
});
