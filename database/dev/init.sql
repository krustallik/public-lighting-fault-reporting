-- Runs once, when the empty development database is created. In production database/production/init-roles.sh does it.
CREATE EXTENSION IF NOT EXISTS pg_trgm;
