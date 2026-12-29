-- Kudos engagement emails: reminders that keep agents moving after they sign up.
--
-- kudos_engagement_due(now) decides who is due what; the kudos-engagement edge function
-- sends it (Postmark broadcast stream) and records it in kudos_engagement_emails.
-- Nothing is sent until the 'kudos-engagement-daily' cron job is scheduled (see the end).
--
--   no_agency    signed in 2+ days ago, never chose an agency            once
--   no_awards_1  approved 3+ days ago, no awards listed or in review     once
--   no_awards_2  7+ days after no_awards_1, still none                   once
--   no_widget    has awards, 5+ days on, widget never seen on a website  once
--   monthly      last month's widget views, clicks and new awards        1st-10th, only if there's news
--   yearly       a year since approval, their newest award or last nudge yearly
--
-- Agency emails go to the account owner only. At most one email a week per person.
--
-- Undo:
--   select cron.unschedule('kudos-engagement-daily');   -- if it was switched on
--   drop function public.kudos_engagement_due(timestamptz), public.kudos_engagement_claim(uuid, text, text, text);
--   drop table public.kudos_engagement_emails;

create table if not exists public.kudos_engagement_emails (
  id         uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.kudos_accounts(id) on delete cascade,
  kind       text not null check (kind in ('no_agency', 'no_awards_1', 'no_awards_2', 'no_widget', 'monthly', 'yearly')),
  period     text not null default '',      -- '2026-12' for monthly, '2026' for yearly
  to_email   text not null,
  status     text not null default 'sending' check (status in ('sending', 'sent', 'failed', 'unsubscribed')),
  attempts   int  not null default 1,
  error      text,
  postmark_message_id text,
  created_at timestamptz not null default now(),
  sent_at    timestamptz,
  unique (account_id, kind, period)
);
alter table public.kudos_engagement_emails enable row level security;
revoke all on public.kudos_engagement_emails from anon, authenticated;
grant select on public.kudos_engagement_emails to anon, authenticated;   -- no policies: returns nothing to them
grant all on public.kudos_engagement_emails to service_role;

create or replace function public.kudos_engagement_due(p_now timestamptz default now())
returns table (
  account_id uuid, kind text, period text, email text, agency text, embed_key text,
  is_pro boolean, awards int, views int, clicks int, new_awards int, month_label text)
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
         ev.ever, ev.views, ev.clicks,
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
      select count(*) > 0 as ever,
             count(*) filter (where w.event = 'view'  and w.created_at at time zone 'UTC' >= m.last_month and w.created_at at time zone 'UTC' < m.this_month)::int as views,
             count(*) filter (where w.event = 'click' and w.created_at at time zone 'UTC' >= m.last_month and w.created_at at time zone 'UTC' < m.this_month)::int as clicks
        from public.kudos_widget_events w
        join public.kudos_embeds e on e.id = w.embed_id and e.account_id is not null
       where w.agent_id = acc.agent_id and w.created_at <= p_now) ev on true
    left join lateral (
      select e.embed_key from public.kudos_embeds e
       where e.agent_id = acc.agent_id and e.account_id is not null and e.is_active
       order by e.created_at limit 1) eb on true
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
  select f.id, 4, 'no_widget', '' from facts f
   where f.claim_status = 'approved' and f.awards > 0 and not f.ever and f.embed_key is not null
     and greatest(f.approved_at, f.first_at) <= p_now - interval '5 days'
  union all
  select f.id, 5, 'monthly', to_char(m.last_month, 'YYYY-MM') from facts f cross join m
   where f.claim_status = 'approved' and extract(day from p_now at time zone 'UTC') <= 10
     and f.approved_at at time zone 'UTC' < m.this_month
     and (f.views > 0 or f.new_n > 0)
  union all
  select f.id, 6, 'yearly', to_char(p_now at time zone 'UTC', 'YYYY') from facts f
   where f.claim_status = 'approved'
     and greatest(f.approved_at, f.last_at,
                  (select max(e.sent_at) from public.kudos_engagement_emails e
                    where e.account_id = f.id and e.kind = 'yearly')) <= p_now - interval '1 year'
)
select distinct on (f.id)
       f.id, c.kind, c.period, f.email, f.agency, f.embed_key, f.is_pro,
       f.awards, f.views, f.clicks, f.new_n, to_char(m.last_month, 'FMMonth YYYY')
  from candidates c
  join facts f on f.id = c.id
  cross join m
 where not exists (select 1 from public.kudos_engagement_emails e
                    where e.account_id = c.id and e.kind = c.kind and e.period = c.period
                      and (e.status <> 'failed' or e.attempts >= 3))
 order by f.id, c.pri
$$;

-- Reserve a send before calling Postmark, so two runs can never send the same email twice.
-- Returns null when it has already been reserved, sent, or has failed three times.
create or replace function public.kudos_engagement_claim(p_account uuid, p_kind text, p_period text, p_email text)
returns uuid
language sql
security definer
set search_path = ''
as $$
  insert into public.kudos_engagement_emails as e (account_id, kind, period, to_email)
  values (p_account, p_kind, p_period, p_email)
  on conflict (account_id, kind, period) do update
     set status = 'sending', attempts = e.attempts + 1, to_email = excluded.to_email, created_at = now(), error = null
   where e.status = 'failed' and e.attempts < 3
  returning e.id
$$;

revoke execute on function public.kudos_engagement_due(timestamptz) from public, anon, authenticated;
revoke execute on function public.kudos_engagement_claim(uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.kudos_engagement_due(timestamptz) to service_role;
grant execute on function public.kudos_engagement_claim(uuid, text, text, text) to service_role;

-- SWITCH ON (weekdays 05:00 UTC). Deliberately not run by this migration:
--   select cron.schedule('kudos-engagement-daily', '0 5 * * 1-5', $job$
--     select net.http_post(
--       url := 'https://mtatzzrbapftzwuxrcko.supabase.co/functions/v1/kudos-engagement',
--       headers := ('{"Content-Type": "application/json"}'::jsonb || private.edge_cron_headers()),
--       body := '{"live": true}'::jsonb,
--       timeout_milliseconds := 120000)
--   $job$);
