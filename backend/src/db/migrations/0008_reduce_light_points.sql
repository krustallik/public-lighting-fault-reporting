-- City app: a lamp is only an inventory number plus coordinates.
-- The old inventory details are exported first with `npm run lights:backup-legacy`.
-- Dropping a column also drops the trigram/status indexes and the status check that depend on it.
ALTER TABLE light_points
  DROP COLUMN external_id,
  DROP COLUMN address,
  DROP COLUMN address_geocoded_at,
  DROP COLUMN district,
  DROP COLUMN lamp_type,
  DROP COLUMN status;

-- Reports no longer carry a locality; history rows keep working for old data.
ALTER TABLE fault_report_history
  ALTER COLUMN locality DROP NOT NULL;
