# Pawth 🐾

Pawth is Team 581's single sign-on service. This repository contains the OpenID Connect (OIDC) provider and the account portal where members link their Google and Slack accounts.

To add Pawth to your web app, use an OIDC client. Pawth handles sign-in and checks team membership.

## Register your app

Ask Pawth's maintainer for a client ID. Provide your app's name, exact HTTPS callback URL, and client type.

- For a **server-side app**, request a confidential client. Keep the client secret on the server and use `client_secret_basic` at the token endpoint.
- For a **browser-only app**, request a public client. Set the token endpoint authentication method to `none`.

For local development, request a separate client with an exact loopback URL such as `http://localhost:3100/callback`. Wildcards and preview URLs aren't supported.

If access should be restricted, list the groups that can sign in. Membership in any one of them grants access. By default, any 581 member can sign in.

## Configure sign-in

Set the issuer to `https://pawth.frc581.com`. Use the [discovery document](https://pawth.frc581.com/.well-known/openid-configuration) to load the endpoints and signing key URL.

1. Configure the authorization code flow with PKCE (`S256`), your client ID, and the registered callback URL.
2. Request `openid`. Add `offline_access` for rotating refresh tokens. If the maintainer approved Slack ID access, add `identities`.
3. Remove any default `email` and `profile` scopes. Omit the `claims` and `resource` parameters.
4. Have your client generate a fresh `state` and `nonce` for each sign-in. On callback, verify `state` and exchange the code and PKCE verifier using a form-encoded token request.
5. Before starting an app session, verify the ID token's signature, issuer, audience, expiration, and nonce.

## Identify members and check permissions

Use the pair `(iss, sub)` as the member's stable identifier. Display `name` and check `groups` on the server before granting group-specific permissions. A member can have an empty group list.

This example shows a subset of the ID token claims for a member who connected Slack.

```json
{
	"iss": "https://pawth.frc581.com",
	"sub": "member-123",
	"name": "Jonah Snider",
	"groups": ["coaches", "software"]
}
```

If a Slack group is missing, ask the member to connect Slack in the [account portal](https://pawth.frc581.com/). The `slack_id` claim requires both the `identities` scope and an eligible linked Slack account. Neither the ID token nor UserInfo includes email, email verification status, a profile picture, or Google IDs.

## Renew access and sign out

Pawth caches membership for up to 5 minutes. ID tokens expire after 10 minutes. A member can therefore retain access for up to 15 minutes after Google or Slack reports a membership change.

If you requested `offline_access`, refresh before the ID token expires. Send one refresh request at a time, replace the previous refresh token with the new one, and recheck permissions using the new ID token. If the ID token expires without a successful refresh, require sign-in before granting further access.

To sign out of your app, clear the app session and revoke any refresh token at the revocation endpoint listed in the discovery document. To sign out of all apps, direct the member to **Sign out everywhere** in the [account portal](https://pawth.frc581.com/). Already issued ID tokens remain valid until they expire.

## Manage client registrations

Edit the client list in `src/config.ts`. For confidential clients, hash the secret with SHA-256, encode the hash as base64url, and store it in `secretHash`. Keep the secret on the app’s server.

- Run `pnpm db:local` to apply migrations and sync clients locally.
- Run `pnpm deploy` to validate the list, deploy Pawth, and sync clients to D1.

Each sync disables clients missing from the list. To restore access, add the client back and sync again.
