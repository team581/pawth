# Sessions Specification

## Purpose

Keep members signed in while limiting stale access.

## Requirements

### Requirement: Session lifetime

Sessions SHALL expire after 30 days of inactivity or 90 days from sign-in, whichever comes first. Tokens SHALL expire within ten minutes.

#### Scenario: Single sign-on

- **WHEN** a member visits another registered app with a valid session
- **THEN** sign-in proceeds without another upstream prompt

#### Scenario: Lost eligibility

- **WHEN** the original sign-in identity loses eligibility
- **THEN** the service stops renewing its session even if another linked identity still qualifies
- **AND** applications respecting token expiration lose access within fifteen minutes of the upstream change becoming observable

### Requirement: Sign-out

Applications SHALL be able to sign out locally without ending central sign-in. The portal SHALL offer global sign-out.

#### Scenario: Global sign-out

- **WHEN** a user with a valid session signs out everywhere, even during a membership outage
- **THEN** all central sessions and refresh grants are revoked and already issued signed tokens expire normally

### Requirement: Refresh retries

The service SHALL accept matching retries for 60 seconds after rotating a refresh token.

#### Scenario: Lost reply

- **WHEN** an application repeats a refresh request within 60 seconds
- **THEN** it receives the same tokens again and the grant continues

#### Scenario: Later reuse

- **WHEN** a spent refresh token is used after that
- **THEN** the service refuses it and revokes the member's grants for that application
