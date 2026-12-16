UPDATE account SET displayName = :displayName, workspace = :workspace
WHERE userId = :userId AND providerId = :providerId AND accountId = :accountId;
