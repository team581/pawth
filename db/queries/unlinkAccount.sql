DELETE FROM account
WHERE userId = :userId AND id = :id
  AND EXISTS (SELECT 1 FROM account WHERE userId = :userId AND id = :otherId)
RETURNING id;
