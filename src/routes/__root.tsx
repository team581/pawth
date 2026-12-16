import { createRootRoute, HeadContent, Outlet, Scripts } from '@tanstack/react-router';
import '../style.css';
import { Theme } from '@astryxdesign/core/theme';
import { team581Theme } from '@team581/astryx-theme/themes/team581';
export const Route = createRootRoute({
	component: () => (
		<html lang="en">
			<head>
				<meta charSet="utf-8" />
				<meta name="viewport" content="width=device-width, initial-scale=1" />
				<style>{'@layer reset, astryx-base, astryx-theme, product;'}</style>
				<title>Pawth</title>
				<HeadContent />
				{/* Start renders the document without Vite's transformIndexHtml hook. */}
				{import.meta.env.DEV && (
					<>
						<link rel="stylesheet" href="/virtual:stylex.css" />
						<script type="module" src="/@id/virtual:stylex:runtime" />
					</>
				)}
			</head>
			<body>
				<Theme theme={team581Theme} mode="system">
					<Outlet />
				</Theme>
				<Scripts />
			</body>
		</html>
	),
});
