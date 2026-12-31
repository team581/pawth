import { hc, type InferRequestType, type InferResponseType } from 'hono/client';
import type { Api } from '../api.ts';
import { providers } from '../account.ts';
import { AlertDialog } from '@astryxdesign/core/AlertDialog';
import { Badge } from '@astryxdesign/core/Badge';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { Item } from '@astryxdesign/core/Item';
import { Link } from '@astryxdesign/core/Link';
import { MoreMenu } from '@astryxdesign/core/MoreMenu';
import { Section } from '@astryxdesign/core/Section';
import { Spinner } from '@astryxdesign/core/Spinner';
import { Text } from '@astryxdesign/core/Text';
import { VStack } from '@astryxdesign/core/VStack';
import * as stylex from '@stylexjs/stylex';
import { createFileRoute } from '@tanstack/react-router';
import { Google, Slack } from '@ridemountainpig/svgl-react';
import { LogOut, Monitor, Plus } from 'lucide-react';
import { useEffect, useState } from 'react';

const mobile = '@media (max-width: 37.5rem)';
const styles = stylex.create({
	card: { width: '100%', maxWidth: '26rem' },
	portal: {
		maxWidth: { default: '36rem', [mobile]: '100%' },
		marginBlock: { default: '0.75rem', [mobile]: 0 },
	},
	portalCard: {
		borderWidth: { default: 'var(--border-width)', [mobile]: 0 },
		borderRadius: { default: 'var(--radius-container)', [mobile]: 0 },
		minHeight: { default: 0, [mobile]: '100svh' },
	},
	details: { minWidth: 0, overflowWrap: 'anywhere' },
});

export const Route = createFileRoute('/')({ component: Portal });
const accountApi = hc<Api>('/').api.account;
type Account = NonNullable<InferResponseType<typeof accountApi.$get, 200>>;
type AccountAction = InferRequestType<typeof accountApi.$post>['json'];
function Brand({ provider }: { provider: string }) {
	return provider === 'google' ? <Google width={21} height={21} /> : <Slack width={21} height={21} />;
}
function Portal() {
	const [account, setAccount] = useState<Account | null>();
	const [query, setQuery] = useState(new URLSearchParams());
	const [unavailable, setUnavailable] = useState(false);
	const [busy, setBusy] = useState(false);
	const [disconnect, setDisconnect] = useState<Account['accounts'][number]>();
	const [error, setError] = useState('');
	useEffect(() => {
		setQuery(new URLSearchParams(location.search));
		accountApi
			.$get()
			.then(async (r) => {
				const data = await r.json();
				if (data && 'error' in data) {
					if (r.status !== 503 || data.error !== 'membership_unavailable') throw Error();
					setUnavailable(true);
					setAccount(null);
					return;
				}
				if (!r.ok) throw Error();
				setAccount(data);
			})
			.catch(() => {
				setError('Could not load your account. Refresh the page to try again.');
				setAccount(null);
			});
	}, []);
	async function act(body: AccountAction) {
		if (busy) return;
		setBusy(true);
		setError('');
		try {
			const r = await accountApi.$post({ json: body });
			if (!r.ok) throw Error();
			const data = await r.json();
			location.assign('url' in data ? data.url : '/');
		} catch {
			setBusy(false);
			setError("That didn't work. Refresh the page and try again.");
		}
	}
	const signingIn = !account || query.has('sig') || query.has('switch');
	const failure =
		error ||
		(query.get('failed') === 'linked'
			? 'This account is already connected to another Pawth profile. Sign in with that account to use the other profile, or ask a Team 581 mentor to help combine your profiles.'
			: query.has('failed')
				? 'Sign-in failed. Use an eligible Team 581 account. If your email is already in use, sign in with your original provider and connect the account here.'
				: query.has('denied')
					? "You don't have access to that app. Check your connected accounts and groups."
					: '');
	const logout = (
		<Button
			label="Sign out everywhere"
			icon={<LogOut />}
			variant="secondary"
			isDisabled={busy}
			onClick={() => act({ action: 'logout' })}
		/>
	);
	const logo = <img src="/team-581.svg" width={signingIn ? 76 : 56} height={signingIn ? 76 : 56} alt="" />;
	return (
		<VStack as="main" minHeight="100svh" hAlign="center" vAlign="center" padding={signingIn ? 3 : 0}>
			<VStack gap={4} hAlign="center" xstyle={[styles.card, !signingIn && styles.portal]}>
				{signingIn && (
					<VStack gap={2} hAlign="center">
						{logo}
						<Text type="body" weight="bold" size="lg">
							Team 581
						</Text>
					</VStack>
				)}
				<Card xstyle={!signingIn && styles.portalCard} width="100%" padding={signingIn ? 5 : 0}>
					<VStack gap={signingIn ? 4 : 0}>
						{signingIn ? (
							<VStack gap={1} hAlign="center">
								<Heading level={2} accessibilityLevel={1}>
									{unavailable ? 'Membership check unavailable' : 'Sign in'}
								</Heading>
								<Text as="p" type="body" size="sm" justify="center" textWrap="balance" color="secondary">
									{unavailable
										? "You're still signed in. Refresh the page to try again."
										: 'Use your Slack or Google account to access Team 581 apps.'}
								</Text>
							</VStack>
						) : (
							<HStack vAlign="center" gap={3} padding={4}>
								{logo}
								<VStack gap={1} xstyle={styles.details}>
									<Text type="label" color="accent">
										Team 581
									</Text>
									<Heading level={1}>{account.name}</Heading>
								</VStack>
							</HStack>
						)}
						{failure && <Banner status="error" title={failure} role="alert" />}
						{account === undefined ? (
							<HStack hAlign="center" vAlign="center" gap={2} role="status">
								<Spinner />
								<Text color="secondary">Checking your session…</Text>
							</HStack>
						) : unavailable ? (
							logout
						) : signingIn ? (
							<VStack gap={3}>
								{providers.map((provider) => (
									<Button
										key={provider}
										variant="secondary"
										size="lg"
										width="100%"
										label={'Continue with ' + providerName(provider)}
										icon={<Brand provider={provider} />}
										isDisabled={busy}
										onClick={() =>
											act({ action: 'login', provider, query: query.has('sig') ? location.search.slice(1) : undefined })
										}
									/>
								))}
							</VStack>
						) : (
							<>
								{query.has('welcome') && !account.accounts.some((a) => a.provider === 'slack') && (
									<Banner status="info" title="Connect Slack to access your channel groups." isDismissable />
								)}
								<Section variant="transparent" paddingBlock={3} paddingInline={4} dividers={['top']}>
									<VStack gap={2}>
										<Heading level={2}>Connected accounts</Heading>
										{!account.fresh && (
											<Text color="secondary">
												<Link href="/?switch=1">Sign in again</Link> to change connected accounts or view other
												sessions.
											</Text>
										)}
										{account.accounts
											.toSorted((a, b) => providers.indexOf(a.provider) - providers.indexOf(b.provider))
											.map((a) => (
												<Item
													key={a.id}
													startContent={<Brand provider={a.provider} />}
													label={providerName(a.provider)}
													description={
														<span {...stylex.props(styles.details)}>
															{a.name}
															{(a.current || !a.active) && (
																<>
																	<br />
																	{a.current ? 'Signed in' : 'Ineligible'}
																</>
															)}
														</span>
													}
													endContent={
														account.fresh &&
														account.accounts.some((other) => other.id !== a.id && other.active) && (
															<MoreMenu
																className={undefined}
																style={undefined}
																label={'More options for ' + providerName(a.provider) + ' account ' + a.name}
																isDisabled={busy}
																items={[{ label: 'Disconnect', onClick: () => setDisconnect(a) }]}
															/>
														)
													}
												/>
											))}
										{account.fresh && (
											<HStack wrap="wrap" gap={1}>
												{providers
													.filter((p) => p === 'google' || !account.accounts.some((a) => a.provider === p))
													.map((p) => (
														<Button
															key={p}
															label={'Connect ' + providerName(p)}
															icon={<Plus />}
															variant="ghost"
															isDisabled={busy}
															onClick={() => act({ action: 'link', provider: p })}
														/>
													))}
											</HStack>
										)}
									</VStack>
								</Section>
								<Section variant="transparent" paddingBlock={3} paddingInline={4} dividers={['top']}>
									<VStack gap={3}>
										<Heading level={2}>Groups</Heading>
										<HStack wrap="wrap" gap={2}>
											{account.groups.length ? (
												account.groups.map((g) => <Badge key={g} label={g} />)
											) : (
												<Text color="secondary">No group memberships</Text>
											)}
										</HStack>
									</VStack>
								</Section>
								<Section variant="transparent" paddingBlock={3} paddingInline={4} dividers={['top']}>
									<VStack gap={2}>
										<Heading level={2}>Active sessions</Heading>
										{account.sessions.map((s) => (
											<Item
												key={s.id}
												startContent={<Monitor size={21} />}
												label={s.current ? 'This session' : 'Other session'}
												description={new Date(s.created).toLocaleString()}
												endContent={
													<Button
														label="Sign out"
														size="sm"
														variant="secondary"
														isDisabled={busy}
														onClick={() => act({ action: 'revoke', id: s.id })}
													/>
												}
											/>
										))}
									</VStack>
								</Section>
								<Section variant="transparent" paddingBlock={3} paddingInline={4} dividers={['top']}>
									<HStack as="footer" vAlign="center" hAlign="between" wrap="wrap" gap={2}>
										<Link href="/?switch=1">Switch account</Link>
										{logout}
									</HStack>
								</Section>
								{disconnect && (
									<AlertDialog
										isOpen
										title={'Disconnect ' + providerName(disconnect.provider) + '?'}
										description={
											'This will end sessions signed in with ' +
											disconnect.name +
											' through ' +
											providerName(disconnect.provider) +
											'.'
										}
										actionLabel="Disconnect"
										actionVariant="primary"
										onOpenChange={(open) => {
											if (!open) setDisconnect(undefined);
										}}
										onAction={() => {
											setDisconnect(undefined);
											void act({ action: 'unlink', id: disconnect.id });
										}}
									/>
								)}
							</>
						)}
						{busy && (
							<HStack hAlign="center" role="status" aria-label="Working">
								<Spinner />
							</HStack>
						)}
					</VStack>
				</Card>
			</VStack>
		</VStack>
	);
}
function providerName(provider: string) {
	return provider === 'google' ? 'Google' : 'Slack';
}
