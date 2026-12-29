-- Kudos admin area (kudos.agentbee.net/admin).
--
-- Admins sign in with the same emailed link as agents. Every kudos_admin_* function first
-- checks kudos_is_admin(): the signed-in user's confirmed email must be listed in
-- kudos_admins AND the session must have come from an emailed link.
-- Purely additive: nothing agents use is changed.
--
-- Undo:
--   drop function public.kudos_admin_queue(), public.kudos_admin_search(text, text),
--     public.kudos_admin_review_claim(uuid, boolean, uuid, jsonb), public.kudos_admin_accounts(),
--     public.kudos_admin_account(uuid), public.kudos_admin_set_plan(uuid, text, date), public.kudos_is_admin();
--   drop table public.kudos_admins;

create table if not exists public.kudos_admins (
  email      text primary key check (email = lower(btrim(email))),
  created_at timestamptz not null default now()
);
alter table public.kudos_admins enable row level security;
revoke all on public.kudos_admins from anon, authenticated;
grant select on public.kudos_admins to anon, authenticated;   -- no policies: returns nothing to them
grant all on public.kudos_admins to service_role;
insert into public.kudos_admins (email) values ('admin@agentbee.net') on conflict do nothing;

create or replace function public.kudos_is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from auth.users u
      join public.kudos_admins k on k.email = lower(u.email)
     where u.id = auth.uid()
       and u.email_confirmed_at is not null
       and exists (
         select 1
           from jsonb_array_elements(
                  case when jsonb_typeof(auth.jwt() -> 'amr') = 'array' then auth.jwt() -> 'amr' else '[]'::jsonb end) m
          where m ->> 'method' in ('otp', 'magiclink'))
  )
$$;

-- ---------------------------------------------------------------- to review
create or replace function public.kudos_admin_queue()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.kudos_is_admin() then raise exception 'Admin access only.'; end if;

  return jsonb_build_object(
    'claims', coalesce((
      select jsonb_agg(jsonb_build_object(
        'account_id', k.id, 'email', k.email, 'requested_at', k.updated_at,
        'new_agency', case when k.agent_id is null and k.claim_note like '{%' then k.claim_note::jsonb end,
        'agent', case when a.id is not null then jsonb_build_object(
          'id', a.id, 'name', a.agency_name, 'website', a.website, 'country', a.country,
          'slug', public.kudos_slugify(a.agency_name),
          'awards', (select count(*) from public.kudos_awards_public w where w.agent_id = a.id)) end)
        order by k.updated_at)
      from public.kudos_accounts k
      left join public.agents a on a.id = k.agent_id
      where k.claim_status = 'pending'), '[]'),

    'awards', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', i.id, 'award_title', i.award_title, 'incident_date', i.incident_date,
          'original_source_url', i.original_source_url, 'evidence_image_url', i.evidence_image_url,
          'notify_agent', i.notify_agent, 'notify_institution', i.notify_institution,
          'submitted_by', i.submitted_by, 'description', i.description, 'created_at', i.created_at,
          'requested_agent_name', i.requested_agent_name, 'requested_agent_website', i.requested_agent_website,
          'agent', case when a.id is not null then jsonb_build_object(
            'id', a.id, 'name', c.agency_name, 'email', coalesce(nullif(a.email, ''), c.email),
            'branch', case when a.canonical_agent_id is not null then a.agency_name end) end,
          'institution', case when n.id is not null then jsonb_build_object(
            'id', n.id, 'name', n.name, 'contact_email', n.contact_email,
            'is_client', coalesce(n.is_client, false) or coalesce(n.status::text = 'Client', false)) end,
          'aggregator', g.agency_name,
          'others', coalesce((
            select jsonb_agg(jsonb_build_object(
              'title', o.award_title, 'date', o.incident_date, 'status', o.review_status,
              'issuer', coalesce(oi.name, og.agency_name),
              'same_issuer', coalesce(o.issuing_institution_id = i.issuing_institution_id
                                      or o.issuing_agent_id = i.issuing_agent_id, false))
              order by o.incident_date desc)
            from public.incidents o
            join public.agents oa on oa.id = o.agent_id
            left join public.institutions oi on oi.id = o.issuing_institution_id
            left join public.agents og on og.id = o.issuing_agent_id
            where coalesce(oa.canonical_agent_id, oa.id) = c.id
              and o.award_title is not null and o.review_status is distinct from 'pending'), '[]'))
        order by i.created_at)
      from public.incidents i
      left join public.agents a on a.id = i.agent_id
      left join public.agents c on c.id = coalesce(a.canonical_agent_id, a.id)
      left join public.institutions n on n.id = i.issuing_institution_id
      left join public.agents g on g.id = i.issuing_agent_id
      where i.review_status = 'pending'), '[]')
  );
end;
$$;

-- Agents (main brands) or institutions by name or website, closest match first.
create or replace function public.kudos_admin_search(p_kind text, p_q text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_q    text := lower(btrim(coalesce(p_q, '')));
  v_like text;
begin
  if not public.kudos_is_admin() then raise exception 'Admin access only.'; end if;
  if length(v_q) < 2 then return '[]'; end if;
  v_like := replace(replace(replace(v_q, '\', '\\'), '%', '\%'), '_', '\_');

  if p_kind = 'institutions' then
    return coalesce((
      select jsonb_agg(to_jsonb(x) - 'rank' order by x.rank, x.name) from (
        select n.id, n.name, n.country, n.contact_email,
               coalesce(n.is_client, false) or coalesce(n.status::text = 'Client', false) as is_client,
               case when lower(n.name) = v_q then 0 when lower(n.name) like v_like || '%' then 1
                    when lower(n.name) like '% ' || v_like || '%' then 2 else 3 end as rank
          from public.institutions n
         where lower(n.name) like '%' || v_like || '%'
         order by rank, n.name limit 12) x), '[]');
  end if;

  return coalesce((
    select jsonb_agg(to_jsonb(x) - 'rank' order by x.rank, x.name) from (
      select a.id, a.agency_name as name, a.country, a.website,
             case when lower(a.agency_name) = v_q or public.kudos_domain(a.website) = v_q then 0
                  when lower(a.agency_name) like v_like || '%' then 1
                  when lower(a.agency_name) like '% ' || v_like || '%' then 2 else 3 end as rank
        from public.agents a
       where a.canonical_agent_id is null
         and (lower(a.agency_name) like '%' || v_like || '%' or public.kudos_domain(a.website) = v_q)
       order by rank, a.agency_name limit 12) x), '[]');
end;
$$;

-- Approve (optionally linking an agent, or creating one) or reject a pending claim.
create or replace function public.kudos_admin_review_claim(
  p_account uuid, p_approve boolean, p_agent uuid default null, p_new_agent jsonb default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_acc   public.kudos_accounts;
  v_agent uuid := p_agent;
  v_name  text := btrim(coalesce(p_new_agent ->> 'name', ''));
begin
  if not public.kudos_is_admin() then raise exception 'Admin access only.'; end if;
  select * into v_acc from public.kudos_accounts where id = p_account for update;
  if not found then raise exception 'This claim no longer exists.'; end if;
  if v_acc.claim_status <> 'pending' then raise exception 'This claim is no longer waiting (it is now %).', v_acc.claim_status; end if;

  if p_approve then
    if v_agent is null and v_name <> '' then
      if exists (select 1 from public.agents where lower(btrim(agency_name)) = lower(v_name)) then
        raise exception 'An agent called "%" already exists. Pick it from the list instead.', v_name;
      end if;
      insert into public.agents (agency_name, website, country, risk_tier, risk_tier_color)
      values (v_name, nullif(btrim(coalesce(p_new_agent ->> 'website', '')), ''),
              nullif(btrim(coalesce(p_new_agent ->> 'country', '')), ''), '🟢 Green', '#16A34A')
      returning id into v_agent;
    end if;
    if v_agent is null and v_acc.agent_id is null then
      raise exception 'Choose the agent record to link, or create a new one.';
    end if;
  end if;

  perform public.kudos_review_claim(p_account, p_approve, v_agent);
  update public.kudos_claim_tokens set used_at = now() where account_id = p_account and used_at is null;

  select * into v_acc from public.kudos_accounts where id = p_account;
  return jsonb_build_object('status', v_acc.claim_status, 'role', v_acc.role, 'email', v_acc.email);
end;
$$;

-- ---------------------------------------------------------------- accounts
create or replace function public.kudos_admin_accounts()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.kudos_is_admin() then raise exception 'Admin access only.'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', k.id, 'email', k.email, 'claim_status', k.claim_status, 'claim_method', k.claim_method,
      'role', k.role, 'created_at', k.created_at, 'last_sign_in', u.last_sign_in_at,
      'plan', k.plan, 'interval', k.billing_interval, 'subscription_status', k.subscription_status,
      'has_subscription', k.stripe_subscription_id is not null, 'paid_until', k.paid_until,
      'requested', case when k.agent_id is null and k.claim_note like '{%' then k.claim_note::jsonb ->> 'new_agency' end,
      'agent', case when a.id is not null then jsonb_build_object(
        'id', a.id, 'name', a.agency_name, 'country', a.country, 'slug', public.kudos_slugify(a.agency_name),
        'is_pro', coalesce(a.is_kudos_client, false),
        'awards', (select count(*) from public.kudos_awards_public w where w.agent_id = a.id)) end,
      'domains', e.allowed_domains,
      'views_30d', case when e.id is not null then
        (select count(*) from public.kudos_widget_events v
          where v.embed_id = e.id and v.event = 'view' and v.created_at > now() - interval '30 days') end)
      order by k.created_at desc)
    from public.kudos_accounts k
    left join auth.users u on u.id = k.user_id
    left join public.agents a on a.id = k.agent_id
    left join lateral (select x.id, x.allowed_domains from public.kudos_embeds x
                        where k.claim_status = 'approved' and x.agent_id = k.agent_id and x.account_id is not null
                        order by x.created_at limit 1) e on true), '[]');
end;
$$;

-- Everything one person's dashboard loads (same shape as kudos_my_account / kudos_team). Read only.
create or replace function public.kudos_admin_account(p_account uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_acc   public.kudos_accounts;
  v_embed public.kudos_embeds;
begin
  if not public.kudos_is_admin() then raise exception 'Admin access only.'; end if;
  select * into v_acc from public.kudos_accounts where id = p_account;
  if not found then raise exception 'Account not found.'; end if;
  if v_acc.claim_status = 'approved' then
    select * into v_embed from public.kudos_embeds
     where agent_id = v_acc.agent_id and account_id is not null order by created_at limit 1;
  end if;

  return jsonb_build_object(
    'account', jsonb_build_object(
      'id', v_acc.id, 'email', v_acc.email, 'claim_status', v_acc.claim_status, 'claim_method', v_acc.claim_method,
      'claim_note', v_acc.claim_note, 'role', v_acc.role, 'plan', v_acc.plan,
      'agent', (select jsonb_build_object(
          'id', a.id, 'name', a.agency_name, 'website', a.website, 'country', a.country,
          'slug', public.kudos_slugify(a.agency_name), 'logo_url', a.logo_url,
          'is_pro', coalesce(a.is_kudos_client, false))
        from public.agents a where a.id = v_acc.agent_id),
      'embed', case when v_embed.id is not null then to_jsonb(v_embed) - 'account_id' end),
    'team', case when v_acc.claim_status = 'approved' then jsonb_build_object(
      'can_manage', v_acc.role = 'owner',
      'me', v_acc.id,
      'members', coalesce((
        select jsonb_agg(jsonb_build_object('id', a.id, 'email', a.email, 'role', a.role, 'joined', a.claim_reviewed_at)
                         order by (a.role = 'owner') desc, a.claim_reviewed_at)
          from public.kudos_accounts a where a.agent_id = v_acc.agent_id and a.claim_status = 'approved'), '[]'),
      'invites', coalesce((
        select jsonb_agg(jsonb_build_object('id', i.id, 'email', i.email, 'created_at', i.created_at) order by i.created_at)
          from public.kudos_invites i where i.agent_id = v_acc.agent_id and i.accepted_at is null), '[]')) end,
    'events', coalesce((
      select jsonb_agg(jsonb_build_object('event', v.event))
        from public.kudos_widget_events v
       where v.embed_id = v_embed.id and v.created_at > now() - interval '30 days'), '[]')
  );
end;
$$;

-- Switch an agency between Free and Pro by hand (e.g. paid by bank transfer).
-- p_paid_until is a reminder for the admin; nothing switches off automatically.
create or replace function public.kudos_admin_set_plan(p_account uuid, p_plan text, p_paid_until date default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_acc public.kudos_accounts;
begin
  if not public.kudos_is_admin() then raise exception 'Admin access only.'; end if;
  if p_plan is null or p_plan not in ('free', 'pro') then raise exception 'Unknown plan.'; end if;
  select * into v_acc from public.kudos_accounts where id = p_account for update;
  if not found then raise exception 'Account not found.'; end if;
  if v_acc.claim_status <> 'approved' or v_acc.role is distinct from 'owner' then
    raise exception 'Only an approved agency owner account can have a plan.';
  end if;
  if v_acc.stripe_subscription_id is not null then
    raise exception 'This agency pays through Stripe. Change or cancel the subscription in Stripe instead.';
  end if;
  update public.kudos_accounts
     set plan = p_plan,
         subscription_status = case when p_plan = 'pro' then 'manual' end,
         billing_interval = null,
         paid_until = case when p_plan = 'pro' then p_paid_until::timestamptz end
   where id = p_account;
end;
$$;

revoke execute on function
  public.kudos_is_admin(), public.kudos_admin_queue(), public.kudos_admin_search(text, text),
  public.kudos_admin_review_claim(uuid, boolean, uuid, jsonb), public.kudos_admin_accounts(),
  public.kudos_admin_account(uuid), public.kudos_admin_set_plan(uuid, text, date)
  from public, anon;
grant execute on function
  public.kudos_is_admin(), public.kudos_admin_queue(), public.kudos_admin_search(text, text),
  public.kudos_admin_review_claim(uuid, boolean, uuid, jsonb), public.kudos_admin_accounts(),
  public.kudos_admin_account(uuid), public.kudos_admin_set_plan(uuid, text, date)
  to authenticated, service_role;
