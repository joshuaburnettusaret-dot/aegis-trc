-- Least privilege for the API roles (pentest preparation).
-- Supabase's default privileges grant anon and authenticated every table privilege, including TRUNCATE
-- (which row-level security does not cover). PostgREST cannot issue TRUNCATE, but the grants should not exist.

-- Anonymous callers need no table or sequence at all: sign-in goes through the auth service.
revoke all on all tables in schema public from anon;
revoke all on all sequences in schema public from anon;

-- Signed-in users: row-level security decides rows; no TRUNCATE, REFERENCES or TRIGGER.
revoke truncate, references, trigger on all tables in schema public from authenticated;

-- The same for tables, sequences and functions created by later migrations.
alter default privileges for role postgres in schema public revoke all on tables from anon;
alter default privileges for role postgres in schema public revoke all on sequences from anon;
alter default privileges for role postgres in schema public revoke truncate, references, trigger on tables from authenticated;
alter default privileges for role postgres in schema public revoke execute on functions from anon;
