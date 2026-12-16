# Account Portal Specification

## Purpose

Give members control of their sign-in methods and sessions.

## Requirements

### Requirement: Account portal

The root page SHALL offer Google and Slack sign-in when signed out and account management when signed in.

#### Scenario: First sign-in

- **WHEN** a newly registered Google user reaches the portal
- **THEN** the portal offers an optional Slack connection and allows dismissal

#### Scenario: Signed in

- **WHEN** a returning member visits the portal
- **THEN** they can view their name, groups, connected accounts and active sessions, switch accounts, manage connections and end sessions

#### Scenario: Invalid account action

- **WHEN** a same-origin JSON POST to `/api/account` contains malformed JSON, an unknown action or invalid action parameters
- **THEN** the service responds with HTTP 400 without performing the action
