'use client';

import { useEffect, useState } from 'react';

const date = (d) => (d ? new Date(d).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' }) : 'no date');
const domain = (s) =>
  String(s || '').toLowerCase().trim().replace(/^.*@/, '').replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/^www\./, '');
// Only ever link to http(s): these values are typed in by the public.
const href = (w) => {
  const s = String(w || '').trim();
  if (!s) return null;
  try {
    const u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(s) ? s : `https://${s}`);
    return /^https?:$/.test(u.protocol) ? u.href : null;
  } catch {
    return null;
  }
};
const Ext = ({ to, children }) =>
  href(to) ? (
    <a href={href(to)} target="_blank" rel="noopener noreferrer">
      {children} ↗
    </a>
  ) : (
    <span>{children}</span>
  );

export default function ReviewTab({ sb, queue, post, siteUrl }) {
  if (!queue.claims.length && !queue.awards.length) {
    return (
      <div className="acct-card adm-empty">
        <h2>Nothing waiting</h2>
        <p className="muted">New agency claims and submitted awards appear here.</p>
      </div>
    );
  }
  return (
    <>
      <h2 className="adm-h">Agency claims ({queue.claims.length})</h2>
      {queue.claims.length ? (
        queue.claims.map((c) => <ClaimCard key={c.account_id} sb={sb} c={c} siteUrl={siteUrl} />)
      ) : (
        <p className="muted">No claims waiting.</p>
      )}
      <h2 className="adm-h">Awards ({queue.awards.length})</h2>
      {queue.awards.length ? (
        queue.awards.map((a) => <AwardCard key={a.id} sb={sb} a={a} post={post} />)
      ) : (
        <p className="muted">No awards waiting.</p>
      )}
    </>
  );
}

/* Search box over agents or institutions. `initial` runs a first search straight away. */
function Picker({ sb, kind, picked, onPick, initial = '', extra = '', label }) {
  const [q, setQ] = useState(initial);
  const [rows, setRows] = useState(null);

  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) return setRows(null);
    let live = true;
    const t = setTimeout(async () => {
      // On the first search also match the claimant's website, in case the name differs.
      const terms = extra && q === initial ? [term, extra] : [term];
      const res = await Promise.all(terms.map((p_q) => sb.rpc('kudos_admin_search', { p_kind: kind, p_q })));
      if (!live) return;
      const seen = new Set();
      setRows(res.flatMap((r) => r.data || []).filter((r) => !seen.has(r.id) && seen.add(r.id)));
    }, 250);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [q]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="adm-picker">
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={label} aria-label={label} />
      {rows && (
        <div className="adm-options">
          {rows.length === 0 && <p className="muted small">No matches.</p>}
          {rows.map((r) => (
            <button key={r.id} type="button" className={picked?.id === r.id ? 'on' : ''} aria-pressed={picked?.id === r.id} onClick={() => onPick(r)}>
              <strong>{r.name}</strong>
              <span className="muted small">{[r.country, domain(r.website)].filter(Boolean).join(' · ')}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function NewAgentFields({ value, onChange }) {
  return (
    <div className="acct-form">
      {[
        ['name', 'Agency name'],
        ['country', 'Country'],
        ['website', 'Website']
      ].map(([k, label]) => (
        <label key={k}>
          {label}
          <input value={value[k]} onChange={(e) => onChange({ ...value, [k]: e.target.value })} />
        </label>
      ))}
    </div>
  );
}

/* ---------------------------------------------------------------- Claims */

function ClaimCard({ sb, c, siteUrl }) {
  const na = c.new_agency;
  const site = c.agent ? c.agent.website : na?.website;
  const [picked, setPicked] = useState(null);
  const [create, setCreate] = useState(false);
  const [fields, setFields] = useState({ name: na?.new_agency || '', country: na?.country || '', website: na?.website || '' });
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [done, setDone] = useState(null);

  const match = domain(site) && domain(c.email) === domain(site);
  const ready = c.agent || (create ? fields.name.trim() : picked);

  const act = async (approve) => {
    if (!approve && !window.confirm(`Reject ${c.email}'s claim?`)) return;
    setBusy(approve ? 'approve' : 'reject');
    setError('');
    const { data, error: e } = await sb.rpc('kudos_admin_review_claim', {
      p_account: c.account_id,
      p_approve: approve,
      p_agent: approve && !c.agent && !create ? picked.id : null,
      p_new_agent: approve && !c.agent && create ? fields : null
    });
    setBusy('');
    if (e) setError(e.message);
    else setDone(data);
  };

  return (
    <div className="acct-card adm-card">
      <div>
        <h3 className="adm-title">{c.agent?.name || na?.new_agency || 'Unknown agency'}</h3>
        <p className="small muted">
          {na ? 'New agency, not linked to an agent record yet' : `${c.agent?.awards || 0} awards on Kudos`}
          {(c.agent?.country || na?.country) && ` · ${c.agent?.country || na.country}`}
        </p>
        <p className="small">
          {domain(site) ? <Ext to={site}>{domain(site)}</Ext> : 'No website on file'}
          {c.agent && (
            <>
              {' · '}
              <Ext to={`${siteUrl}/agent/${c.agent.slug}`}>Kudos profile</Ext>
            </>
          )}
        </p>
        <p>
          Requested by <strong>{c.email}</strong> <span className="muted small">on {date(c.requested_at)}</span>
        </p>
        <p className={`adm-check ${match ? 'ok' : ''}`}>
          {!domain(site)
            ? "There's no website on file, so the email domain can't be checked."
            : match
              ? `Their email matches the website they gave (${domain(site)}). Check it's a real agency.`
              : `Their email domain (${domain(c.email)}) doesn't match ${domain(site)}. Check they work there before approving.`}
        </p>
        {!c.agent && !done && (
          <>
            <h3>Link to an agent record</h3>
            {create ? (
              <NewAgentFields value={fields} onChange={setFields} />
            ) : (
              <Picker sb={sb} kind="agents" label="Search agents" initial={na?.new_agency} extra={domain(site)} picked={picked} onPick={setPicked} />
            )}
            <button className="acct-link small" onClick={() => setCreate(!create)}>
              {create ? 'Search existing agents instead' : 'Not listed? Create a new agent'}
            </button>
          </>
        )}
      </div>
      <div className="adm-side">
        {done ? (
          <p className={done.status === 'approved' ? 'acct-msg' : 'acct-error'}>
            {done.status === 'approved'
              ? `Approved as ${done.role === 'member' ? 'a team member' : 'owner'}. A welcome email is on its way to ${done.email}.`
              : 'Rejected.'}
          </p>
        ) : (
          <>
            <button className="btn adm-approve btn-lg" disabled={!ready || !!busy} onClick={() => act(true)}>
              {busy === 'approve' ? 'Approving…' : 'Approve claim'}
            </button>
            <button className="btn adm-reject" disabled={!!busy} onClick={() => act(false)}>
              {busy === 'reject' ? 'Rejecting…' : 'Reject'}
            </button>
            {!ready && <p className="small muted">Pick an agent record first.</p>}
            {error && <p className="acct-error">{error}</p>}
          </>
        )}
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------- Awards */

function embedSrc(url) {
  try {
    const h = new URL(url).hostname.replace(/^www\./, '');
    const is = (d) => h === d || h.endsWith(`.${d}`);
    if (is('linkedin.com')) {
      const m = url.match(/(activity|ugcPost|share)[-:](\d{15,})/);
      return m ? `https://www.linkedin.com/embed/feed/update/urn:li:${m[1]}:${m[2]}` : null;
    }
    if (is('instagram.com')) {
      const m = url.match(/instagram\.com\/(p|reel)\/([A-Za-z0-9_-]+)/);
      return m ? `https://www.instagram.com/${m[1]}/${m[2]}/embed/captioned/` : null;
    }
    if (is('facebook.com')) return `https://www.facebook.com/plugins/post.php?href=${encodeURIComponent(url)}&show_text=true&width=500`;
  } catch {}
  return null;
}

// Institutions are emailed by default only for awards from the last 3 months (older ones are back-loaded).
function isRecent(d) {
  if (!d) return true;
  const cutoff = new Date();
  cutoff.setMonth(cutoff.getMonth() - 3);
  return new Date(d) >= cutoff;
}

function AwardCard({ sb, a, post }) {
  const [title, setTitle] = useState(a.award_title || '');
  const [when, setWhen] = useState(a.incident_date || '');
  const [link, setLink] = useState(a.original_source_url || '');
  const [agent, setAgent] = useState(null); // picked at review
  const [showAgent, setShowAgent] = useState(!a.agent);
  const [create, setCreate] = useState(false);
  const [fields, setFields] = useState({ name: a.requested_agent_name || '', country: '', website: a.requested_agent_website || '' });
  const [inst, setInst] = useState(a.institution);
  const [showInst, setShowInst] = useState(!a.institution && !a.aggregator);
  const [notifyAgent, setNotifyAgent] = useState(Boolean(a.notify_agent));
  const [notifyInst, setNotifyInst] = useState(a.notify_institution); // null = use the default
  const [instEmail, setInstEmail] = useState('');
  const [emailMsg, setEmailMsg] = useState('');
  const [reason, setReason] = useState('Duplicate');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [done, setDone] = useState(null);

  const pickedInst = inst && inst.id !== a.institution?.id;
  const issuer = inst ? inst.name : a.aggregator ? `${a.aggregator} (aggregator)` : null;
  const emailInst = notifyInst ?? isRecent(when);
  const others = agent || create ? [] : a.others;
  const duplicates = pickedInst ? others.filter((o) => o.issuer === inst.name) : others.filter((o) => o.same_issuer);
  const hasAgent = create ? fields.name.trim() : agent || a.agent;
  const src = embedSrc(a.original_source_url);
  const upload = /(^|\.)circle\.so$/.test(domain(a.original_source_url));
  const image = a.evidence_image_url || (upload && !/\(uploaded PDF\)/.test(a.description || '') ? a.original_source_url : null);

  const saveEmail = async () => {
    setEmailMsg('Saving…');
    const { error: e } = await post('institution-email', { institution_id: inst.id, email: instEmail.trim() });
    if (e) return setEmailMsg(e);
    setInst({ ...inst, contact_email: instEmail.trim() });
    setEmailMsg('');
  };

  const act = async (action) => {
    if (action === 'reject' && !window.confirm('Reject this award? It will not be published.')) return;
    if (action === 'approve' && link.trim() && !href(link)) return setError('The announcement link must be a web address.');
    setBusy(action);
    setError('');
    const body = { action, incident_id: a.id, reviewer: 'Admin' };
    if (action === 'approve') {
      if (create) body.new_agent = { agency_name: fields.name.trim(), country: fields.country.trim(), website: fields.website.trim() };
      else if (agent) body.agent_id = agent.id;
      body.edits = {
        award_title: title.trim(),
        incident_date: when || null,
        original_source_url: link.trim() || null,
        notify_agent: notifyAgent
      };
      if (pickedInst) body.edits.issuing_institution_id = inst.id;
      if (inst && !inst.is_client) body.edits.notify_institution = emailInst;
    } else body.reason = reason;
    const { data, error: e } = await post('award', body);
    setBusy('');
    if (e) setError(e);
    else setDone(data);
  };

  if (done) {
    return (
      <div className="acct-card adm-done">
        <strong>{title}</strong>{' '}
        {done.status === 'approved' ? <span className="acct-msg">published.</span> : <span className="acct-error">rejected.</span>}{' '}
        {done.kudosUrl && <Ext to={done.kudosUrl}>View on Kudos</Ext>} {done.circleUrl && <Ext to={done.circleUrl}>Circle post</Ext>}
        {done.circleError && <p className="acct-error">Published, but the Circle post wasn't created: {done.circleError}</p>}
      </div>
    );
  }

  return (
    <div className="acct-card adm-card adm-award">
      <div>
        <p className="small muted">
          Submitted by {a.submitted_by || 'unknown'} on {date(a.created_at)}
        </p>
        {a.submitted_by === 'Public Kudos form' && a.description && <p className="adm-said small">{a.description}</p>}

        <h3>Agent</h3>
        {a.agent && !agent && !create ? (
          <p>
            <strong>{a.agent.name}</strong>
            {a.agent.branch && <span className="small muted"> (entered as branch “{a.agent.branch}”, filed under the main brand)</span>}
          </p>
        ) : agent && !create ? (
          <p>
            <strong>{agent.name}</strong> <span className="small acct-msg">will be saved</span>
          </p>
        ) : (
          !create && (
            <p className="adm-check">
              Not matched yet. They entered: <strong>{a.requested_agent_name || 'nothing'}</strong>
            </p>
          )
        )}
        {showAgent ? (
          <>
            {create ? (
              <NewAgentFields value={fields} onChange={setFields} />
            ) : (
              <Picker sb={sb} kind="agents" label="Search agents" initial={a.requested_agent_name || ''} extra={domain(a.requested_agent_website)} picked={agent} onPick={setAgent} />
            )}
            <button className="acct-link small" onClick={() => setCreate(!create)}>
              {create ? 'Search existing agents instead' : 'Not listed? Create a new agent'}
            </button>
          </>
        ) : (
          <button className="acct-link small" onClick={() => setShowAgent(true)}>
            Change agent
          </button>
        )}

        <h3>Issued by</h3>
        {issuer ? <p><strong>{issuer}</strong></p> : <p className="adm-check">No issuer matched yet.</p>}
        {showInst ? (
          <Picker
            sb={sb}
            kind="institutions"
            label="Search institutions"
            picked={inst}
            onPick={(r) => {
              setInst(r);
              setNotifyInst(null);
              setShowInst(false);
            }}
          />
        ) : (
          <button className="acct-link small" onClick={() => setShowInst(true)}>
            Change issuer
          </button>
        )}
        {inst &&
          (inst.is_client ? (
            <p className="small muted">Client institution: told through their ticker and weekly digest.</p>
          ) : inst.contact_email ? (
            <p className="small muted">Contact: {inst.contact_email}</p>
          ) : (
            <div className="adm-inline">
              <input type="email" value={instEmail} onChange={(e) => setInstEmail(e.target.value)} placeholder="No contact email. Add one (optional)" aria-label="Institution contact email" />
              <button className="btn btn-ghost" disabled={!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(instEmail.trim())} onClick={saveEmail}>
                Save email
              </button>
              {emailMsg && <span className="small">{emailMsg}</span>}
            </div>
          ))}

        <div className="acct-form">
          <label>
            Award title
            <input value={title} onChange={(e) => setTitle(e.target.value)} />
          </label>
          <label>
            Date
            <input type="date" value={when} onChange={(e) => setWhen(e.target.value)} />
          </label>
          <label>
            Announcement link
            <input type="url" value={link} onChange={(e) => setLink(e.target.value)} />
          </label>
        </div>
        <label className="adm-tick">
          <input type="checkbox" checked={notifyAgent} onChange={(e) => setNotifyAgent(e.target.checked)} />
          Email the agent when approved
          {!agent && !create && a.agent && <span className="muted small">{a.agent.email ? `(${a.agent.email})` : '(no email on file, so nothing is sent)'}</span>}
        </label>
        {inst && !inst.is_client && (
          <label className="adm-tick">
            <input type="checkbox" checked={emailInst} onChange={(e) => setNotifyInst(e.target.checked)} />
            Email {inst.name} (daily Kudos email)
          </label>
        )}

        {duplicates.length > 0 && (
          <p className="adm-check">
            Possible duplicate. Same agent and issuer: {duplicates.map((o) => `“${o.title}” (${date(o.date)}, ${o.status === 'approved' ? 'live' : o.status})`).join(', ')}
          </p>
        )}
        {others.length > 0 && (
          <details className="small">
            <summary>Other awards for this agent ({others.length})</summary>
            <ul>
              {others.map((o, i) => (
                <li key={i}>
                  {o.title} · {o.issuer || 'unknown issuer'} · {date(o.date)} · {o.status === 'approved' ? 'live' : o.status}
                </li>
              ))}
            </ul>
          </details>
        )}

        <div className="adm-actions">
          <button className="btn adm-approve btn-lg" disabled={!!busy || !hasAgent || !title.trim()} onClick={() => act('approve')}>
            {busy === 'approve' ? 'Publishing…' : 'Approve and publish'}
          </button>
          <select value={reason} onChange={(e) => setReason(e.target.value)} aria-label="Reason for rejecting">
            {['Duplicate', 'Wrong agent', 'Not an award', "Can't verify the source", 'Other'].map((r) => (
              <option key={r}>{r}</option>
            ))}
          </select>
          <button className="btn adm-reject" disabled={!!busy} onClick={() => act('reject')}>
            {busy === 'reject' ? 'Rejecting…' : 'Reject'}
          </button>
        </div>
        {error && <p className="acct-error">{error}</p>}
      </div>
      <div className="adm-source">
        <h3>Source</h3>
        {href(image) && <img src={href(image)} alt="Uploaded award evidence" />}
        {src && <iframe src={src} title="Original announcement" height="560" loading="lazy" />}
        <p className="small">
          {href(a.original_source_url) ? (
            <Ext to={a.original_source_url}>{upload ? 'Open the uploaded file' : 'Open the original post'}</Ext>
          ) : !image ? (
            'No source link or image was provided.'
          ) : null}
        </p>
      </div>
    </div>
  );
}
