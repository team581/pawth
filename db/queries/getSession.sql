SELECT source, createdAt, updatedAt, expiresAt FROM session
WHERE id = :id AND userId = :userId;
