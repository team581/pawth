SELECT id, providerId, accountId, displayName, workspace
FROM account
WHERE userId = :userId
ORDER BY createdAt, id;
