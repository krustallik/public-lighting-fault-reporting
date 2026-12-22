-- Run by the release script as the administrator after the database started. A newer image may sort text differently
-- (its system library decides) and bring a newer PostGIS; otherwise nothing here changes anything.
SET client_min_messages = warning;
SELECT datcollversion IS DISTINCT FROM pg_database_collation_actual_version(oid) AS sorting_changed
  FROM pg_database WHERE datname = current_database() \gset
\if :sorting_changed
  REINDEX DATABASE;
  SELECT format('ALTER DATABASE %I REFRESH COLLATION VERSION', datname) FROM pg_database WHERE datallowconn \gexec
\endif
ALTER EXTENSION postgis UPDATE;
ALTER EXTENSION pg_trgm UPDATE;
