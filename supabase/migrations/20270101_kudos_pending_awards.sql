-- Awards an agency has submitted that are still waiting for review, for the Awards tab.
-- Agents only ever get their own agency's; p_account is for the admin "view as" screen.
-- Purely additive. Undo: drop function public.kudos_pending_awards(uuid);

create or replace function public.kudos_pending_awards(p_account uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_agent uuid;
begin
  if p_account is not null then
    if not public.kudos_is_admin() then raise exception 'Admin access only.'; end if;
    select agent_id into v_agent from public.kudos_accounts where id = p_account and claim_status = 'approved';
  else
    select agent_id into v_agent from public.kudos_accounts where user_id = auth.uid() and claim_status = 'approved';
  end if;
  if v_agent is null then return '[]'; end if;

  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'award_id', i.id,
      'award_title', i.award_title,
      'award_date', i.incident_date,
      'created_at', i.created_at,
      -- The public form leaves the issuer in the description until it is matched in review.
      'issuer_name', coalesce(n.name, g.agency_name,
        substring(i.description from '" from (.+)\. Submitted via the public Kudos form')),
      'issuer_type', case when i.issuing_agent_id is not null then 'aggregator' else 'institution' end)
      order by i.created_at desc)
    from public.agents me
    join public.incidents i on true
    left join public.agents a on a.id = i.agent_id
    left join public.institutions n on n.id = i.issuing_institution_id
    left join public.agents g on g.id = i.issuing_agent_id
    where me.id = v_agent
      and i.review_status = 'pending'
      and nullif(btrim(i.award_title), '') is not null
      and not coalesce(i.is_voided, false)
      and (coalesce(a.canonical_agent_id, a.id) = me.id
           or (i.agent_id is null and lower(btrim(i.requested_agent_name)) = lower(btrim(me.agency_name))))
  ), '[]');
end;
$$;

revoke execute on function public.kudos_pending_awards(uuid) from public, anon;
grant execute on function public.kudos_pending_awards(uuid) to authenticated, service_role;
