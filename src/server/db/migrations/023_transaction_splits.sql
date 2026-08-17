-- Transaction splitting: divide one real transaction (a cash/ATM withdrawal)
-- into several categorized portions. The original row becomes an excluded
-- "container" (is_split_parent = 1, is_excluded = 1) so it drops out of every
-- total, and one child row per portion is inserted with split_parent_id set.
-- Children are ordinary expense rows, so all existing aggregations attribute
-- each portion to its own category with no query changes.
ALTER TABLE transactions
  ADD COLUMN split_parent_id INTEGER REFERENCES transactions(id) ON DELETE CASCADE;

ALTER TABLE transactions
  ADD COLUMN is_split_parent INTEGER NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_transactions_split_parent
  ON transactions(split_parent_id);
