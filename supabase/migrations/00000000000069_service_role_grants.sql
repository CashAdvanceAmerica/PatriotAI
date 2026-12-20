-- Newer Supabase projects no longer grant the API roles access to tables
-- created through a direct Postgres connection (which is how migrate.sh
-- applies this schema). The backend talks to the database only through
-- the service_role (secret) key, so grant that role full access to the
-- app's public schema, now and for anything future migrations create.
-- anon/authenticated get nothing: the browser never queries tables
-- directly, every read/write goes through the backend API.

GRANT USAGE ON SCHEMA public TO service_role;
GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO service_role;
GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public TO service_role;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO service_role;

ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL PRIVILEGES ON TABLES TO service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL PRIVILEGES ON SEQUENCES TO service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO service_role;
