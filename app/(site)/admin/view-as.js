'use client';

import { useEffect, useMemo, useState } from 'react';
import { AccountScreen } from '../account/account-app';

const VIEW_ONLY = 'View only: nothing was changed.';

// Stands in for the signed-in agent's database client: returns their data, refuses every change.
function viewOnlyClient(sb, data, accountId) {
  const refused = { data: null, error: { message: VIEW_ONLY } };
  const chain = (result) => {
    const c = { then: (ok, bad) => Promise.resolve(result).then(ok, bad) };
    ['select', 'eq', 'gte', 'order', 'single', 'limit'].forEach((m) => (c[m] = () => c));
    return c;
  };
  return {
    viewOnly: VIEW_ONLY,
    auth: { getSession: async () => ({ data: { session: null } }) },
    rpc: async (fn, args) => {
      if (fn === 'kudos_my_account') return { data: data.account, error: null };
      if (fn === 'kudos_team') return { data: data.team, error: null };
      if (fn === 'kudos_pending_awards') return sb.rpc(fn, { p_account: accountId });
      if (fn === 'kudos_suggest_agents') return { data: [], error: null };
      if (fn === 'kudos_search_agents' || fn === 'kudos_agent_by_slug') return sb.rpc(fn, args);
      return refused;
    },
    from: (table) => {
      if (table === 'kudos_awards_public') return { select: (cols) => sb.from(table).select(cols) };
      return {
        select: () => chain({ data: table === 'kudos_widget_events' ? data.events : [], error: null }),
        insert: () => chain(refused),
        update: () => chain(refused),
        upsert: () => chain(refused),
        delete: () => chain(refused)
      };
    }
  };
}

export default function ViewAs({ sb, accountId, siteUrl, awardFormUrl, billing, onExit }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [plan, setPlan] = useState(null); // 'free' | 'pro'

  useEffect(() => {
    let live = true;
    sb.rpc('kudos_admin_account', { p_account: accountId }).then(({ data: d, error: e }) => {
      if (!live) return;
      if (e) return setError(e.message);
      setData(d);
      setPlan(d.account.agent?.is_pro ? 'pro' : 'free');
    });
    return () => {
      live = false;
    };
  }, [sb, accountId]);

  const client = useMemo(() => (data ? viewOnlyClient(sb, data, accountId) : null), [sb, data, accountId]);
  const real = data?.account.agent?.is_pro ? 'pro' : 'free';
  const account = useMemo(() => {
    if (!data) return null;
    const a = data.account;
    return a.agent ? { ...a, agent: { ...a.agent, is_pro: plan === 'pro' } } : a;
  }, [data, plan]);
  const approved = account?.claim_status === 'approved' && account.agent;

  return (
    <>
      <div className="adm-viewing">
        <div className="wrap-wide">
          <span>
            Viewing as <strong>{account ? account.email : '…'}</strong>
            {account?.agent ? ` · ${account.agent.name}` : ''} · view only
          </span>
          <span className="adm-viewing-right">
            {approved && (
              <span className="acct-seg">
                {['free', 'pro'].map((p) => (
                  <button key={p} className={plan === p ? 'on' : ''} aria-pressed={plan === p} onClick={() => setPlan(p)}>
                    {p === 'free' ? 'Free' : 'Pro'}
                    {real === p ? ' (current)' : ''}
                  </button>
                ))}
              </span>
            )}
            <button className="btn adm-exit" onClick={onExit}>
              ← Back to admin
            </button>
          </span>
        </div>
      </div>
      {error ? (
        <main className="acct wrap">
          <p className="acct-error">{error}</p>
        </main>
      ) : !account ? (
        <main className="acct wrap">
          <p className="muted">Loading…</p>
        </main>
      ) : (
        <main className={`acct ${approved ? 'wrap-wide' : 'wrap'}`}>
          <div className="acct-top">
            <div>
              <p className="acct-eyebrow">Kudos for agents</p>
              <h1>{approved ? account.agent.name : 'Your Kudos account'}</h1>
            </div>
          </div>
          <AccountScreen
            sb={client}
            account={account}
            setAccount={() => {}}
            siteUrl={siteUrl}
            awardFormUrl={awardFormUrl}
            billing={billing}
            previewPlan={plan}
          />
        </main>
      )}
    </>
  );
}
