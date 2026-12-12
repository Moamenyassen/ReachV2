-- Username login on Supabase Auth (2026-12-12)
--
-- Company users sign in with a username, not an email. Each app_users row gets
-- a Supabase Auth account whose email is derived from the username:
--   * a username that is already an email is used as is;
--   * a simple username (a-z 0-9 . _ -) becomes <username>@users.reach.internal;
--   * anything else becomes u-<first 32 hex of sha256(lower(username))>@users.reach.internal.
-- The browser derives the same email in src/services/authService.ts
-- (usernameToAuthEmail). Nobody ever sees or receives mail at these addresses.
--
-- When an admin adds a user or sets a password, the app writes the password to
-- app_users.password as before. A trigger moves it into Supabase Auth (bcrypt)
-- and blanks the column, so no plaintext password stays in app_users.

create or replace function public.username_to_auth_email(p_username text)
returns text language sql immutable set search_path = public, extensions as $$
  select case
    when position('@' in p_username) > 0 then lower(trim(p_username))
    when lower(trim(p_username)) ~ '^[a-z0-9._-]{1,60}$' then lower(trim(p_username)) || '@users.reach.internal'
    else 'u-' || left(encode(digest(convert_to(lower(trim(p_username)), 'UTF8'), 'sha256'), 'hex'), 32)
         || '@users.reach.internal'
  end
$$;

create or replace function public.app_users_provision_auth()
returns trigger language plpgsql security definer set search_path = public, extensions as $$
declare
  v_email text;
  v_uid uuid;
begin
  if coalesce(new.password, '') = '' then
    return new;
  end if;
  if tg_op = 'UPDATE' and new.auth_user_id is not null
     and new.password is not distinct from old.password then
    new.password := '';
    return new;
  end if;

  v_email := public.username_to_auth_email(new.username);
  v_uid := new.auth_user_id;
  if v_uid is null then
    select id into v_uid from auth.users where lower(email) = v_email limit 1;
    -- Never take over an auth account that another profile already uses.
    if v_uid is not null and exists (select 1 from public.app_users
                                     where auth_user_id = v_uid and id is distinct from new.id) then
      raise exception 'Login % is already used by another user', new.username;
    end if;
  end if;

  if v_uid is null then
    v_uid := gen_random_uuid();
    -- Tell handle_new_user not to create a second profile for this account.
    perform set_config('reach.provisioning', 'on', true);
    insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
                            raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
                            confirmation_token, recovery_token, email_change_token_new, email_change)
    values ('00000000-0000-0000-0000-000000000000', v_uid, 'authenticated', 'authenticated', v_email,
            crypt(new.password, gen_salt('bf')), now(),
            '{"provider":"email","providers":["email"]}'::jsonb,
            jsonb_build_object('firstName', new.first_name, 'lastName', new.last_name, 'username', new.username),
            now(), now(), '', '', '', '');
    insert into auth.identities (id, user_id, provider_id, provider, identity_data, last_sign_in_at, created_at, updated_at)
    values (gen_random_uuid(), v_uid, v_uid::text, 'email',
            jsonb_build_object('sub', v_uid::text, 'email', v_email, 'email_verified', true), now(), now(), now());
    perform set_config('reach.provisioning', 'off', true);
  else
    update auth.users
       set encrypted_password = crypt(new.password, gen_salt('bf')),
           email_confirmed_at = coalesce(email_confirmed_at, now()),
           updated_at = now()
     where id = v_uid;
  end if;

  new.auth_user_id := v_uid;
  new.password := '';
  return new;
end;
$$;

revoke execute on function public.app_users_provision_auth() from public, anon, authenticated;

-- Runs after app_users_guard (triggers fire in name order), so the guard sees
-- the row as the browser sent it.
drop trigger if exists app_users_provision_auth on public.app_users;
create trigger app_users_provision_auth before insert or update on public.app_users
  for each row execute function public.app_users_provision_auth();

-- handle_new_user: skip accounts created by the trigger above.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $function$
declare
  new_app_user_id uuid;
  v_first_name text := coalesce(new.raw_user_meta_data->>'firstName', 'New');
  v_last_name  text := coalesce(new.raw_user_meta_data->>'lastName', 'User');
  v_phone      text := new.raw_user_meta_data->>'phone';
begin
  if coalesce(current_setting('reach.provisioning', true), '') = 'on' then
    return new;
  end if;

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

-- Move every remaining legacy row (plaintext password, no auth account) over,
-- and blank plaintext passwords on rows that are already linked.
update public.app_users set password = password where coalesce(password, '') <> '';

-- ---------------------------------------------------------------------------
-- Sysadmin login on Supabase Auth
--
-- Each system_users row gets an auth account with the SAME id, so auth.uid()
-- equals system_users.id and is_sysadmin() is true for that session. Its email
-- is private and derived from the sysadmin email, so it never clashes with the
-- same person's company account:
--   sys-<first 32 hex of sha256(lower(email))>@sys.reach.internal
-- The browser derives the same email in src/services/authService.ts
-- (sysadminAuthEmail). system_users.password_hash is already bcrypt, so the
-- hash is copied as is and the password stays the same.

create or replace function public.sysadmin_auth_email(p_email text)
returns text language sql immutable set search_path = public, extensions as $$
  select 'sys-' || left(encode(digest(convert_to(lower(trim(p_email)), 'UTF8'), 'sha256'), 'hex'), 32)
         || '@sys.reach.internal'
$$;

create or replace function public.system_users_sync_auth()
returns trigger language plpgsql security definer set search_path = public, extensions as $$
declare
  v_email text := public.sysadmin_auth_email(new.email);
begin
  if new.password_hash is null or new.password_hash !~ '^\$2[aby]\$' then
    return new;
  end if;
  if exists (select 1 from auth.users where id = new.id) then
    update auth.users
       set email = v_email,
           encrypted_password = new.password_hash,
           email_confirmed_at = coalesce(email_confirmed_at, now()),
           banned_until = case when new.is_active then null else 'infinity'::timestamptz end,
           updated_at = now()
     where id = new.id;
  else
    perform set_config('reach.provisioning', 'on', true);
    insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
                            banned_until, raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
                            confirmation_token, recovery_token, email_change_token_new, email_change)
    values ('00000000-0000-0000-0000-000000000000', new.id, 'authenticated', 'authenticated', v_email,
            new.password_hash, now(),
            case when new.is_active then null else 'infinity'::timestamptz end,
            '{"provider":"email","providers":["email"],"sysadmin":true}'::jsonb,
            jsonb_build_object('displayName', new.display_name),
            now(), now(), '', '', '', '');
    insert into auth.identities (id, user_id, provider_id, provider, identity_data, last_sign_in_at, created_at, updated_at)
    values (gen_random_uuid(), new.id, new.id::text, 'email',
            jsonb_build_object('sub', new.id::text, 'email', v_email, 'email_verified', true), now(), now(), now());
    perform set_config('reach.provisioning', 'off', true);
  end if;
  return new;
end;
$$;

revoke execute on function public.system_users_sync_auth() from public, anon, authenticated;

drop trigger if exists system_users_sync_auth on public.system_users;
create trigger system_users_sync_auth after insert or update on public.system_users
  for each row execute function public.system_users_sync_auth();

update public.system_users set password_hash = password_hash;
