# Membership Specification

## Purpose

Determine eligibility and group membership for Team 581.

## Requirements

### Requirement: Google eligibility

The service SHALL accept an active team581.com Workspace identity or an external Google identity directly enrolled in an allowlisted Google Group.

#### Scenario: Workspace sign-in

- **WHEN** Google verifies the hosted domain and the directory confirms an active account
- **THEN** the member qualifies without Slack or a group

#### Scenario: Personal account

- **WHEN** a personal account belongs directly to the configured students group
- **THEN** it qualifies and contributes the students group

#### Scenario: Unverified membership

- **WHEN** the only evidence is an email suffix or nested membership
- **THEN** access is denied

### Requirement: Slack eligibility

The service SHALL accept only active full members of the configured workspace and derive groups from explicitly configured channel IDs.

#### Scenario: Restricted account

- **WHEN** a guest, deactivated user, bot or external collaborator signs in
- **THEN** Slack grants neither access nor groups, independently of Google eligibility

#### Scenario: Private channel

- **WHEN** an eligible linked user belongs to a configured private channel
- **THEN** the matching group is included without revealing unrelated channels

### Requirement: Revalidation

Membership information SHALL be resolved on demand and reused for at most five minutes.

#### Scenario: Membership cannot be refreshed

- **WHEN** previously cached eligibility expires and its source is unavailable
- **THEN** that identity cannot grant access or permissions until eligibility can be verified
- **AND** sessions established with that identity are kept, and requests that depend on it receive a temporary error
