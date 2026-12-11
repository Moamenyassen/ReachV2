-- =====================================================================
-- Reach security lockdown (applied 2026-12-11 on RouteGenius).
--
-- Before: the public anon key (shipped in the frontend bundle) could read,
-- change and delete every table, including users and passwords, and could
-- call SECURITY DEFINER functions such as create_system_user.
--
-- After:
--   * anon can only read subscription_plans (public pricing).
--   * Signed-in users (Supabase Auth) see and change only their own
--     company's data; branch/route scoping for customers, routes and
--     visits is kept.
--   * Sysadmin tables and functions are reachable only by a sysadmin
--     (public.system_users) or the server's service role.
--   * Data functions run as the caller (SECURITY INVOKER) so RLS applies.
--
-- Revert: db/backup is in the project files as
--   reach-db-backup/2026-12-11-before-lockdown-restore.sql
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- 1. Helper functions (auth-based only, no client-supplied headers)
-- ---------------------------------------------------------------------
create or replace function public.current_company_id()
returns text language sql stable security definer set search_path = public as $$
  select company_id from public.app_users
  where auth_user_id = auth.uid() and coalesce(is_active, true)
  limit 1
$$;

create or replace function public.current_app_role()
returns text language sql stable security definer set search_path = public as $$
  select role from public.app_users
  where auth_user_id = auth.uid() and coalesce(is_active, true)
  limit 1
$$;

create or replace function public.current_app_user_id()
returns uuid language sql stable security definer set search_path = public as $$
  select id from public.app_users where auth_user_id = auth.uid() limit 1
$$;

create or replace function public.is_company_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(public.current_app_role() in ('ADMIN', 'MANAGER'), false)
$$;

create or replace function public.is_sysadmin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.system_users where id = auth.uid() and is_active = true)
$$;

-- Old helpers trusted the x-company-id request header, which any caller can set.
create or replace function public.get_current_company_id()
returns text language sql stable security definer set search_path = public as $$
  select public.current_company_id()
$$;

create or replace function public.get_request_company_id()
returns text language sql stable security definer set search_path = public as $$
  select public.current_company_id()
$$;

alter function public.is_admin_or_manager() set search_path = public;
alter function public.get_user_branch_ids() set search_path = public;
alter function public.get_user_route_ids() set search_path = public;
alter function public.get_user_company_id() set search_path = public;
alter function public.is_sys_admin() set search_path = public;
alter function public.update_last_login() set search_path = public;

-- New sign-ups may link to an existing legacy app_users row only if that
-- row is not already linked to another auth account.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $function$
declare
  new_app_user_id uuid;
  v_first_name text := coalesce(new.raw_user_meta_data->>'firstName', 'New');
  v_last_name  text := coalesce(new.raw_user_meta_data->>'lastName', 'User');
  v_phone      text := new.raw_user_meta_data->>'phone';
begin
  if exists (select 1 from public.app_users where username = new.email and auth_user_id is null) then
    update public.app_users
       set auth_user_id = new.id,
           email = coalesce(email, new.email),
           first_name = coalesce(first_name, v_first_name),
           last_name = coalesce(last_name, v_last_name),
           phone = coalesce(phone, v_phone)
     where username = new.email and auth_user_id is null
     returning id into new_app_user_id;
  elsif exists (select 1 from public.app_users where username = new.email) then
    -- Username already belongs to a linked account: do not hijack it.
    return new;
  else
    insert into public.app_users (id, username, email, first_name, last_name, phone, password,
                                  auth_user_id, role, is_active, is_registered_customer, created_at)
    values (gen_random_uuid(), new.email, new.email, v_first_name, v_last_name, v_phone, '',
            new.id, 'USER', true, false, now())
    returning id into new_app_user_id;
  end if;

  if not exists (select 1 from public.reach_customers where email = new.email) then
    insert into public.reach_customers (first_name, last_name, email, phone, status, linked_user_id, country)
    values (v_first_name, v_last_name, new.email, v_phone, 'lead', new_app_user_id,
            new.raw_user_meta_data->>'country');
  else
    update public.reach_customers set linked_user_id = new_app_user_id
     where email = new.email and linked_user_id is null;
  end if;
  return new;
end;
$function$;

-- Non-admin users may update their own row (preferences, names) but not
-- their role, company, active flag or auth link.
create or replace function public.app_users_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.role() = 'service_role' or public.is_sysadmin() then
    return new;
  end if;
  if (new.role is distinct from old.role
      or new.company_id is distinct from old.company_id
      or new.is_active is distinct from old.is_active
      or new.auth_user_id is distinct from old.auth_user_id)
     and not (public.is_company_admin() and old.company_id = public.current_company_id()
              and new.company_id = old.company_id
              and new.auth_user_id is not distinct from old.auth_user_id
              and coalesce(new.role, '') not in ('SYS_ADMIN', 'SYSADMIN')) then
    raise exception 'Not allowed to change role, company or account link';
  end if;
  return new;
end;
$$;
drop trigger if exists app_users_guard on public.app_users;
create trigger app_users_guard before update on public.app_users
  for each row execute function public.app_users_guard();

-- ---------------------------------------------------------------------
-- 2. Drop every existing policy in public and enable RLS everywhere
-- ---------------------------------------------------------------------
do $$
declare r record;
begin
  for r in select tablename, policyname from pg_policies where schemaname = 'public' loop
    execute format('drop policy %I on public.%I', r.policyname, r.tablename);
  end loop;
  for r in select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'public' and c.relkind = 'r' loop
    execute format('alter table public.%I enable row level security', r.relname);
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- 3. Table privileges: nothing for anon, no TRUNCATE for anyone but owner
-- ---------------------------------------------------------------------
revoke all on all tables in schema public from anon;
revoke truncate, references, trigger on all tables in schema public from authenticated;
grant select on public.subscription_plans to anon;
alter default privileges for role postgres in schema public revoke all on tables from anon;
alter default privileges for role postgres in schema public revoke all on functions from anon, public;

-- ---------------------------------------------------------------------
-- 4. Policies
-- ---------------------------------------------------------------------

-- 4a. Plain tenant tables: whole company, sysadmin sees all
do $$
declare t text;
begin
  foreach t in array array['company_kpi_snapshots','company_uploaded_data','history_logs',
                           'optimization_history','route_assignments','route_meta','route_versions',
                           'data_assist_projects','excel_workflows','promo_usages'] loop
    execute format($p$
      create policy tenant_all on public.%I for all to authenticated
        using (company_id::text = (select public.current_company_id()) or (select public.is_sysadmin()))
        with check (company_id::text = (select public.current_company_id()) or (select public.is_sysadmin()))
    $p$, t);
  end loop;
end $$;

-- 4b. Branch/route-scoped tables: keep per-branch read rules, admins write
create policy branches_read on public.company_branches for select to authenticated
  using ((select public.is_sysadmin())
         or (company_id::text = (select public.current_company_id())
             and ((select public.is_company_admin()) or name_en = any (public.get_user_branch_ids()))));

create policy customers_read on public.normalized_customers for select to authenticated
  using ((select public.is_sysadmin())
         or (company_id::text = (select public.current_company_id())
             and ((select public.is_company_admin())
                  or branch_id in (select b.id from public.company_branches b
                                   where b.name_en = any (public.get_user_branch_ids()))
                  or exists (select 1 from public.route_visits rv join public.routes r on r.id = rv.route_id
                             where rv.customer_id = normalized_customers.id
                               and r.name = any (public.get_user_route_ids())))));

create policy routes_read on public.routes for select to authenticated
  using ((select public.is_sysadmin())
         or (company_id::text = (select public.current_company_id())
             and ((select public.is_company_admin())
                  or name = any (public.get_user_route_ids())
                  or branch_id in (select b.id from public.company_branches b
                                   where b.name_en = any (public.get_user_branch_ids())))));

create policy visits_read on public.route_visits for select to authenticated
  using ((select public.is_sysadmin())
         or (company_id::text = (select public.current_company_id())
             and ((select public.is_company_admin())
                  or exists (select 1 from public.routes r
                             where r.id = route_visits.route_id
                               and r.name = any (public.get_user_route_ids())))));

do $$
declare t text;
begin
  foreach t in array array['company_branches','normalized_customers','routes','route_visits'] loop
    execute format($p$
      create policy admin_write on public.%I for all to authenticated
        using ((select public.is_sysadmin())
               or (company_id::text = (select public.current_company_id()) and (select public.is_company_admin())))
        with check ((select public.is_sysadmin())
               or (company_id::text = (select public.current_company_id()) and (select public.is_company_admin())))
    $p$, t);
  end loop;
end $$;

-- 4c. Users
create policy users_read on public.app_users for select to authenticated
  using (auth_user_id = auth.uid()
         or company_id = (select public.current_company_id())
         or (select public.is_sysadmin()));
create policy users_update_self on public.app_users for update to authenticated
  using (auth_user_id = auth.uid()) with check (auth_user_id = auth.uid());
create policy users_admin_write on public.app_users for all to authenticated
  using ((select public.is_sysadmin())
         or (company_id = (select public.current_company_id()) and (select public.is_company_admin())))
  with check ((select public.is_sysadmin())
         or (company_id = (select public.current_company_id()) and (select public.is_company_admin())));

-- 4d. Companies
create policy companies_read on public.companies for select to authenticated
  using (id = (select public.current_company_id()) or (select public.is_sysadmin()));
create policy companies_admin_update on public.companies for update to authenticated
  using ((id = (select public.current_company_id()) and (select public.current_app_role()) = 'ADMIN')
         or (select public.is_sysadmin()))
  with check ((id = (select public.current_company_id()) and (select public.current_app_role()) = 'ADMIN')
         or (select public.is_sysadmin()));
create policy companies_sysadmin on public.companies for all to authenticated
  using ((select public.is_sysadmin())) with check ((select public.is_sysadmin()));

-- 4e. Per-user rows
create policy analyses_own on public.user_analyses for all to authenticated
  using (user_id = auth.uid() or (select public.is_sysadmin()))
  with check (user_id = auth.uid());

create policy reach_customers_own on public.reach_customers for select to authenticated
  using (linked_user_id = (select public.current_app_user_id())::text
         or email = (auth.jwt()->>'email')
         or (select public.is_sysadmin()));
create policy reach_customers_insert_own on public.reach_customers for insert to authenticated
  with check (email = (auth.jwt()->>'email') or (select public.is_sysadmin()));
create policy reach_customers_update_own on public.reach_customers for update to authenticated
  using (linked_user_id = (select public.current_app_user_id())::text
         or email = (auth.jwt()->>'email') or (select public.is_sysadmin()))
  with check (linked_user_id = (select public.current_app_user_id())::text
         or email = (auth.jwt()->>'email') or (select public.is_sysadmin()));
create policy reach_customers_sysadmin_delete on public.reach_customers for delete to authenticated
  using ((select public.is_sysadmin()));

create policy license_requests_own on public.reach_license_requests for select to authenticated
  using (linked_user_id in (auth.uid(), (select public.current_app_user_id())) or (select public.is_sysadmin()));
create policy license_requests_insert_own on public.reach_license_requests for insert to authenticated
  with check (linked_user_id in (auth.uid(), (select public.current_app_user_id())));
create policy license_requests_sysadmin on public.reach_license_requests for all to authenticated
  using ((select public.is_sysadmin())) with check ((select public.is_sysadmin()));

-- 4f. Usage logs: write own company, read own company
do $$
declare t text;
begin
  foreach t in array array['gemini_usage_logs','market_scan_logs'] loop
    execute format($p$
      create policy usage_read on public.%I for select to authenticated
        using (company_id::text = (select public.current_company_id()) or (select public.is_sysadmin()));
      create policy usage_insert on public.%I for insert to authenticated
        with check (company_id::text = (select public.current_company_id()));
    $p$, t, t);
  end loop;
end $$;

create policy error_log_insert on public.system_error_log for insert to authenticated
  with check (company_id is null or company_id::text = (select public.current_company_id()));
create policy error_log_sysadmin on public.system_error_log for all to authenticated
  using ((select public.is_sysadmin())) with check ((select public.is_sysadmin()));

-- 4g. Shared catalogs: readable by signed-in users, sysadmin writes
create policy plans_read on public.subscription_plans for select to anon, authenticated using (true);
create policy promo_read on public.promo_codes for select to authenticated using (true);
create policy settings_read on public.system_settings for select to authenticated using (true);
create policy flags_read on public.company_feature_flags for select to authenticated
  using (company_id::text = (select public.current_company_id()));
create policy promo_usage_insert on public.promo_usage_logs for insert to authenticated with check (true);

do $$
declare t text;
begin
  foreach t in array array['subscription_plans','promo_codes','system_settings','company_feature_flags',
                           'promo_usage_logs','reach_global_leads','system_users','sysadmin_audit_log',
                           'sysadmin_login_attempts','affiliates'] loop
    execute format($p$
      create policy sysadmin_all on public.%I for all to authenticated
        using ((select public.is_sysadmin())) with check ((select public.is_sysadmin()))
    $p$, t);
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- 5. Views run as the caller so table RLS applies
-- ---------------------------------------------------------------------
alter view public.market_scan_monthly_usage set (security_invoker = true);
alter view public.subscription_enforcement_status set (security_invoker = true);
alter view public.view_branch_stats set (security_invoker = true);
alter view public.view_route_performance set (security_invoker = true);

-- ---------------------------------------------------------------------
-- 6. Functions
-- ---------------------------------------------------------------------
-- Data functions took a company id from the caller and bypassed RLS.
alter function public.company_has_related_data(text) security invoker;
alter function public.fetch_unique_upload_data(text, text, text, text) security invoker;
alter function public.fetch_unique_upload_data_with_counts(text, text, text, text) security invoker;
alter function public.get_company_branches(text, text[]) security invoker;
alter function public.get_company_branches(uuid) security invoker;
alter function public.get_company_regions(text) security invoker;
alter function public.get_company_routes(text, text[]) security invoker;
alter function public.get_company_routes(uuid, text[]) security invoker;
alter function public.get_dashboard_stats_from_upload(text, text[]) security invoker;
alter function public.get_distinct_upload_values(text, text, text, text) security invoker;
alter function public.get_filter_stats(text) security invoker;
alter function public.get_route_distinct_customer_count(text, text, text) security invoker;

-- Nobody but the server may call functions directly unless granted below.
do $$
declare r record;
begin
  for r in select p.oid::regprocedure as f from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.prokind = 'f'
             and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e') loop
    execute format('revoke execute on function %s from public, anon', r.f);
    execute format('grant execute on function %s to authenticated, service_role', r.f);
  end loop;
end $$;

-- Sysadmin and account functions: server (service role) only.
revoke execute on function public.create_system_user(text, text, text, text, jsonb) from authenticated;
revoke execute on function public.migrate_user_to_auth(text, text) from authenticated;
revoke execute on function public.verify_system_user_password(text, text) from authenticated;
revoke execute on function public.sysadmin_force_logout(uuid) from authenticated;
revoke execute on function public.sysadmin_set_user_blocked(uuid, boolean) from authenticated;
revoke execute on function public.sysadmin_effective_permissions(uuid) from authenticated;
revoke execute on function public.handle_new_user() from authenticated;
revoke execute on function public.update_last_login() from authenticated;
revoke execute on function public.app_users_guard() from authenticated;

commit;

-- Follow-up 1: the app_users guard checks only browser requests, so the
-- server (service role) and the SQL editor can still manage users.
create or replace function public.app_users_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if coalesce(auth.role(), '') not in ('authenticated', 'anon') or public.is_sysadmin() then
    return new;
  end if;
  if (new.role is distinct from old.role
      or new.company_id is distinct from old.company_id
      or new.is_active is distinct from old.is_active
      or new.auth_user_id is distinct from old.auth_user_id)
     and not (public.is_company_admin() and old.company_id = public.current_company_id()
              and new.company_id = old.company_id
              and new.auth_user_id is not distinct from old.auth_user_id
              and coalesce(new.role, '') not in ('SYS_ADMIN', 'SYSADMIN')) then
    raise exception 'Not allowed to change role, company or account link';
  end if;
  return new;
end;
$$;
revoke execute on function public.app_users_guard() from public, anon, authenticated;

-- Follow-up 2: pin search_path on every public function.
do $$
declare r record;
begin
  for r in select p.oid::regprocedure as f from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.prokind = 'f'
             and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
             and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%') loop
    execute format('alter function %s set search_path = public', r.f);
  end loop;
end $$;
