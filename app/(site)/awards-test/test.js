'use client';
// Test branch only: the Awards tab with made-up awards. Nothing is read from or saved to the database.
import { useEffect, useMemo, useState } from 'react';
import { AccountScreen } from '../account/account-app';

const ISSUERS = ['Example University', 'Université de Démo', 'Sample College', 'Riverside University', 'Northfield Institute', 'Harbour University', 'Bayview College'];
const TITLES = ['Certificate of Appreciation', 'Top Performing Agent', 'Gold Partner Award', 'Outstanding Performance Award', 'Rising Star'];
const make = (n) =>
  Array.from({ length: n }, (_, i) => ({
    award_id: `a${i}`,
    award_slug: `a${i}`,
    award_title: TITLES[(i * 3) % 5],
    issuer_name: ISSUERS[(i * 5) % 7],
    issuer_type: 'institution',
    award_date: `${2026 - Math.floor(i / 9)}-${String(12 - (i % 9)).padStart(2, '0')}-10`,
    created_at: `2026-12-${String(1 + ((i * 11) % 28)).padStart(2, '0')}T00:00:00Z`
  }));
const PENDING = [
  { award_id: 'p1', award_title: 'Partner of the Year', issuer_name: 'Lakeside University', issuer_type: 'institution', award_date: '2023-05-01', created_at: '2027-01-01T00:00:00Z' }
];

function Screen({ n, pend, pro }) {
  const [account, setAccount] = useState({
    claim_status: 'approved',
    role: 'owner',
    agent: { id: 'x', name: 'Sample Education', slug: 'sample-education', is_pro: pro },
    embed: { id: 'e', layout: 'wall', theme: 'light', accent: '#F5A623', featured_award_ids: [], allowed_domains: [] }
  });
  const sb = useMemo(() => {
    const awards = make(n);
    let embed = account.embed;
    return {
      rpc: async (fn) => ({ data: fn === 'kudos_pending_awards' && pend ? PENDING : [] }),
      from: (table) => {
        let result = { data: table === 'kudos_awards_public' ? awards : [] };
        const c = { then: (ok, bad) => Promise.resolve(result).then(ok, bad) };
        ['select', 'eq', 'gte', 'order', 'single'].forEach((m) => (c[m] = () => c));
        c.update = (v) => {
          embed = { ...embed, ...v };
          result = { data: embed, error: null };
          return c;
        };
        return c;
      }
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return <AccountScreen sb={sb} account={account} setAccount={setAccount} siteUrl="https://kudos.agentbee.net" awardFormUrl="#" billing={{}} />;
}

export default function Test() {
  const [v, setV] = useState(null);
  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    if (!p.get('tab')) {
      p.set('tab', 'awards');
      window.history.replaceState(null, '', `?${p}`);
    }
    setV({ n: Number(p.get('n') ?? 40), pend: p.get('pending') !== '0', pro: p.get('pro') === '1' });
  }, []);
  if (!v) return null;
  const link = (n, pro, label) => <a href={`?tab=awards&n=${n}${pro ? '&pro=1' : ''}`}>{label}</a>;
  return (
    <main className="acct wrap-wide">
      <p className="acct-note small">
        Test page with made-up awards. View as: {link(40, 0, 'Free, 40 awards')} · {link(40, 1, 'Pro, 40 awards')} · {link(5, 0, 'Free, 5 awards')} ·{' '}
        {link(0, 0, 'First award pending')}
      </p>
      <h1>Sample Education</h1>
      <Screen {...v} />
    </main>
  );
}
