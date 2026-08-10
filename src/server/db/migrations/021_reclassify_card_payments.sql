-- Reclassify credit-card bill payments on bank accounts as transfers.
-- These lump-sum settlement lines (the bank paying the card company) were
-- being counted as expenses on top of the itemized card transactions they
-- pay for, double-counting spend. detectKind now catches these spellings for
-- new syncs; this backfills existing rows. Scoped to bank providers so
-- itemized card-provider transactions are untouched.
UPDATE transactions
SET kind = 'transfer', updated_at = datetime('now')
WHERE kind != 'transfer'
  AND provider IN ('hapoalim','leumi','mizrahi','discount','mercantile',
                   'beinleumi','otsarHahayal','pagi','yahav','massad','union','oneZero')
  AND (description LIKE '%מאסטרקרד%'
    OR description LIKE '%כרטיס%אשראי%'
    OR description LIKE '%מקס איט%');
