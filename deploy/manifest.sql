-- A verification manifest: counts and digests only, never content. Run it on the source and on the restored copy;
-- the two outputs must be identical. Works on any BINHI schema version (it lists whatever binhi_* tables exist).
\set ON_ERROR_STOP on
\pset format unaligned
\pset tuples_only on
\pset fieldsep ' '
select 'schema_tables ' || count(*) from information_schema.tables where table_schema = 'public' and table_name like 'binhi\_%';
select 'schema_columns_md5 ' || md5(string_agg(table_name || '.' || column_name || ':' || data_type || ':' || is_nullable || ':' || coalesce(column_default, ''), ',' order by table_name, ordinal_position))
  from information_schema.columns where table_schema = 'public' and table_name like 'binhi\_%';
select 'schema_indexes_md5 ' || md5(string_agg(indexname || ':' || indexdef, ',' order by indexname)) from pg_indexes where schemaname = 'public' and tablename like 'binhi\_%';
select 'schema_constraints_md5 ' || md5(coalesce(string_agg(conname || ':' || pg_get_constraintdef(c.oid), ',' order by conrelid::regclass::text, conname), ''))
  from pg_constraint c join pg_class r on r.oid = c.conrelid join pg_namespace n on n.oid = r.relnamespace where n.nspname = 'public' and r.relname like 'binhi\_%';
select 'migrations_applied ' || coalesce((select count(*)::text from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'drizzle' and c.relname = 'binhi_migrations'), '0');
-- exact row count and a content digest for every binhi_* table
select format('select %L || count(*) || %L || coalesce(md5(string_agg(md5(t::text), %L order by md5(t::text))), %L) from public.%I t;', 'rows ' || table_name || ' ', ' ', '', '-', table_name)
  from information_schema.tables where table_schema = 'public' and table_name like 'binhi\_%' order by table_name
\gexec
-- every stored media file still matches the size and SHA-256 recorded when it was uploaded
select 'assets_checked ' || count(*) || ' mismatched ' || count(*) filter (where a.byte_size <> octet_length(b.data) or a.sha256 <> encode(sha256(b.data), 'hex'))
  from binhi_assets a join binhi_asset_blobs b on b.key = a.storage_key where a.storage = 'postgres';
