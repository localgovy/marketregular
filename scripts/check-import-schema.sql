-- Run against a disposable Supabase stack after its migrations, not against production.
-- This script checks the import functions and does not change data.
-- A failure means price writes are not ready. Leave OWNER_IMPORT_PRICE_WRITES unset.

do $$
declare
  revision text;
  menu_save regprocedure;
  import_commit regprocedure;
begin
  revision := pg_get_function_identity_arguments(
    'import_private.menu_revision(uuid,text,integer,boolean,boolean,text)'::regprocedure
  );
  if revision is null then
    raise exception 'menu revision is missing';
  end if;
  if to_regprocedure('public.save_owned_menu_item(uuid,uuid,text,text,integer,text,text[],boolean,boolean,boolean,boolean,text,text,integer,boolean)') is not null then
    raise exception 'the unguarded menu save is still installed';
  end if;
  menu_save := to_regprocedure('public.save_owned_menu_item(uuid,uuid,text,text,integer,text,text[],boolean,boolean,boolean,boolean,text,text,integer,boolean,text)');
  if menu_save is null
    or strpos(pg_get_functiondef(menu_save), 'if p_expected_revision is distinct from v_revision then') = 0 then
    raise exception 'the menu save must require a loaded revision before the write pilot';
  end if;
  import_commit := to_regprocedure('public.commit_vendor_import_prices(uuid,uuid,text,text,text,jsonb)');
  if import_commit is null
    or strpos(pg_get_functiondef(import_commit), 'v_hour + cardinality(v_ids) > 500 or v_day + cardinality(v_ids) > 2000') = 0 then
    raise exception 'the price commit must enforce changed-item budgets';
  end if;
  if to_regprocedure('public.owner_import_receipt(uuid,uuid,text)') is null then
    raise exception 'owner_import_receipt is missing';
  end if;
  if has_function_privilege('authenticated', 'public.commit_vendor_import_prices(uuid,uuid,text,text,text,jsonb)', 'execute') then
    raise exception 'authenticated can execute the import commit';
  end if;
  if has_function_privilege('anon', 'public.commit_vendor_import_prices(uuid,uuid,text,text,text,jsonb)', 'execute') then
    raise exception 'anon can execute the import commit';
  end if;
  if not has_function_privilege('service_role', 'public.commit_vendor_import_prices(uuid,uuid,text,text,text,jsonb)', 'execute') then
    raise exception 'service_role cannot execute the import commit';
  end if;
  if has_function_privilege('authenticated', 'public.owner_import_receipt(uuid,uuid,text)', 'execute')
    or has_function_privilege('anon', 'public.owner_import_receipt(uuid,uuid,text)', 'execute')
    or not has_function_privilege('service_role', 'public.owner_import_receipt(uuid,uuid,text)', 'execute') then
    raise exception 'import receipts must be service-role only';
  end if;
  if to_regprocedure('public.take_import_request(uuid)') is null then
    raise exception 'take_import_request is missing';
  end if;
  if to_regprocedure('public.take_import_probe(uuid)') is null then
    raise exception 'take_import_probe is missing';
  end if;
  if to_regprocedure('public.purge_import_receipts()') is null then
    raise exception 'purge_import_receipts is missing';
  end if;
  if has_function_privilege('authenticated', 'public.take_import_request(uuid)', 'execute')
    or has_function_privilege('anon', 'public.take_import_request(uuid)', 'execute') then
    raise exception 'import request counter is executable by the Data API';
  end if;
  if has_function_privilege('authenticated', 'public.take_import_probe(uuid)', 'execute')
    or has_function_privilege('anon', 'public.take_import_probe(uuid)', 'execute')
    or not has_function_privilege('service_role', 'public.take_import_probe(uuid)', 'execute') then
    raise exception 'import probe counter must be service-role only';
  end if;
  if has_function_privilege('authenticated', 'public.purge_import_receipts()', 'execute')
    or has_function_privilege('anon', 'public.purge_import_receipts()', 'execute') then
    raise exception 'receipt purge is executable by the Data API';
  end if;
  if not has_function_privilege('service_role', 'public.take_import_request(uuid)', 'execute')
    or not has_function_privilege('service_role', 'public.purge_import_receipts()', 'execute') then
    raise exception 'service_role cannot run import limits';
  end if;
  if has_table_privilege('authenticated', 'public.import_receipts', 'delete')
    or has_table_privilege('service_role', 'public.import_receipts', 'delete') then
    raise exception 'import receipts are deletable through the Data API';
  end if;
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name = 'import_receipts'
      and column_name in ('old_price_cents', 'new_price_cents')
  ) then
    raise exception 'import receipts still store prices';
  end if;
  if import_private.fold_label('naïve') is distinct from 'naive' then
    raise exception 'fold_label does not match the import comparison';
  end if;
  if not exists (
    select 1
    from pg_proc
    where pronamespace = 'public'::regnamespace
      and proname = 'commit_vendor_import_prices'
      and exists (
        select 1 from unnest(coalesce(proconfig, '{}'::text[])) as setting
        where setting like 'search_path=%'
          and setting !~ 'public'
      )
  ) then
    raise exception 'commit search_path is not empty';
  end if;
  if to_regnamespace('cron') is not null
    and not exists (
      select 1 from cron.job where jobname = 'import-receipt-purge-daily'
    ) then
    raise exception 'receipt purge is not scheduled';
  end if;
end $$;
