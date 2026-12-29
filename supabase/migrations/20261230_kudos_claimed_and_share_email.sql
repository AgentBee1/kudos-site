-- * kudos_awards_public.is_claimed: true once someone at the agency has an approved Kudos account
--   (AgentBee test accounts don't count). Claimed profiles stop asking "Is this your agency?".
-- * New engagement email 'share_awards': once, 14 days after an account's first award.

create or replace view public.kudos_awards_public as
 select i.id as award_id,
    ((kudos_slugify(((ca.agency_name || ' '::text) || i.award_title)) || '-'::text) || "left"((i.id)::text, 6)) as award_slug,
    i.award_title,
    i.incident_date as award_date,
    ca.id as agent_id,
    ca.agency_name as agent_name,
    kudos_slugify(ca.agency_name) as agent_slug,
    ca.country as agent_country,
    ca.website as agent_website,
    ca.logo_url as agent_logo_url,
    coalesce(ca.is_kudos_client, false) as is_kudos_client,
    coalesce(inst.name, cia.agency_name) as issuer_name,
    coalesce(inst.country, cia.country) as issuer_country,
    i.original_source_url as source_url,
    coalesce(i.reviewed_at, i.created_at) as created_at,
        case
            when (i.issuing_agent_id is not null) then 'aggregator'::text
            when (i.issuing_institution_id is not null) then 'institution'::text
            else null::text
        end as issuer_type,
    cia.id as issuer_agent_id,
    kudos_slugify(cia.agency_name) as issuer_agent_slug,
    i.evidence_image_url as image_url,
    exists (select 1 from kudos_accounts k
             where k.agent_id = ca.id and k.claim_status = 'approved' and k.email !~* '@agentbee\.net$') as is_claimed
   from (((((incidents i
     join agents a on ((a.id = i.agent_id)))
     join agents ca on ((ca.id = coalesce(a.canonical_agent_id, a.id))))
     left join institutions inst on ((inst.id = i.issuing_institution_id)))
     left join agents ia on ((ia.id = i.issuing_agent_id)))
     left join agents cia on ((cia.id = coalesce(ia.canonical_agent_id, ia.id))))
  where ((i.award_title is not null) and (i.award_title <> ''::text) and (coalesce(i.is_voided, false) = false) and (i.review_status = 'approved'::text));

alter table public.kudos_engagement_emails drop constraint kudos_engagement_emails_kind_check;
alter table public.kudos_engagement_emails add constraint kudos_engagement_emails_kind_check
  check (kind in ('no_agency', 'no_awards_1', 'no_awards_2', 'widget_blocked', 'no_widget', 'share_awards', 'monthly', 'yearly'));

create or replace function public.kudos_engagement_due(p_now timestamptz default now())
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
  select f.id, 6, 'share_awards', '' from facts f
   where f.claim_status = 'approved' and f.awards > 0
     and greatest(f.approved_at, f.first_at) <= p_now - interval '14 days'
  union all
  select f.id, 7, 'monthly', to_char(m.last_month, 'YYYY-MM') from facts f cross join m
   where f.claim_status = 'approved' and extract(day from p_now at time zone 'UTC') <= 10
     and f.approved_at at time zone 'UTC' < m.this_month
     and (f.views > 0 or f.new_n > 0 or f.profile_visits + f.award_visits >= 5)
  union all
  select f.id, 8, 'yearly', to_char(p_now at time zone 'UTC', 'YYYY') from facts f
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

