# Account Portal Specification

## Purpose

Give members control of their sign-in methods and sessions.

## Requirements

### Requirement: Account portal

The root page SHALL offer Slack and Google sign-in when signed out and account management when signed in.

#### Scenario: Provider order

- **WHEN** the portal lists sign-in options, connected accounts or available connections
- **THEN** Slack appears before Google whenever both are present

#### Scenario: First sign-in

- **WHEN** a newly registered Google user reaches the portal
- **THEN** the portal offers an optional Slack connection and allows dismissal

#### Scenario: Signed in

- **WHEN** a returning member visits the portal
- **THEN** they can view their name, groups, connected accounts and active sessions, switch accounts, manage connections and end sessions

#### Scenario: Membership check unavailable

- **WHEN** the portal cannot verify membership for a valid session
- **THEN** it hides account details and offers sign-out everywhere

#### Scenario: Returning after ten minutes

- **WHEN** a valid session is at least ten minutes old
- **THEN** the portal still shows the member’s profile, groups, connected accounts and current session
- **AND** the member can sign out but must sign in again to view other sessions or change connected accounts

#### Scenario: Mobile account layout

- **WHEN** a member views their account on a phone
- **THEN** the portal fills the screen with edge-to-edge section dividers and no outer card border
- **AND** the sign-in page retains its centered card

#### Scenario: Connected account details

- **WHEN** a connected account description exceeds the available width
- **THEN** the name wraps onto additional lines and any status appears below it

#### Scenario: Account already connected elsewhere

- **WHEN** a member tries to connect an identity belonging to a different Pawth profile
- **THEN** the portal explains the conflict and offers guidance on signing in or requesting help
- **AND** both profiles remain separate and the message reveals no profile details

#### Scenario: Disconnect an account

- **WHEN** a member can disconnect a connected account
- **THEN** selecting Disconnect from that account’s More menu opens a confirmation dialog

#### Scenario: Invalid account action

- **WHEN** a same-origin JSON POST to `/api/account` contains malformed JSON, an unknown action or invalid action parameters
- **THEN** the service responds with HTTP 400 without performing the action
