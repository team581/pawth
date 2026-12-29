# OpenID Connect Specification

## Purpose

Let first-party web applications authenticate members using a standard protocol.

## Requirements

### Requirement: Client registration

The service SHALL support registered confidential and public clients with exact callbacks and authorization code flow with S256 PKCE. It SHALL provide issuer discovery and public signing keys.

#### Scenario: Issuer discovery

- **WHEN** a client requests OpenID Connect or OAuth authorization server metadata
- **THEN** the service returns the issuer and public signing key URL without querying D1

#### Scenario: Unregistered destination

- **WHEN** a client or redirect URI is unknown or a preview wildcard is requested
- **THEN** the service refuses to send a code there

#### Scenario: Development

- **WHEN** a separate development client requests its registered loopback callback
- **THEN** it can use the same issuer as production clients

#### Scenario: App access

- **WHEN** a member has at least one required group or the application requires none
- **THEN** the service permits sign-in without a consent prompt
- **AND** otherwise denies access

#### Scenario: Client synchronization

- **WHEN** a maintainer runs `pnpm deploy` or `pnpm db:local`
- **THEN** Pawth creates or updates each client in `src/config.ts` and disables unlisted clients

#### Scenario: Invalid client configuration

- **WHEN** the client list contains duplicate IDs or invalid registrations
- **THEN** Pawth stops before deployment

#### Scenario: Bolt access

- **WHEN** a Team 581 member opens Bolt in production or on localhost
- **THEN** Pawth allows sign-in regardless of group membership

#### Scenario: Fetch access

- **WHEN** a Team 581 member opens Fetch in production or on localhost
- **THEN** Pawth allows sign-in regardless of group membership

#### Scenario: DogLog Cloud team membership

- **WHEN** a signed-in DogLog Cloud user joins Team 581 or renews membership through the confidential `doglog` client
- **THEN** Pawth checks Team 581 eligibility without requiring a specific group
- **AND** if eligible, Pawth issues a signed ID token with the same issuer and subject on authorization and refresh
- **AND** DogLog Cloud manages personal sign-in independently

### Requirement: Student privacy

The service SHALL issue a stable cross-application subject, display name and all configured effective groups. It SHALL omit email, email verification, picture and Google IDs from both ID tokens and UserInfo.

#### Scenario: Optional Slack ID

- **WHEN** an approved client requests the identities scope and the user has an eligible Slack account
- **THEN** the service includes slack_id
- **AND** it omits slack_id otherwise

#### Scenario: Explicit profile request

- **WHEN** an application requests private fields explicitly
- **THEN** it cannot retrieve them
