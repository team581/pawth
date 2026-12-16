INSERT INTO oauthClient (
  id, clientId, name, redirectUris, clientSecret, tokenEndpointAuthMethod,
  applicationType, scopes, requirePKCE, skipConsent, disabled, grantTypes, responseTypes, metadata
) VALUES (
  :id, :id, :name, :redirectUris, :clientSecret, :tokenEndpointAuthMethod,
  :applicationType, :scopes, 1, 1, 0, '["authorization_code","refresh_token"]', '["code"]', :metadata
)
ON CONFLICT (clientId) DO UPDATE SET
  id = excluded.id, name = excluded.name, redirectUris = excluded.redirectUris,
  clientSecret = excluded.clientSecret, tokenEndpointAuthMethod = excluded.tokenEndpointAuthMethod,
  applicationType = excluded.applicationType, scopes = excluded.scopes, requirePKCE = excluded.requirePKCE,
  skipConsent = excluded.skipConsent, disabled = excluded.disabled, grantTypes = excluded.grantTypes,
  responseTypes = excluded.responseTypes, metadata = excluded.metadata;
