begin;

create table public.muster_workspaces (
  owner_id uuid primary key references auth.users (id) on delete cascade,
  revision integer not null check (revision > 0),
  payload jsonb not null check (jsonb_typeof(payload) = 'object'),
  updated_at timestamptz not null default now()
);

alter table public.muster_workspaces enable row level security;

create policy "Read your Muster workspace"
  on public.muster_workspaces for select to authenticated
  using ((select auth.uid()) = owner_id);

revoke all on public.muster_workspaces from public, anon, authenticated;
grant select on public.muster_workspaces to authenticated;

create function public.save_muster_workspace(p_owner_id uuid, p_expected_revision integer, p_payload jsonb)
returns table (revision integer, updated_at timestamptz)
language plpgsql security definer
set search_path = ''
as $$
declare
  account_id uuid := auth.uid();
begin
  if account_id is null or account_id is distinct from p_owner_id then
    raise exception 'Sign in to Muster' using errcode = '42501';
  end if;

  if p_expected_revision is null or p_expected_revision < 0
     or (p_payload -> 'v') is distinct from '1'::jsonb
     or jsonb_typeof(p_payload #> '{planner,projects}') is distinct from 'object' then
    raise exception 'Invalid Muster workspace' using errcode = '22023';
  end if;

  if p_expected_revision = 0 then
    return query insert into public.muster_workspaces as w (owner_id, revision, payload)
      values (account_id, 1, p_payload)
      on conflict on constraint muster_workspaces_pkey do nothing
      returning w.revision, w.updated_at;
  else
    return query update public.muster_workspaces as w
      set payload = p_payload, revision = w.revision + 1, updated_at = now()
      where w.owner_id = account_id and w.revision = p_expected_revision and w.payload <> p_payload
      returning w.revision, w.updated_at;
  end if;

  if not found then
    -- A retry after a lost response is safe if the same snapshot was already saved.
    return query select w.revision, w.updated_at from public.muster_workspaces as w
      where w.owner_id = account_id and w.payload = p_payload;
  end if;
end;
$$;

revoke all on function public.save_muster_workspace(uuid, integer, jsonb) from public, anon, authenticated;
grant execute on function public.save_muster_workspace(uuid, integer, jsonb) to authenticated;

commit;
