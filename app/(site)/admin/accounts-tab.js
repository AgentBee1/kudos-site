'use client';

import { useState } from 'react';

const date = (d) => (d ? new Date(d).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
const STATUS = { approved: 'Active', pending: 'Waiting for review', unclaimed: 'No agency chosen', rejected: 'Rejected' };
const isTest = (a) => /@agentbee\.net$/i.test(a.email);

function planLabel(a) {
  if (a.plan !== 'pro') return 'Free';
  if (a.has_subscription) return `Pro, ${a.interval === 'year' ? 'yearly' : 'monthly'} by card`;
  return `Pro, set by you${a.paid_until ? `, paid until ${date(a.paid_until)}` : ''}`;
}

function PlanControl({ sb, a, reload, post }) {
  const nextYear = () => {
    const d = new Date();
    d.setFullYear(d.getFullYear() + 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };
  const [open, setOpen] = useState(false);
  const [until, setUntil] = useState(nextYear);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const save = async (plan) => {
    setBusy(true);
    setError('');
    const { error: e } = await sb.rpc('kudos_admin_set_plan', {
      p_account: a.id,
      p_plan: plan,
      p_paid_until: plan === 'pro' ? until || null : null
    });
    if (e) {
      setBusy(false);
      return setError(e.message);
    }
    await post('refresh'); // public profile shows the change straight away
    await reload();
    setBusy(false);
    setOpen(false);
  };

  if (a.claim_status !== 'approved' || a.role !== 'owner' || a.has_subscription) return null;
  if (!open) {
    return (
      <button className="btn btn-ghost" onClick={() => setOpen(true)}>
        {a.plan === 'pro' ? 'Switch to Free' : 'Switch to Pro'}
      </button>
    );
  }
  return (
    <div className="adm-plan">
      {a.plan === 'pro' ? (
        <p className="small">
          Their widget and profile go back to 3 awards. Nothing is deleted.
        </p>
      ) : (
        <>
          <label className="small" htmlFor={`until-${a.id}`}>
            Paid until
          </label>
          <input id={`until-${a.id}`} type="date" value={until} onChange={(e) => setUntil(e.target.value)} />
          <p className="small muted">For agencies paying by invoice. The date is a reminder for you; Pro stays on until you switch it off.</p>
        </>
      )}
      <div className="adm-actions">
        <button className="btn btn-blue" disabled={busy} onClick={() => save(a.plan === 'pro' ? 'free' : 'pro')}>
          {busy ? 'Saving…' : a.plan === 'pro' ? 'Confirm Free' : 'Confirm Pro'}
        </button>
        <button className="btn btn-ghost" disabled={busy} onClick={() => setOpen(false)}>
          Cancel
        </button>
      </div>
      {error && <p className="acct-error">{error}</p>}
    </div>
  );
}

export default function AccountsTab({ sb, accounts, reload, post, onView }) {
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState('all');
  const term = q.trim().toLowerCase();
  const rows = accounts.filter(
    (a) =>
      (filter === 'all' || (filter === 'pro' ? a.plan === 'pro' : a.claim_status === filter)) &&
      (!term || [a.email, a.agent?.name, a.requested, a.agent?.country].some((v) => String(v || '').toLowerCase().includes(term)))
  );

  return (
    <div className="acct-card">
      <div className="adm-filter">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search agency, email or country" aria-label="Search accounts" />
        <select value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Filter accounts">
          <option value="all">All accounts</option>
          <option value="approved">Active</option>
          <option value="pending">Waiting for review</option>
          <option value="unclaimed">No agency chosen</option>
          <option value="rejected">Rejected</option>
          <option value="pro">On Pro</option>
        </select>
      </div>
      {rows.length === 0 ? (
        <p className="muted">No accounts match.</p>
      ) : (
        <ul className="acct-awards adm-accounts">
          {rows.map((a) => {
            const overdue = a.plan === 'pro' && !a.has_subscription && a.paid_until && new Date(a.paid_until) < new Date();
            return (
              <li key={a.id}>
                <div>
                  <strong>{a.agent?.name || a.requested || 'No agency yet'}</strong>{' '}
                  {isTest(a) && <span className="acct-plan">Test</span>}
                  <div className="small">
                    {a.email}
                    {a.claim_status === 'approved' ? (a.role === 'owner' ? ' · Owner' : ' · Team member') : ''}
                    {a.agent?.country ? ` · ${a.agent.country}` : ''}
                  </div>
                  <div className="muted small">
                    Joined {date(a.created_at)} · Last signed in {date(a.last_sign_in) || 'never'}
                  </div>
                </div>
                <div>
                  <span className={`adm-status ${a.claim_status}`}>{STATUS[a.claim_status]}</span>
                  {a.claim_status === 'approved' && (
                    <>
                      <div className="small">{a.role === 'owner' ? planLabel(a) : a.agent?.is_pro ? 'Agency is on Pro' : 'Agency is on Free'}</div>
                      {overdue && <div className="small acct-error">Payment date has passed</div>}
                      {a.subscription_status === 'past_due' && <div className="small acct-error">Card payment failed, Stripe is retrying</div>}
                      <div className="muted small">
                        {a.agent?.awards || 0} award{a.agent?.awards === 1 ? '' : 's'} · {a.views_30d || 0} widget views in 30 days
                      </div>
                      <div className="muted small">{a.domains?.length ? `Widget on ${a.domains.join(', ')}` : 'No website set for widget'}</div>
                    </>
                  )}
                </div>
                <div className="adm-row-actions">
                  <button className="btn btn-blue" onClick={() => onView(a.id)}>
                    View as
                  </button>
                  <PlanControl key={a.plan} sb={sb} a={a} reload={reload} post={post} />
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
