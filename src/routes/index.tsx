import { hc, type InferRequestType, type InferResponseType } from 'hono/client';
import type { Api } from '../api.ts';
import { providers } from '../account.ts';
import { AlertDialog } from '@astryxdesign/core/AlertDialog';
import { Badge } from '@astryxdesign/core/Badge';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Divider } from '@astryxdesign/core/Divider';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { Item } from '@astryxdesign/core/Item';
import { Link } from '@astryxdesign/core/Link';
import { Section } from '@astryxdesign/core/Section';
import { Spinner } from '@astryxdesign/core/Spinner';
import { Text } from '@astryxdesign/core/Text';
import { VStack } from '@astryxdesign/core/VStack';
import * as stylex from '@stylexjs/stylex';
import { createFileRoute } from '@tanstack/react-router';
import { Google, Slack } from '@ridemountainpig/svgl-react';
import { LogOut, Monitor, Plus } from 'lucide-react';
import { useEffect, useState } from 'react';

const styles = stylex.create({
	card: { width: '100%', maxWidth: '26rem' },
	portal: { maxWidth: '36rem' },
	title: { letterSpacing: '.1em' },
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
	const [busy, setBusy] = useState(false);
	const [disconnect, setDisconnect] = useState<Account['accounts'][number]>();
	const [error, setError] = useState('');
	useEffect(() => {
		setQuery(new URLSearchParams(location.search));
		accountApi
			.$get()
			.then(async (r) => {
				if (!r.ok) throw Error();
				setAccount(await r.json());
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
		(query.has('failed')
			? 'Sign-in failed. Use an eligible Team 581 account. If your email is already in use, sign in with your original provider and connect the account here.'
			: query.has('denied')
				? "You don't have access to that app. Check your connected accounts and groups."
				: '');
	const title = (
		<VStack gap={1} hAlign={signingIn ? 'center' : 'start'} xstyle={styles.details}>
			<Text type="label" color="accent" xstyle={styles.title}>
				TEAM 581
			</Text>
			<Heading level={1}>{signingIn ? 'Sign in' : account.name}</Heading>
		</VStack>
	);
	const logo = <img src="/team-581.svg" width={signingIn ? 76 : 56} height={signingIn ? 76 : 56} alt="" />;
	return (
		<VStack as="main" minHeight="100svh" hAlign="center" vAlign="center" padding={4}>
			<Card xstyle={[styles.card, !signingIn && styles.portal]} padding={signingIn ? 8 : 5}>
				<VStack gap={5}>
					{signingIn ? (
						<VStack hAlign="center" gap={3}>
							{logo}
							{title}
						</VStack>
					) : (
						<HStack vAlign="center" gap={3}>
							{logo}
							{title}
						</HStack>
					)}
					{failure && <Banner status="error" title={failure} role="alert" />}
					{account === undefined ? (
						<HStack hAlign="center" vAlign="center" gap={2} role="status">
							<Spinner />
							<Text color="secondary">Checking your session…</Text>
						</HStack>
					) : signingIn ? (
						<>
							<Text as="p" justify="center" textWrap="balance" color="secondary">
								Use your Google or Slack account to access Team 581 apps.
							</Text>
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
						</>
					) : (
						<>
							{query.has('welcome') && !account.accounts.some((a) => a.provider === 'slack') && (
								<Banner status="info" title="Connect Slack to access your channel groups." isDismissable />
							)}
							<Divider />
							<Section variant="transparent" paddingBlock={0} paddingInline={5}>
								<VStack gap={2}>
									<Heading level={2}>Connected accounts</Heading>
									{!account.fresh && (
										<Text color="secondary">
											<Link href="/?switch=1">Sign in again</Link> to change connected accounts.
										</Text>
									)}
									{account.accounts.map((a) => (
										<Item
											key={a.id}
											startContent={<Brand provider={a.provider} />}
											label={providerName(a.provider)}
											description={a.name + (a.current ? ' · Signed in' : a.active ? '' : ' · Ineligible')}
											endContent={
												account.fresh &&
												account.accounts.some((other) => other.id !== a.id && other.active) && (
													<Button
														label="Disconnect"
														size="sm"
														variant="secondary"
														isDisabled={busy}
														onClick={() => setDisconnect(a)}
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
							<Divider />
							<Section variant="transparent" paddingBlock={0} paddingInline={5}>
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
							<Divider />
							<Section variant="transparent" paddingBlock={0} paddingInline={5}>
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
							<Divider />
							<HStack as="footer" vAlign="center" hAlign="between" wrap="wrap" gap={2}>
								<Link href="/?switch=1">Switch account</Link>
								<Button
									label="Sign out everywhere"
									icon={<LogOut />}
									variant="secondary"
									isDisabled={busy}
									onClick={() => act({ action: 'logout' })}
								/>
							</HStack>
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
	);
}
function providerName(provider: string) {
	return provider === 'google' ? 'Google' : 'Slack';
}
