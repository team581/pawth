INSERT INTO membership (identity, groups, checked)
VALUES (:identity, :groups, :checked)
ON CONFLICT (identity) DO UPDATE SET groups = excluded.groups, checked = excluded.checked;
