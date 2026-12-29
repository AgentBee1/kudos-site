'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { getClient, SignIn } from '../account/account-app';
import ReviewTab from './review-tab';
import AccountsTab from './accounts-tab';
import ViewAs from './view-as';

function readUrl() {
  const p = new URLSearchParams(window.location.search);
  return { tab: p.get('tab') === 'accounts' ? 'accounts' : 'review', view: p.get('view') };
}

export default function AdminApp({ supabaseUrl, supabaseKey, siteUrl, reviewToolUrl, awardFormUrl, billing }) {
  const sb = useMemo(
    () => (typeof window === 'undefined' || !supabaseUrl ? null : getClient(supabaseUrl, supabaseKey)),
    [supabaseUrl, supabaseKey]
  );
  const [session, setSession] = useState(undefined);
  const [admin, setAdmin] = useState(undefined);
  const [error, setError] = useState('');
  const [nav, setNav] = useState({ tab: 'review', view: null });
  const [queue, setQueue] = useState(null);
  const [accounts, setAccounts] = useState(null);

  useEffect(() => {
    if (!sb) return;
    sb.auth.getSession().then(({ data }) => setSession(data.session || null));
    const { data } = sb.auth.onAuthStateChange((_e, s) => setSession(s || null));
    return () => data.subscription.unsubscribe();
  }, [sb]);

  useEffect(() => {
    const sync = () => setNav(readUrl());
    sync();
    window.addEventListener('popstate', sync);
    return () => window.removeEventListener('popstate', sync);
  }, []);

  const go = (next) => {
    const p = new URLSearchParams({ tab: next.tab });
    if (next.view) p.set('view', next.view);
    window.history.pushState(null, '', `/admin?${p}`);
    setNav({ tab: next.tab, view: next.view || null });
    window.scrollTo(0, 0);
  };

  const userId = session?.user?.id;
  useEffect(() => {
    setAdmin(undefined);
    setQueue(null);
    setAccounts(null);
    if (!userId) return;
    let live = true;
    sb.rpc('kudos_is_admin').then(({ data, error: e }) => {
      if (!live) return;
      if (e) setError(e.message);
      else setAdmin(data === true);
    });
    return () => {
      live = false;
    };
  }, [sb, userId]);

  const load = useCallback(async () => {
    setError('');
    const [q, a] = await Promise.all([sb.rpc('kudos_admin_queue'), sb.rpc('kudos_admin_accounts')]);
    if (q.error || a.error) return setError((q.error || a.error).message);
    setQueue(q.data);
    setAccounts(a.data);
  }, [sb]);

  useEffect(() => {
    if (admin) load();
  }, [admin, load]);

  // Server actions carry the admin's own sign-in.
  const post = useCallback(
    async (action, body) => {
      try {
        const { data } = await sb.auth.getSession();
        const res = await fetch(`/api/admin/${action}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${data.session?.access_token || ''}` },
          body: JSON.stringify(body || {})
        });
        const out = await res.json().catch(() => ({}));
        return res.ok ? { data: out } : { error: out.error || 'Something went wrong. Please try again.' };
      } catch {
        return { error: 'Could not reach the server. Check your connection and try again.' };
      }
    },
    [sb]
  );

  if (session && admin && nav.view) {
    return (
      <ViewAs
        key={nav.view}
        sb={sb}
        accountId={nav.view}
        siteUrl={siteUrl}
        awardFormUrl={awardFormUrl}
        billing={billing}
        onExit={() => go({ tab: 'accounts' })}
      />
    );
  }

  const waiting = queue ? queue.claims.length + queue.awards.length : null;

  return (
    <main className={`acct ${session && admin ? 'wrap-wide' : 'wrap'}`}>
      <div className="acct-top">
        <div>
          <p className="acct-eyebrow">AgentBee</p>
          <h1>Kudos admin</h1>
        </div>
        {session && (
          <div className="acct-user">
            <span className="muted small">{session.user.email}</span>
            <button className="btn btn-ghost" onClick={() => sb.auth.signOut()}>
              Sign out
            </button>
          </div>
        )}
      </div>

      {error && <p className="acct-error">{error}</p>}

      {session === undefined ? (
        <p className="muted">Loading…</p>
      ) : !session ? (
        <SignIn sb={sb} admin />
      ) : admin === undefined ? (
        !error && <p className="muted">Checking your access…</p>
      ) : !admin ? (
        <div className="acct-card acct-narrow">
          <h2>This page is for AgentBee admins</h2>
          <p>
            <strong>{session.user.email}</strong> doesn't have admin access. Sign out and sign in with your admin email,
            or go to <a href="/account">your Kudos account</a>.
          </p>
        </div>
      ) : (
        <>
          <div className="adm-bar">
            <nav className="tabs acct-tabs">
              <button className={`tab ${nav.tab === 'review' ? 'active' : ''}`} onClick={() => go({ tab: 'review' })}>
                To review{waiting === null ? '' : ` (${waiting})`}
              </button>
              <button className={`tab ${nav.tab === 'accounts' ? 'active' : ''}`} onClick={() => go({ tab: 'accounts' })}>
                Accounts{accounts ? ` (${accounts.length})` : ''}
              </button>
            </nav>
            <div className="adm-links small">
              <button className="acct-link" onClick={load}>
                Refresh
              </button>
              <a href={reviewToolUrl} target="_blank" rel="noopener">
                Add an award ↗
              </a>
              <a href={`${reviewToolUrl}/awards.html`} target="_blank" rel="noopener">
                All awards ↗
              </a>
            </div>
          </div>
          {!queue || !accounts ? (
            !error && <p className="muted">Loading…</p>
          ) : nav.tab === 'review' ? (
            <ReviewTab sb={sb} queue={queue} post={post} siteUrl={siteUrl} />
          ) : (
            <AccountsTab sb={sb} accounts={accounts} reload={load} post={post} onView={(id) => go({ tab: 'accounts', view: id })} />
          )}
        </>
      )}
    </main>
  );
}
