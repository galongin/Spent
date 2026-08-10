-- Add a "Savings & Investments" spending category (leaf under Money Movement)
-- for money set aside into provident/pension funds, securities, and deposits.
-- Tracked as an outflow so the user can see how much they save each month,
-- distinct from Insurance. Seeded per workspace; idempotent.
INSERT INTO categories (workspace_id, parent_id, name, color, icon, kind)
SELECT w.id, mm.id, 'Savings & Investments', '#6C8EBF', 'piggy-bank', 'expense'
FROM workspaces w
JOIN categories mm ON mm.workspace_id = w.id AND mm.name = 'Money Movement'
WHERE NOT EXISTS (
  SELECT 1 FROM categories c
  WHERE c.workspace_id = w.id AND c.name = 'Savings & Investments'
);
