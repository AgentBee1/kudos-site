-- Count visits to agents' profile and award pages, and include them in the monthly summary.
-- Visits alone only trigger a summary at 5 or more; below that the numbers aren't worth an email.

create table if not exists public.kudos_page_visits (
  id         bigint generated always as identity primary key,
  agent_id   uuid not null references public.agents(id) on delete cascade,
  award_id   uuid references public.incidents(id) on delete cascade,   -- null = the profile page
  source     text,                                                     -- referring site, e.g. linkedin.com
  created_at timestamptz not null default now()
);
create index if not exists kudos_page_visits_agent_time_idx on public.kudos_page_visits (agent_id, created_at desc);
alter table public.kudos_page_visits enable row level security;
revoke all on public.kudos_page_visits from anon, authenticated;
grant select on public.kudos_page_visits to anon, authenticated;   -- no anon policy: returns nothing
grant all on public.kudos_page_visits to service_role;
create policy "kudos_page_visits: team can read" on public.kudos_page_visits
  for select to authenticated using (public.kudos_is_member(agent_id));

-- Only accepts an agent (and award) that is publicly listed on Kudos.
create or replace function public.kudos_page_visit_log(p_agent uuid, p_award uuid default null, p_source text default null)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.kudos_page_visits (agent_id, award_id, source)
  select p_agent, p_award, left(p_source, 253)
   where exists (select 1 from public.kudos_awards_public p
                  where p.agent_id = p_agent and (p_award is null or p.award_id = p_award))
$$;
revoke execute on function public.kudos_page_visit_log(uuid, uuid, text) from public;
grant execute on function public.kudos_page_visit_log(uuid, uuid, text) to anon, authenticated, service_role;

drop function public.kudos_engagement_due(timestamptz);
create function public.kudos_engagement_due(p_now timestamptz default now())
returns table (
  account_id uuid, kind text, period text, email text, agency text, embed_key text,
  is_pro boolean, awards int, views int, clicks int, new_awards int, month_label text, blocked_domain text,
  profile_visits int, award_visits int)
language sql
stable
security definer
set search_path = ''
as $$
with m as (
  select date_trunc('month', p_now at time zone 'UTC') as this_month,
         date_trunc('month', p_now at time zone 'UTC') - interval '1 month' as last_month
),
acc as (
  select k.id, lower(btrim(k.email)) as email, k.claim_status, k.created_at,
         coalesce(k.claim_reviewed_at, k.created_at) as approved_at,
         k.agent_id, btrim(regexp_replace(a.agency_name, '\s+', ' ', 'g')) as agency,
         coalesce(a.is_kudos_client, false) as is_pro
    from public.kudos_accounts k
    left join public.agents a on a.id = k.agent_id
   where (k.claim_status = 'unclaimed'
          or (k.claim_status = 'approved' and k.role = 'owner' and k.agent_id is not null))
     and k.email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'
     and k.email !~* '@(agentbee\.net|example\.(com|org|net)|[^@]+\.(test|invalid|example))$'
     -- unsubscribed or bounced: never again
     and not exists (select 1 from public.kudos_engagement_emails e
                      where e.account_id = k.id and e.status = 'unsubscribed')
     -- weekly cap (2 hours' slack so a daily job doesn't drift to every 8 days)
     and not exists (select 1 from public.kudos_engagement_emails e
                      where e.account_id = k.id and e.status in ('sending', 'sent')
                        and coalesce(e.sent_at, e.created_at) > p_now - interval '7 days' + interval '2 hours')
),
facts as (
  select acc.*,
         aw.n as awards, aw.first_at, aw.last_at, aw.new_n,
         ev.ever, ev.live, ev.views, ev.clicks, bl.domain as blocked_domain,
         pv.profile_visits, pv.award_visits,
         eb.embed_key,
         exists (select 1 from public.incidents i
                  where i.award_title is not null and i.review_status = 'pending' and not coalesce(i.is_voided, false)
                    and (i.agent_id = acc.agent_id
                         or lower(btrim(i.requested_agent_name)) = lower(acc.agency))) as in_review
    from acc
    cross join m
    left join lateral (
      select count(*)::int as n, min(p.created_at) as first_at, max(p.created_at) as last_at,
             count(*) filter (where p.created_at at time zone 'UTC' >= m.last_month
                                and p.created_at at time zone 'UTC' < m.this_month)::int as new_n
        from public.kudos_awards_public p where p.agent_id = acc.agent_id and p.created_at <= p_now) aw on true
    left join lateral (
      -- agents' own widgets only; AgentBee demo widgets have no account_id
      select count(*) > 0 as ever,      -- 'blocked' counts: they've installed it, just not where it's allowed
             count(*) filter (where w.event = 'view' and w.created_at > p_now - interval '30 days') > 0 as live,
             count(*) filter (where w.event = 'view'  and w.created_at at time zone 'UTC' >= m.last_month and w.created_at at time zone 'UTC' < m.this_month)::int as views,
             count(*) filter (where w.event = 'click' and w.created_at at time zone 'UTC' >= m.last_month and w.created_at at time zone 'UTC' < m.this_month)::int as clicks
        from public.kudos_widget_events w
        join public.kudos_embeds e on e.id = w.embed_id and e.account_id is not null
       where w.agent_id = acc.agent_id and w.created_at <= p_now) ev on true
    left join lateral (
      select e.embed_key from public.kudos_embeds e
       where e.agent_id = acc.agent_id and e.account_id is not null and e.is_active
       order by e.created_at limit 1) eb on true
    left join lateral (
      -- the site the widget is most often blocked on, if it's still not on the allowed list
      select h.host as domain
        from public.kudos_widget_events w
        join public.kudos_embeds e on e.id = w.embed_id and e.account_id is not null and e.is_active
       cross join lateral (select regexp_replace(lower(w.domain), '^www\.', '') as host) h
       where w.agent_id = acc.agent_id and w.event = 'blocked'
         and w.created_at > p_now - interval '14 days' and w.created_at <= p_now
         and w.domain ~ '^[a-z0-9.-]+\.[a-z]{2,}$'
         and cardinality(e.allowed_domains) > 0
         and not exists (select 1 from unnest(e.allowed_domains) d(name)
                          where h.host = regexp_replace(lower(btrim(d.name)), '^www\.', '')
                             or right(h.host, length(regexp_replace(lower(btrim(d.name)), '^www\.', '')) + 1)
                                = '.' || regexp_replace(lower(btrim(d.name)), '^www\.', ''))
       group by h.host
      having min(w.created_at) <= p_now - interval '1 day'      -- a day to fix it themselves
       order by count(*) desc, h.host limit 1) bl on true
    left join lateral (
      select count(*) filter (where v.award_id is null)::int as profile_visits,
             count(*) filter (where v.award_id is not null)::int as award_visits
        from public.kudos_page_visits v
       where v.agent_id = acc.agent_id
         and v.created_at at time zone 'UTC' >= m.last_month and v.created_at at time zone 'UTC' < m.this_month) pv on true
),
candidates as (
  select f.id, 1 as pri, 'no_agency' as kind, '' as period from facts f
   where f.claim_status = 'unclaimed' and f.created_at <= p_now - interval '2 days'
  union all
  select f.id, 2, 'no_awards_1', '' from facts f
   where f.claim_status = 'approved' and f.awards = 0 and not f.in_review
     and f.approved_at <= p_now - interval '3 days'
  union all
  select f.id, 3, 'no_awards_2', '' from facts f
   where f.claim_status = 'approved' and f.awards = 0 and not f.in_review
     and exists (select 1 from public.kudos_engagement_emails e
                  where e.account_id = f.id and e.kind = 'no_awards_1' and e.status = 'sent')
  union all
  select f.id, 4, 'widget_blocked', f.blocked_domain from facts f
   where f.claim_status = 'approved' and f.blocked_domain is not null and not f.live
  union all
  select f.id, 5, 'no_widget', '' from facts f
   where f.claim_status = 'approved' and f.awards > 0 and not f.ever and f.embed_key is not null
     and greatest(f.approved_at, f.first_at) <= p_now - interval '5 days'
  union all
  select f.id, 6, 'monthly', to_char(m.last_month, 'YYYY-MM') from facts f cross join m
   where f.claim_status = 'approved' and extract(day from p_now at time zone 'UTC') <= 10
     and f.approved_at at time zone 'UTC' < m.this_month
     and (f.views > 0 or f.new_n > 0 or f.profile_visits + f.award_visits >= 5)
  union all
  select f.id, 7, 'yearly', to_char(p_now at time zone 'UTC', 'YYYY') from facts f
   where f.claim_status = 'approved'
     and greatest(f.approved_at, f.last_at,
                  (select max(e.sent_at) from public.kudos_engagement_emails e
                    where e.account_id = f.id and e.kind = 'yearly')) <= p_now - interval '1 year'
)
select distinct on (f.id)
       f.id, c.kind, c.period, f.email, f.agency, f.embed_key, f.is_pro,
       f.awards, f.views, f.clicks, f.new_n, to_char(m.last_month, 'FMMonth YYYY'), f.blocked_domain,
       f.profile_visits, f.award_visits
  from candidates c
  join facts f on f.id = c.id
  cross join m
 where not exists (select 1 from public.kudos_engagement_emails e
                    where e.account_id = c.id and e.kind = c.kind and e.period = c.period
                      and (e.status <> 'failed' or e.attempts >= 3))
 order by f.id, c.pri
$$;

revoke execute on function public.kudos_engagement_due(timestamptz) from public, anon, authenticated;
grant execute on function public.kudos_engagement_due(timestamptz) to service_role;
