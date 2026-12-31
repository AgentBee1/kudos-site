'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createClient } from '@supabase/supabase-js';
import EmbedPreview from '../../embed-preview';

let client;
export function getClient(url, key) {
  if (!client) {
    client = createClient(url, key, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'implicit' }
    });
  }
  return client;
}

const LAUNCH_PRICE = 'US$79/month or US$790/year (plus GST in Australia)';
const FREE_CAP = 3;
// Search, sort and filter only appear once the list is long enough to need them.
const LIST_TOOLS_FROM = 9;

export default function AccountApp({ supabaseUrl, supabaseKey, siteUrl, awardFormUrl, billing }) {
  // Created in the browser only (the server render just shows "Loading…").
  const sb = useMemo(
    () => (typeof window === 'undefined' || !supabaseUrl ? null : getClient(supabaseUrl, supabaseKey)),
    [supabaseUrl, supabaseKey]
  );
  const [session, setSession] = useState(undefined);
  const [account, setAccount] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!sb) return;
    sb.auth.getSession().then(({ data }) => setSession(data.session || null));
    const { data } = sb.auth.onAuthStateChange((_event, s) => setSession(s || null));
    return () => data.subscription.unsubscribe();
  }, [sb]);

  const load = useCallback(async () => {
    setError('');
    const { data, error: e } = await sb.rpc('kudos_my_account');
    if (e) setError(e.message);
    else setAccount(data);
  }, [sb]);

  useEffect(() => {
    if (session) load();
    else setAccount(null);
  }, [session?.user?.id, load]); // eslint-disable-line react-hooks/exhaustive-deps

  const signOut = async () => {
    await sb.auth.signOut();
    setAccount(null);
  };

  const status = account?.claim_status;
  const wide = status === 'approved';

  return (
    <main className={`acct ${wide ? 'wrap-wide' : 'wrap'}`}>
      <div className="acct-top">
        <div>
          <p className="acct-eyebrow">Kudos for agents</p>
          <h1>{account?.agent && status === 'approved' ? account.agent.name : 'Your Kudos account'}</h1>
        </div>
        {session && (
          <div className="acct-user">
            <span className="muted small">{session.user.email}</span>
            <button className="btn btn-ghost" onClick={signOut}>
              Sign out
            </button>
          </div>
        )}
      </div>

      {error && <p className="acct-error">{error}</p>}

      {session === undefined ? (
        <p className="muted">Loading…</p>
      ) : !session ? (
        <SignIn sb={sb} />
      ) : !account ? (
        !error && <p className="muted">Loading your account…</p>
      ) : (
        <AccountScreen sb={sb} account={account} setAccount={setAccount} siteUrl={siteUrl} awardFormUrl={awardFormUrl} billing={billing} />
      )}
    </main>
  );
}

// The screen for an account's current state. Also used by the admin "View as" page, which passes a
// view-only client (sb.viewOnly) and the plan to preview.
export function AccountScreen({ sb, account, setAccount, siteUrl, awardFormUrl, billing, previewPlan }) {
  if (account.claim_status === 'approved' && account.agent) {
    return (
      <Dashboard
        sb={sb}
        account={account}
        setAccount={setAccount}
        siteUrl={siteUrl}
        awardFormUrl={awardFormUrl}
        billing={billing}
        previewPlan={previewPlan}
      />
    );
  }
  if (account.claim_status === 'pending') return <Pending sb={sb} account={account} setAccount={setAccount} />;
  return <Claim sb={sb} account={account} setAccount={setAccount} />;
}

/* ---------------------------------------------------------------- Sign in */

export function SignIn({ sb, admin }) {
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())) return setError('Enter a valid email address.');
    setBusy(true);
    const { error: err } = await sb.auth.signInWithOtp({
      email: email.trim(),
      options: { emailRedirectTo: `${window.location.origin}${admin ? '/admin' : '/account'}${window.location.search}`, shouldCreateUser: true }
    });
    setBusy(false);
    if (err) setError(err.message);
    else setSent(true);
  };

  if (sent) {
    return (
      <div className="acct-card acct-narrow">
        <h2>Check your email</h2>
        <p>
          We've sent a sign-in link to <strong>{email}</strong>. Open it on this device to continue. It may take a
          minute to arrive, so check your spam folder if you don't see it.
        </p>
        <button className="btn btn-ghost" onClick={() => setSent(false)}>
          Use a different email
        </button>
      </div>
    );
  }

  if (admin) {
    return (
      <div className="acct-card acct-narrow">
        <h2>Sign in</h2>
        <p className="muted">Enter your admin email and we'll send you a sign-in link.</p>
        <form onSubmit={submit} className="acct-form">
          <label htmlFor="email">Admin email</label>
          <input id="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required />
          <button className="btn btn-gold btn-lg" disabled={busy}>
            {busy ? 'Sending…' : 'Email me a sign-in link'}
          </button>
          {error && <p className="acct-error">{error}</p>}
        </form>
      </div>
    );
  }

  return (
    <div className="acct-grid-2">
      <div className="acct-card">
        <h2>Sign in or create your free account</h2>
        <p className="muted">
          No password needed: we'll email you a sign-in link, and you'll stay signed in on this device.
        </p>
        <form onSubmit={submit} className="acct-form">
          <label htmlFor="email">Work email</label>
          <input
            id="email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@youragency.com"
            autoComplete="email"
            required
          />
          <button className="btn btn-gold btn-lg" disabled={busy}>
            {busy ? 'Sending…' : 'Email me a sign-in link'}
          </button>
          {error && <p className="acct-error">{error}</p>}
        </form>
        <p className="small muted">
          Tip: use an email at your agency's own website domain (not Gmail or similar) and your account is approved
          straight away.
        </p>
      </div>
      <div className="acct-pitch">
        <h2>Show your awards on your own website</h2>
        <ul>
          <li>Claim your agency's free Kudos profile</li>
          <li>Add awards you've received from universities and colleges</li>
          <li>Paste one line of code to show them on your website, optimised for desktop and mobile</li>
          <li>Preview exactly how it looks on desktop and mobile before you add it</li>
        </ul>
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------- Claim */

function AgencyRow({ r, busy, onClaim }) {
  return (
    <li>
      <div>
        <strong>{r.name}</strong>
        <div className="muted small">
          {[
            r.country,
            r.website,
            r.award_count ? `${r.award_count} award${r.award_count === 1 ? '' : 's'} on Kudos` : '',
            r.claimed ? 'Already managed by a colleague' : ''
          ]
            .filter(Boolean)
            .join(' · ')}
        </div>
      </div>
      <button className="btn btn-blue" disabled={!!busy} onClick={() => onClaim(r)}>
        {busy === r.id ? 'Please wait…' : r.claimed ? 'Join this team' : 'This is my agency'}
      </button>
    </li>
  );
}

function Claim({ sb, account, setAccount }) {
  const fromSlug = useMemo(
    () => (typeof window === 'undefined' ? '' : new URLSearchParams(window.location.search).get('claim') || ''),
    []
  );
  const [suggested, setSuggested] = useState(null); // agencies we think are theirs
  const [suggestNote, setSuggestNote] = useState('');
  const [showSearch, setShowSearch] = useState(false);
  const [q, setQ] = useState('');
  const [results, setResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [showNew, setShowNew] = useState(false);
  const [newAgency, setNewAgency] = useState({ name: '', website: '', country: '' });

  // 1. The profile they came from ("Claim this profile"), else 2. a match on their email domain.
  useEffect(() => {
    (async () => {
      if (fromSlug) {
        const { data } = await sb.rpc('kudos_agent_by_slug', { p_slug: fromSlug });
        if (data?.length) {
          setSuggested(data);
          setSuggestNote('You came from this agency’s Kudos profile.');
          return;
        }
      }
      const { data } = await sb.rpc('kudos_suggest_agents');
      if (data?.length) {
        setSuggested(data);
        setSuggestNote(`Matched to your email address (${account.email.split('@')[1]}).`);
      } else {
        setSuggested([]);
        setShowSearch(true);
      }
    })();
  }, [sb, fromSlug, account.email]);

  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) {
      setResults([]);
      setSearching(false);
      return;
    }
    setSearching(true);
    const t = setTimeout(async () => {
      const { data, error: e } = await sb.rpc('kudos_search_agents', { p_q: term });
      setSearching(false);
      if (e) setError(e.message);
      else setResults(data || []);
    }, 250);
    return () => clearTimeout(t);
  }, [q, sb]);

  const claim = async (agent) => {
    setError('');
    setBusy(agent.id);
    const { data, error: e } = await sb.rpc('kudos_claim_agent', { p_agent_id: agent.id });
    setBusy('');
    if (e) setError(e.message);
    else setAccount(data);
  };

  const submitNew = async (e) => {
    e.preventDefault();
    setError('');
    setBusy('new');
    const { data, error: err } = await sb.rpc('kudos_claim_new_agency', {
      p_name: newAgency.name,
      p_website: newAgency.website,
      p_country: newAgency.country
    });
    setBusy('');
    if (err) setError(err.message);
    else setAccount(data);
  };

  if (suggested === null) return <p className="muted">Loading…</p>;
  const term = q.trim();

  return (
    <div className="acct-card">
      {account.claim_status === 'rejected' && (
        <p className="acct-note">
          We couldn't confirm your last claim. Choose your agency again below, or contact admin@agentbee.net if you think
          this is a mistake.
        </p>
      )}

      {suggested.length > 0 && (
        <>
          <h2>{suggested.length === 1 ? 'Is this your agency?' : 'Is one of these your agency?'}</h2>
          <p className="muted small">{suggestNote}</p>
          <ul className="acct-results">
            {suggested.map((r) => (
              <AgencyRow key={r.id} r={r} busy={busy} onClaim={claim} />
            ))}
          </ul>
          {!showSearch && (
            <p className="small" style={{ marginTop: 14 }}>
              <button className="acct-link" onClick={() => setShowSearch(true)}>
                Not your agency? Search for it
              </button>
            </p>
          )}
        </>
      )}

      {showSearch && (
        <div style={suggested.length ? { marginTop: 22 } : undefined}>
          <h2>{suggested.length ? 'Search for your agency' : 'Find your agency'}</h2>
          {!suggested.length && (
            <p className="muted small">
              Signed in as <strong>{account.email}</strong>. If that email matches your agency's website you'll be
              approved straight away; otherwise we'll check and approve you, usually within one business day.
            </p>
          )}
          <input
            className="acct-search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Agency name or website"
            autoFocus
          />
          {term.length === 1 && <p className="muted small">Keep typing…</p>}
          {searching && <p className="muted small">Searching…</p>}
          {results.length > 0 && (
            <ul className="acct-results">
              {results.map((r) => (
                <AgencyRow key={r.id} r={r} busy={busy} onClaim={claim} />
              ))}
            </ul>
          )}
          {term.length >= 2 && !searching && results.length === 0 && <p className="muted small">No agencies found.</p>}
        </div>
      )}

      {error && <p className="acct-error">{error}</p>}

      <p className="small" style={{ marginTop: 18 }}>
        <button className="acct-link" onClick={() => setShowNew(!showNew)}>
          Agency not on Kudos?
        </button>
      </p>
      {showNew && (
        <form className="acct-form" onSubmit={submitNew}>
          <label htmlFor="na-name">Agency name</label>
          <input
            id="na-name"
            value={newAgency.name}
            onChange={(e) => setNewAgency({ ...newAgency, name: e.target.value })}
            required
          />
          <label htmlFor="na-web">Website</label>
          <input
            id="na-web"
            value={newAgency.website}
            onChange={(e) => setNewAgency({ ...newAgency, website: e.target.value })}
            placeholder="youragency.com"
          />
          <label htmlFor="na-country">Country</label>
          <input
            id="na-country"
            value={newAgency.country}
            onChange={(e) => setNewAgency({ ...newAgency, country: e.target.value })}
          />
          <button className="btn btn-gold" disabled={!!busy}>
            {busy === 'new' ? 'Sending…' : 'Send for review'}
          </button>
        </form>
      )}
    </div>
  );
}

/* ---------------------------------------------------------------- Pending */

function Pending({ sb, account, setAccount }) {
  let name = account.agent?.name;
  if (!name && account.claim_note) {
    try {
      name = JSON.parse(account.claim_note).new_agency;
    } catch {}
  }
  const [cancelError, setCancelError] = useState('');
  const cancel = async () => {
    const { data, error } = await sb.rpc('kudos_cancel_claim');
    if (error) setCancelError(error.message);
    else setAccount(data);
  };
  return (
    <div className="acct-card acct-narrow">
      <h2>We're checking your claim</h2>
      <p>
        You've asked to manage <strong>{name || 'your agency'}</strong> on Kudos. We check that{' '}
        <strong>{account.email}</strong> belongs to someone at the agency before giving access, usually within one
        business day. Come back to this page to get started once you're approved.
      </p>
      <p className="small muted">
        Faster next time: claims from an email at the agency's own website domain are approved automatically.
      </p>
      <button className="btn btn-ghost" onClick={cancel}>
        Cancel and choose a different agency
      </button>
      {cancelError && <p className="acct-error">{cancelError}</p>}
    </div>
  );
}

/* ---------------------------------------------------------------- Dashboard */

function Dashboard({ sb, account, setAccount, siteUrl, awardFormUrl, billing, previewPlan }) {
  const params = typeof window === 'undefined' ? new URLSearchParams() : new URLSearchParams(window.location.search);
  const upgraded = params.get('upgraded') === '1';
  const [tab, setTab] = useState(upgraded ? 'plan' : ['awards', 'share', 'team', 'plan'].includes(params.get('tab')) ? params.get('tab') : 'widget');

  // After Stripe Checkout the webhook switches the plan; refresh until it shows (up to ~30s).
  useEffect(() => {
    if (!upgraded || account.agent?.is_pro) return;
    let n = 0;
    const t = setInterval(async () => {
      n += 1;
      const { data } = await sb.rpc('kudos_my_account');
      if (data?.agent?.is_pro || n > 15) {
        clearInterval(t);
        if (data) setAccount(data);
      }
    }, 2000);
    return () => clearInterval(t);
  }, [upgraded]); // eslint-disable-line react-hooks/exhaustive-deps
  const [awards, setAwards] = useState(null);
  const [pending, setPending] = useState([]);
  const agent = account.agent;
  const isPro = Boolean(agent.is_pro);

  // Loads again when they come back to this page, e.g. after adding an award in another browser tab.
  useEffect(() => {
    let live = true;
    const load = () => {
      sb.from('kudos_awards_public')
        .select('award_id,award_title,issuer_name,issuer_type,award_date,award_slug,created_at')
        .eq('agent_id', agent.id)
        .order('award_date', { ascending: false })
        .then(({ data }) => live && setAwards((old) => data || old || []));
      sb.rpc('kudos_pending_awards').then(({ data }) => live && Array.isArray(data) && setPending(data));
    };
    const onShow = () => document.visibilityState === 'visible' && load();
    load();
    document.addEventListener('visibilitychange', onShow);
    return () => {
      live = false;
      document.removeEventListener('visibilitychange', onShow);
    };
  }, [sb, agent.id]);

  const setEmbed = (embed) => setAccount({ ...account, embed });

  return (
    <>
      <div className="acct-sub">
        <span className={`acct-plan ${isPro ? 'pro' : ''}`}>{isPro ? 'Kudos Pro' : 'Free plan'}</span>
        {/* The public profile page only exists once there's an award on it. */}
        {awards?.length > 0 && (
          <a href={`${siteUrl}/agent/${agent.slug}`} target="_blank" rel="noopener" className="small">
            View your Kudos profile ↗
          </a>
        )}
      </div>
      <nav className="tabs acct-tabs">
        {[
          ['widget', 'Website widget'],
          ['awards', `Awards${awards ? ` (${awards.length})` : ''}`],
          ['share', 'Share'],
          ['team', 'Team'],
          ['plan', 'Plan']
        ].map(([id, label]) => (
          <button key={id} className={`tab ${tab === id ? 'active' : ''}`} onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
      </nav>

      {!account.embed ? (
        <p className="acct-note">Your widget is being set up. Please refresh in a moment.</p>
      ) : tab === 'widget' ? (
        <WidgetTab sb={sb} embed={account.embed} setEmbed={setEmbed} isPro={isPro} siteUrl={siteUrl} awards={awards} previewPlan={previewPlan} />
      ) : tab === 'awards' ? (
        <AwardsTab
          sb={sb}
          embed={account.embed}
          setEmbed={setEmbed}
          isPro={isPro}
          awards={awards}
          pending={pending}
          agent={agent}
          awardFormUrl={awardFormUrl}
        />
      ) : tab === 'share' ? (
        <ShareTab awards={awards} agent={agent} isPro={isPro} siteUrl={siteUrl} onAdd={() => setTab('awards')} />
      ) : tab === 'team' ? (
        <TeamTab sb={sb} agent={agent} onLeft={setAccount} />
      ) : (
        <PlanTab sb={sb} isPro={isPro} agent={agent} isOwner={account.role === 'owner'} upgraded={upgraded} billing={billing} />
      )}
    </>
  );
}

function parseDomains(text) {
  return [
    ...new Set(
      text
        .split(/[\s,]+/)
        .map((d) =>
          d
            .toLowerCase()
            .trim()
            .replace(/^https?:\/\//, '')
            .replace(/\/.*$/, '')
            .replace(/^www\./, '')
        )
        .filter((d) => /^[a-z0-9.-]+\.[a-z]{2,}$/.test(d))
    )
  ];
}

function WidgetTab({ sb, embed, setEmbed, isPro, siteUrl, awards, previewPlan }) {
  const [layout, setLayout] = useState(embed.layout);
  const [theme, setTheme] = useState(embed.theme);
  const [accent, setAccent] = useState(embed.accent);
  const [previewAccent, setPreviewAccent] = useState(embed.accent);
  const [domains, setDomains] = useState((embed.allowed_domains || []).join('\n'));
  const [device, setDevice] = useState('desktop');
  const [showPro, setShowPro] = useState(false);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');
  const [copied, setCopied] = useState(false);
  const [stats, setStats] = useState(null);

  useEffect(() => {
    const t = setTimeout(() => /^#[0-9a-f]{6}$/i.test(accent) && setPreviewAccent(accent), 350);
    return () => clearTimeout(t);
  }, [accent]);

  useEffect(() => {
    const since = new Date(Date.now() - 30 * 864e5).toISOString();
    sb.from('kudos_widget_events')
      .select('event')
      .eq('embed_id', embed.id)
      .gte('created_at', since)
      .then(({ data }) => {
        const rows = data || [];
        setStats({ views: rows.filter((r) => r.event === 'view').length, clicks: rows.filter((r) => r.event === 'click').length });
      });
  }, [sb, embed.id]);

  const domainList = parseDomains(domains);
  const dirty =
    layout !== embed.layout ||
    theme !== embed.theme ||
    accent.toLowerCase() !== String(embed.accent).toLowerCase() ||
    domainList.join(',') !== (embed.allowed_domains || []).join(',');

  const save = async () => {
    setMsg('');
    if (!/^#[0-9a-f]{6}$/i.test(accent)) return setMsg('Accent colour must be a hex colour like #E0A83A.');
    setSaving(true);
    const { data, error } = await sb
      .from('kudos_embeds')
      .update({ layout, theme, accent, allowed_domains: domainList })
      .eq('id', embed.id)
      .select()
      .single();
    setSaving(false);
    if (error) return setMsg(error.message);
    setEmbed(data);
    setDomains(domainList.join('\n'));
    setMsg('Saved. Your website widget updates straight away.');
  };

  const snippet = `<script src="${siteUrl}/embed.js" data-key="${embed.embed_key}" async></script>`;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(snippet);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {}
  };

  const hidden = awards && !isPro ? Math.max(0, awards.length - FREE_CAP) : 0;

  return (
    <div className="acct-widget">
      <div className="acct-controls acct-card">
        <h3>Layout</h3>
        <div className="acct-options">
          {[
            ['wall', 'Wall', 'All awards, grouped by year'],
            ['carousel', 'Carousel', 'One scrolling row'],
            ['badge', 'Badge', 'Small link with your award count']
          ].map(([id, label, hint]) => (
            <label key={id} className={`acct-option ${layout === id ? 'on' : ''}`}>
              <input type="radio" name="layout" checked={layout === id} onChange={() => setLayout(id)} />
              <span>
                <strong>{label}</strong>
                <span className="muted small">{hint}</span>
              </span>
            </label>
          ))}
        </div>

        <h3>Theme</h3>
        <div className="acct-seg">
          {['light', 'dark'].map((t) => (
            <button key={t} className={theme === t ? 'on' : ''} onClick={() => setTheme(t)}>
              {t === 'light' ? 'Light' : 'Dark'}
            </button>
          ))}
        </div>

        <h3>Accent colour</h3>
        <div className="acct-color">
          <input type="color" value={/^#[0-9a-f]{6}$/i.test(accent) ? accent : '#e0a83a'} onChange={(e) => setAccent(e.target.value)} />
          <input value={accent} onChange={(e) => setAccent(e.target.value)} maxLength={7} />
        </div>

        <h3>Your website</h3>
        <p className="muted small">
          The widget only loads on these domains (and their subdomains). Leave empty while you're testing.
        </p>
        <textarea rows={3} value={domains} onChange={(e) => setDomains(e.target.value)} placeholder="youragency.com" />

        <button className="btn btn-gold btn-lg" disabled={!dirty || saving} onClick={save}>
          {saving ? 'Saving…' : dirty ? 'Save changes' : 'Saved'}
        </button>
        {msg && <p className="small acct-msg">{msg}</p>}

        {stats && (
          <p className="small muted" style={{ marginTop: 16 }}>
            Last 30 days: <strong>{stats.views}</strong> views · <strong>{stats.clicks}</strong> award clicks
          </p>
        )}
      </div>

      <div className="acct-preview">
        <div className="acct-preview-bar">
          <div className="acct-seg">
            {['desktop', 'mobile'].map((d) => (
              <button key={d} className={device === d ? 'on' : ''} onClick={() => setDevice(d)}>
                {d === 'desktop' ? 'Desktop' : 'Mobile'}
              </button>
            ))}
          </div>
          {!isPro && (
            <label className="small acct-toggle">
              <input type="checkbox" checked={showPro} onChange={(e) => setShowPro(e.target.checked)} /> Preview Kudos
              Pro
            </label>
          )}
        </div>
        {!isPro && !showPro && hidden > 0 && (
          <p className="small muted" style={{ margin: '0 0 10px' }}>
            Free plan: your widget shows 3 awards and links to the other {hidden} on Kudos.
          </p>
        )}
        <DeviceFrame device={device} domain={domainList[0]}>
          <EmbedPreview
            widgetKey={embed.embed_key}
            layout={layout}
            theme={theme}
            accent={previewAccent}
            preview={showPro ? 'pro' : previewPlan}
          />
        </DeviceFrame>

        <div className="acct-card" style={{ marginTop: 20 }}>
          <h3 style={{ marginTop: 0 }}>Add it to your website</h3>
          <p className="muted small">
            Paste this where you want your awards to appear: in a Custom HTML block (WordPress), an Embed element (Wix,
            Squarespace, Webflow) or straight into your page's HTML. Changes you save here appear automatically, so you
            only paste it once.
          </p>
          <pre className="acct-code">{snippet}</pre>
          <button className="btn btn-blue" onClick={copy}>
            {copied ? 'Copied ✓' : 'Copy code'}
          </button>
        </div>
      </div>
    </div>
  );
}

function DeviceFrame({ device, domain, children }) {
  const outer = useRef(null);
  const inner = useRef(null);
  const [scale, setScale] = useState(1);
  const [height, setHeight] = useState(400);
  const DESKTOP = 1200;

  useEffect(() => {
    if (device !== 'desktop') return;
    const update = () => {
      if (!outer.current || !inner.current) return;
      const s = Math.min(1, outer.current.clientWidth / DESKTOP);
      setScale(s);
      setHeight(inner.current.offsetHeight * s);
    };
    update();
    const ro = new ResizeObserver(update);
    if (outer.current) ro.observe(outer.current);
    if (inner.current) ro.observe(inner.current);
    return () => ro.disconnect();
  }, [device]);

  const site = (
    <>
      <div className="fake-nav">
        <span className="fake-logo" />
        <span className="fake-links" />
      </div>
      <div className="fake-hero" />
      <div className="fake-content">{children}</div>
      <div className="fake-footer" />
    </>
  );

  return (
    <div className={`device ${device}`}>
      <div className="device-chrome">
        <span className="dots">
          <i />
          <i />
          <i />
        </span>
        <span className="addr">{domain || 'youragency.com'}</span>
      </div>
      {device === 'desktop' ? (
        <div className="device-screen" ref={outer} style={{ height }}>
          <div className="device-inner" ref={inner} style={{ width: DESKTOP, transform: `scale(${scale})` }}>
            {site}
          </div>
        </div>
      ) : (
        <div className="device-screen">
          <div className="device-inner">{site}</div>
        </div>
      )}
    </div>
  );
}

const byText = (a, b) => (a || '').localeCompare(b || '', 'en', { sensitivity: 'base' });
const byDateDesc = (a, b) => (b.award_date || '').localeCompare(a.award_date || '');
const AWARD_SORTS = {
  newest: ['Newest award first', byDateDesc],
  oldest: ['Oldest award first', (a, b) => byDateDesc(b, a)],
  added: ['Recently added', (a, b) => (b.created_at || '').localeCompare(a.created_at || '')],
  issuer: ['Institution A–Z', (a, b) => byText(a.issuer_name, b.issuer_name) || byDateDesc(a, b)]
};
// Ignores case and accents, so "montreal" finds "Université de Montréal".
const plain = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

function AwardsTab({ sb, embed, setEmbed, isPro, awards, pending = [], agent, awardFormUrl }) {
  const [q, setQ] = useState('');
  const [sort, setSort] = useState('newest');
  const [year, setYear] = useState('');
  const [show, setShow] = useState('');
  const [featured, setFeatured] = useState(embed.featured_award_ids || []);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');

  if (!awards) return <p className="muted">Loading awards…</p>;

  const chosen = featured.filter((id) => awards.some((a) => a.award_id === id));
  // What the free widget shows right now: the saved choice, topped up with the latest.
  const savedIds = (embed.featured_award_ids || []).filter((id) => awards.some((a) => a.award_id === id));
  const onWidget = new Set(
    [...savedIds, ...awards.map((a) => a.award_id).filter((id) => !savedIds.includes(id))].slice(0, FREE_CAP)
  );

  const toggle = (id) => {
    setMsg('');
    if (chosen.includes(id)) setFeatured(chosen.filter((x) => x !== id));
    else if (chosen.length < FREE_CAP) setFeatured([...chosen, id]);
    else setMsg(`You can choose up to ${FREE_CAP} awards on the free plan.`);
  };

  const dirty = chosen.join(',') !== (embed.featured_award_ids || []).join(',');
  const save = async () => {
    setSaving(true);
    const { data, error } = await sb
      .from('kudos_embeds')
      .update({ featured_award_ids: chosen })
      .eq('id', embed.id)
      .select()
      .single();
    setSaving(false);
    if (error) return setMsg(error.message);
    setEmbed(data);
    setMsg('Saved.');
  };

  const addUrl = `${awardFormUrl}${awardFormUrl.includes('?') ? '&' : '?'}business=${encodeURIComponent(agent.name)}`;
  const addButton = (
    <a className="btn btn-gold" href={addUrl} target="_blank" rel="noopener">
      + Add an award
    </a>
  );
  // Free agencies only have something to choose once they have more awards than the widget shows.
  const canChoose = !isPro && awards.length > FREE_CAP;

  // Anything reviewed since the last load is already in `awards`.
  const waiting = pending.filter((p) => !awards.some((a) => a.award_id === p.award_id)).map((p) => ({ ...p, waiting: true }));
  const all = [...waiting, ...awards];
  const hasTools = all.length >= LIST_TOOLS_FROM;
  const years = [...new Set(all.map((a) => a.award_date?.slice(0, 4)).filter(Boolean))].sort().reverse();
  const words = plain(q).split(/\s+/).filter(Boolean);
  const matches = (a) =>
    words.every((w) => plain(`${a.award_title} ${a.issuer_name || ''}`).includes(w)) &&
    (!year || a.award_date?.startsWith(year)) &&
    (!show || (show === 'waiting' ? a.waiting : canChoose && onWidget.has(a.award_id)));
  // Awards waiting for review stay on top whatever the order, so a new submission is easy to spot.
  const rows = (hasTools ? all.filter(matches) : all).sort(
    (a, b) => Boolean(b.waiting) - Boolean(a.waiting) || AWARD_SORTS[hasTools ? sort : 'newest'][1](a, b)
  );
  const filtered = hasTools && Boolean(words.length || year || show);
  const clear = () => {
    setQ('');
    setYear('');
    setShow('');
  };

  if (all.length === 0) {
    return (
      <div className="acct-card">
        <h3 style={{ marginTop: 0 }}>Your awards on Kudos</h3>
        <p className="muted">
          No awards yet. Add your first one and it will appear on your Kudos profile and website widget once we've
          checked it, usually within a day.
        </p>
        {addButton}
      </div>
    );
  }

  return (
    <div className="acct-card">
      <div className="acct-row-head">
        <div>
          <h3 style={{ margin: 0 }}>Your awards on Kudos</h3>
          <p className="muted small" style={{ margin: '4px 0 0' }}>
            {isPro
              ? 'Kudos Pro: every award appears on your widget and profile.'
              : canChoose
                ? `Tick up to ${FREE_CAP} awards to show on your website widget. If you don't choose, we'll show your latest ${FREE_CAP}.`
                : awards.length
                  ? 'All your awards show on your website widget.'
                  : "Your awards will show on your website widget once we've checked them."}
          </p>
        </div>
        {addButton}
      </div>

      {hasTools && (
        <>
          <div className="acct-tools">
            <input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search by award or institution"
              aria-label="Search your awards by award or institution"
            />
            <select value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort awards">
              {Object.entries(AWARD_SORTS).map(([id, [label]]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
            {(years.length > 1 || year) && (
              <select value={year} onChange={(e) => setYear(e.target.value)} aria-label="Filter by year">
                <option value="">All years</option>
                {years.map((y) => (
                  <option key={y}>{y}</option>
                ))}
              </select>
            )}
            {(canChoose || waiting.length > 0 || show) && (
              <select value={show} onChange={(e) => setShow(e.target.value)} aria-label="Filter by status">
                <option value="">All awards</option>
                {(canChoose || show === 'widget') && <option value="widget">On your widget</option>}
                {(waiting.length > 0 || show === 'waiting') && <option value="waiting">Pending review</option>}
              </select>
            )}
          </div>
          <p className="small muted acct-count" role="status">
            {filtered ? `Showing ${rows.length} of ${all.length} awards` : `${all.length} awards`}
            {filtered && (
              <button className="acct-link" onClick={clear}>
                Clear
              </button>
            )}
          </p>
        </>
      )}

      {rows.length === 0 ? (
        <p className="acct-none muted">
          No awards match. If it isn't on Kudos yet, use “+ Add an award”.
        </p>
      ) : (
        <ul className="acct-awards">
          {rows.map((a) => {
            const on = canChoose && onWidget.has(a.award_id);
            return (
              <li key={a.award_id} className={on ? 'on' : ''}>
                {canChoose && (
                  <input
                    type="checkbox"
                    checked={chosen.includes(a.award_id)}
                    disabled={a.waiting}
                    style={a.waiting ? { visibility: 'hidden' } : undefined}
                    onChange={() => toggle(a.award_id)}
                    aria-label={`Show ${a.award_title} on my widget`}
                  />
                )}
                <div>
                  <strong>{a.award_title}</strong>
                  <div className="muted small">
                    {[
                      a.issuer_name && `${a.issuer_name}${a.issuer_type === 'aggregator' ? ' (agent aggregator)' : ''}`,
                      a.award_date?.slice(0, 4)
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </div>
                </div>
                {a.waiting && <span className="acct-tag waiting">Pending review</span>}
                {on && <span className="acct-tag">On your widget</span>}
              </li>
            );
          })}
        </ul>
      )}

      {canChoose && (
        <div className="acct-save">
          <button className="btn btn-blue" disabled={!dirty || saving} onClick={save}>
            {saving ? 'Saving…' : dirty ? 'Save choice' : 'Saved'}
          </button>
          <span className="small muted">
            {chosen.length} of {FREE_CAP} chosen
          </span>
          {msg && (
            <span className="small acct-msg" role="status">
              {msg}
            </span>
          )}
        </div>
      )}
      <p className="small muted" style={{ marginTop: 16 }}>
        We check new awards before they appear, usually within a day.
      </p>
    </div>
  );
}

// Copy-link and social buttons for the agency's public profile and each award page.
function ShareTab({ awards, agent, isPro, siteUrl, onAdd }) {
  if (!awards) return <p className="muted">Loading…</p>;
  if (!awards.length) {
    return (
      <div className="acct-card">
        <h3 style={{ marginTop: 0 }}>Share your awards</h3>
        <p className="muted">Once your first award is on Kudos, you can share your profile and each award from here.</p>
        <button className="btn btn-gold" onClick={onAdd}>
          Add your first award
        </button>
      </div>
    );
  }
  return (
    <div className="acct-card">
      <h3 style={{ marginTop: 0 }}>Your Kudos profile</h3>
      <p className="muted small">
        {isPro || awards.length <= FREE_CAP ? 'Shows all your awards.' : `Shows your latest ${FREE_CAP} awards.`} Use the
        link in your Instagram or LinkedIn bio, or your email signature.
      </p>
      <ShareLinks
        url={`${siteUrl}/agent/${agent.slug}`}
        text={`See ${agent.name.trim()}'s awards and recognition on Kudos by AgentBee`}
        label="your profile"
        showUrl
      />

      <h3 style={{ marginTop: 28 }}>Share one award</h3>
      <ul className="acct-awards acct-share-list">
        {awards.map((a) => (
          <li key={a.award_id}>
            <div>
              <a href={`${siteUrl}/award/${a.award_slug}`} target="_blank" rel="noopener">
                <strong>{a.award_title}</strong>
              </a>
              <div className="muted small">
                {a.issuer_name}
                {a.issuer_type === 'aggregator' ? ' (agent aggregator)' : ''}
                {a.award_date ? ` · ${a.award_date.slice(0, 4)}` : ''}
              </div>
            </div>
            <ShareLinks
              url={`${siteUrl}/award/${a.award_slug}`}
              text={`${agent.name.trim()} received ${a.award_title}${a.issuer_name ? ` from ${a.issuer_name}` : ''}`}
              label={a.award_title}
            />
          </li>
        ))}
      </ul>
    </div>
  );
}

function ShareLinks({ url, text, label, showUrl }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      window.prompt('Copy this link:', url);
    }
  };
  const u = encodeURIComponent(url);
  return (
    <div className="acct-share">
      {showUrl && <code className="acct-share-url">{url.replace('https://', '')}</code>}
      <button className="btn btn-blue" onClick={copy} aria-label={`Copy link to ${label}`}>
        {copied ? 'Copied' : 'Copy link'}
      </button>
      {[
        ['LinkedIn', `https://www.linkedin.com/sharing/share-offsite/?url=${u}`],
        ['Facebook', `https://www.facebook.com/sharer/sharer.php?u=${u}`],
        ['WhatsApp', `https://wa.me/?text=${encodeURIComponent(`${text}: ${url}`)}`]
      ].map(([name, href]) => (
        <a key={name} className="btn btn-ghost" href={href} target="_blank" rel="noopener" aria-label={`Share ${label} on ${name}`}>
          {name}
        </a>
      ))}
    </div>
  );
}

function PlanTab({ sb, isPro, agent, isOwner, upgraded, billing }) {
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const rows = [
    ['Awards on your website widget', `Your choice of ${FREE_CAP}`, 'All of them'],
    ['Awards on your Kudos profile', `Latest ${FREE_CAP}`, 'All of them'],
    ['Logo and "Visit website" button on Kudos', '—', '✓'],
    ['Widget layouts and colours', '✓', '✓'],
    ['"Listed on AgentBee Kudos" mark', '✓', '✓'],
    ['Price', 'Free', LAUNCH_PRICE]
  ];
  const invoiceMail = `mailto:admin@agentbee.net?subject=${encodeURIComponent(
    `Kudos Pro yearly invoice for ${agent.name}`
  )}&body=${encodeURIComponent('Please send us an invoice for Kudos Pro (yearly). We would like to pay by bank transfer.')}`;

  const go = async (path, body, key) => {
    setError('');
    if (sb.viewOnly) return setError(sb.viewOnly);
    setBusy(key);
    const { data } = await sb.auth.getSession();
    const res = await fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${data.session?.access_token || ''}` },
      body: JSON.stringify(body || {})
    });
    const out = await res.json().catch(() => ({}));
    if (res.ok && out.url) return (window.location.href = out.url);
    setBusy('');
    setError(out.error || 'Something went wrong. Please try again.');
  };

  return (
    <div className="acct-card">
      {upgraded && (
        <p className="acct-note">
          {isPro
            ? "🎉 Thanks! You're now on Kudos Pro: all your awards show on your website widget and Kudos profile."
            : 'Thanks! Confirming your payment… this page updates in a few seconds.'}
        </p>
      )}
      <h3 style={{ marginTop: 0 }}>{isPro ? "You're on Kudos Pro" : 'Upgrade to Kudos Pro'}</h3>
      <table className="acct-table">
        <thead>
          <tr>
            <th />
            <th>Free</th>
            <th>Kudos Pro</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([label, free, pro]) => (
            <tr key={label}>
              <td>{label}</td>
              <td>{free}</td>
              <td>
                <strong>{pro}</strong>
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      {!isOwner && (
        <p className="small muted">
          {isPro
            ? 'Billing is managed by your account owner (see the Team tab).'
            : 'Ask your account owner (see the Team tab) to upgrade your agency to Kudos Pro.'}
        </p>
      )}

      {isOwner && isPro && billing && (
        <>
          <button className="btn btn-blue btn-lg" disabled={!!busy} onClick={() => go('/api/billing/portal', null, 'portal')}>
            {busy === 'portal' ? 'Opening…' : 'Manage billing'}
          </button>
          <p className="small muted">Change your card, download tax invoices or cancel.</p>
        </>
      )}

      {isOwner && !isPro && !billing && (
        <>
          <a className="btn btn-gold btn-lg" href={`mailto:admin@agentbee.net?subject=${encodeURIComponent(`Kudos Pro for ${agent.name}`)}`}>
            Upgrade to Kudos Pro
          </a>
          <p className="small muted">Online payment is coming soon. Until then, email us and we'll set you up.</p>
        </>
      )}

      {isOwner && !isPro && billing && (
        <>
          <p className="small muted">Launch price for early members. Prices in US dollars; GST is added for Australian agencies.</p>
          <div className="acct-upgrade">
            <button className="btn btn-gold btn-lg" disabled={!!busy} onClick={() => go('/api/billing/checkout', { interval: 'month' }, 'month')}>
              {busy === 'month' ? 'Opening checkout…' : 'Upgrade: US$79 / month'}
            </button>
            <button className="btn btn-blue btn-lg" disabled={!!busy} onClick={() => go('/api/billing/checkout', { interval: 'year' }, 'year')}>
              {busy === 'year' ? 'Opening checkout…' : 'Upgrade: US$790 / year (2 months free)'}
            </button>
          </div>
          <p className="small muted">
            Secure payment by Stripe. Card not accepted? <a href={invoiceMail}>Ask for a yearly invoice</a> to pay by
            bank transfer.
          </p>
        </>
      )}
      {error && <p className="acct-error">{error}</p>}
    </div>
  );
}

function TeamTab({ sb, agent, onLeft }) {
  const [team, setTeam] = useState(null);
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  const run = async (fn, args, ok) => {
    setError('');
    setMsg('');
    setBusy(true);
    const { data, error: e } = await sb.rpc(fn, args);
    setBusy(false);
    if (e) return setError(e.message);
    if (fn === 'kudos_leave_team') return onLeft(data);
    setTeam(data);
    if (ok) setMsg(ok);
  };

  useEffect(() => {
    run('kudos_team');
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  if (!team) return <p className="muted">{error || 'Loading team…'}</p>;

  const invite = (e) => {
    e.preventDefault();
    run('kudos_invite_member', { p_email: email }, `Invitation sent to ${email.trim()}.`).then(() => setEmail(''));
  };
  const date = (d) => (d ? new Date(d).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' }) : '');

  return (
    <div className="acct-card">
      <h3 style={{ marginTop: 0 }}>People who can manage {agent.name}</h3>
      <p className="muted small">
        Everyone on the team can add awards and change the website widget. Colleagues who sign in with an email at your
        agency's website domain join automatically; anyone else needs an invitation.
      </p>
      <ul className="acct-awards">
        {team.members.map((m) => (
          <li key={m.id}>
            <div>
              <strong>{m.email}</strong>
              {m.id === team.me && <span className="muted"> (you)</span>}
              <div className="muted small">
                {m.role === 'owner' ? 'Owner' : 'Member'}
                {m.joined ? ` · joined ${date(m.joined)}` : ''}
              </div>
            </div>
            {team.can_manage && m.role !== 'owner' && (
              <button
                className="btn btn-ghost"
                disabled={busy}
                onClick={() => window.confirm(`Remove ${m.email} from the team?`) && run('kudos_remove_member', { p_account_id: m.id })}
              >
                Remove
              </button>
            )}
          </li>
        ))}
        {team.invites.map((i) => (
          <li key={i.id}>
            <div>
              <strong>{i.email}</strong>
              <div className="muted small">Invited {date(i.created_at)} · waiting for them to sign in</div>
            </div>
            {team.can_manage && (
              <button className="btn btn-ghost" disabled={busy} onClick={() => run('kudos_cancel_invite', { p_invite_id: i.id })}>
                Cancel
              </button>
            )}
          </li>
        ))}
      </ul>

      {team.can_manage ? (
        <form className="acct-invite" onSubmit={invite}>
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="colleague@email.com" required />
          <button className="btn btn-gold" disabled={busy}>
            Send invitation
          </button>
        </form>
      ) : (
        <p className="small muted">
          Only the owner can invite or remove people.{' '}
          <button
            className="acct-link"
            disabled={busy}
            onClick={() => window.confirm('Leave this team? You will lose access to this agency.') && run('kudos_leave_team')}
          >
            Leave this team
          </button>
        </p>
      )}
      {msg && <p className="small acct-msg">{msg}</p>}
      {error && <p className="acct-error">{error}</p>}
    </div>
  );
}
