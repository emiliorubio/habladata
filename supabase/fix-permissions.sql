-- Fix rapido: "permission denied for table ..." en Supabase/PostgREST
-- Ejecuta esto en SQL Editor si ya corriste schema.sql y aun ves errores de permisos.

grant usage on schema public to anon, authenticated, service_role;
grant all privileges on all tables in schema public to anon, authenticated, service_role;
grant all privileges on all sequences in schema public to anon, authenticated, service_role;
grant all privileges on all routines in schema public to anon, authenticated, service_role;

alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public grant all on routines to anon, authenticated, service_role;

-- Opcional (storage). El backend usa service_role, pero esto evita problemas si usas API de Storage con otros roles.
grant usage on schema storage to anon, authenticated, service_role;
grant all privileges on all tables in schema storage to anon, authenticated, service_role;
grant all privileges on all sequences in schema storage to anon, authenticated, service_role;
