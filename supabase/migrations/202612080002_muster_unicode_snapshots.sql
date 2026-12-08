begin;

create or replace function public.save_muster_workspace(p_owner_id uuid, p_expected_revision integer, p_payload jsonb)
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
     or (p_payload -> 'v') is distinct from '1'::jsonb then
    raise exception 'Invalid Muster workspace' using errcode = '22023';
  end if;

  if p_payload ->> 'encoding' = 'json-text' then
    -- Validate the document without asking jsonb to decode the inner Unicode escapes.
    if jsonb_typeof(p_payload -> 'snapshot') is distinct from 'string'
       or json_typeof((p_payload ->> 'snapshot')::json) is distinct from 'object' then
      raise exception 'Invalid encoded Muster workspace' using errcode = '22023';
    end if;
  elsif jsonb_typeof(p_payload #> '{planner,projects}') is distinct from 'object' then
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

commit;
