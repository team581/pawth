# Identity Specification

## Purpose

Give each person a stable identity across applications.

## Requirements

### Requirement: Explicit connections

The service SHALL require recent sign-in and proof of control to connect another identity, including multiple Google accounts.

#### Scenario: Matching email

- **WHEN** an unlinked provider account matches an existing email
- **THEN** the service does not automatically link the accounts or merge existing users

#### Scenario: Disconnecting an account

- **WHEN** a recently authenticated user removes an identity
- **THEN** the service requires another eligible identity to remain and ends sessions established with the removed identity

### Requirement: Combined profile

The service SHALL combine configured groups across all eligible linked identities, counting each group once.

#### Scenario: Preferred name

- **WHEN** a member signs in through a personal Google account
- **THEN** the display name comes from eligible Slack first, then Workspace, then personal Google, with earliest linked identity breaking ties
