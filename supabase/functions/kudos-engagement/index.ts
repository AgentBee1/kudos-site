// kudos-engagement: sends the Kudos engagement emails that are due today.
// Called by the 'kudos-engagement-daily' pg_cron job with {"live": true}.
//
// Body options (without live: true, no agent is ever emailed):
//   {}                                 -> dry run: lists who is due what, sends nothing
//   { "as_of": "2027-01-05T05:00Z" }   -> dry run as if it were that date
//   { "test_to": "you@agentbee.net" }  -> sends one made-up example of each email there
//   { "live": true }                   -> sends what's due and records it
//
// Unsubscribes and bounces are handled by the Postmark broadcast stream (error 406).

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { type Due, type Email, render, SAMPLES } from './emails.ts';

const POSTMARK_TOKEN = Deno.env.get('POSTMARK_API_TOKEN')!;
const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const STREAM = 'kudos-agent-engagement';
const NOTIFY = 'notifications@agentbee.net';

async function postmark(path: string, body?: unknown) {
  const res = await fetch(`https://api.postmarkapp.com${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'X-Postmark-Server-Token': POSTMARK_TOKEN },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const out = await res.json().catch(() => ({}));
  return { ok: res.ok && !out.ErrorCode, status: res.status, out };
}

// The stream is created the first time it's needed.
async function ensureStream() {
  const found = await postmark(`/message-streams/${STREAM}`);
  if (found.ok) return;
  if (found.status !== 404 && found.status !== 422) throw new Error(`Postmark stream check: ${found.out.Message ?? found.status}`);
  const made = await postmark('/message-streams', {
    ID: STREAM,
    Name: 'Kudos agent engagement',
    Description: 'Reminders and monthly summaries for Kudos agent accounts',
    MessageStreamType: 'Broadcasts',
  });
  if (!made.ok) throw new Error(`Postmark stream create: ${made.out.Message ?? made.status}`);
}

const send = (to: string, e: Email, kind: string, bcc: boolean) =>
  postmark('/email', {
    From: `Kudos by AgentBee <${NOTIFY}>`,
    To: to,
    ReplyTo: NOTIFY,
    ...(bcc ? { Bcc: NOTIFY } : {}),
    Subject: e.subject,
    HtmlBody: e.html,
    TextBody: e.text,
    MessageStream: STREAM,
    Tag: `kudos-engage-${kind}`,
  });

Deno.serve(async (req) => {
  const sb = createClient(SUPABASE_URL, SERVICE_KEY);
  const auth = await sb.rpc('edge_auth_check', { p_secret: req.headers.get('x-cron-secret') ?? '' });
  if (auth.error || auth.data !== true) return new Response('Unauthorised', { status: 401 });

  try {
    const body = await req.json().catch(() => ({}));

    if (body?.test_to) {
      const to = String(body.test_to).trim();
      if (!/^[^@\s,;]+@agentbee\.net$/i.test(to)) return new Response('test_to must be an @agentbee.net address', { status: 400 });
      await ensureStream();
      const results = [];
      for (const s of SAMPLES) {
        const e = render(s);
        const r = await send(to, { ...e, subject: `[TEST] ${e.subject}` }, s.kind, false);
        results.push({ kind: s.kind, sent: r.ok, id: r.out.MessageID, error: r.ok ? undefined : r.out.Message });
      }
      return Response.json({ mode: 'test', to, results });
    }

    const live = body?.live === true;
    const asOf = !live && body?.as_of ? { p_now: new Date(body.as_of).toISOString() } : {};
    const { data, error } = await sb.rpc('kudos_engagement_due', asOf);
    if (error) throw error;
    const due = (data ?? []) as Due[];

    // Sharing email: add the agency's latest three awards.
    for (const d of due.filter((x) => x.kind === 'share_awards')) {
      const { data: acc } = await sb.from('kudos_accounts').select('agent_id').eq('id', d.account_id).single();
      const { data: recent, error: awardsError } = await sb.from('kudos_awards_public')
        .select('award_title, award_slug, issuer_name, agent_slug')
        .eq('agent_id', acc?.agent_id).order('award_date', { ascending: false }).limit(3);
      if (awardsError) throw awardsError;
      d.recent = recent ?? [];
    }

    if (!live) {
      return Response.json({ mode: 'dry_run', due: due.map((d) => ({ to: d.email, agency: d.agency, kind: d.kind, subject: render(d).subject })) });
    }
    if (!due.length) return Response.json({ mode: 'live', due: 0 });

    await ensureStream();
    const results = [];
    for (const d of due) {
      const { data: id, error: claimError } = await sb.rpc('kudos_engagement_claim', {
        p_account: d.account_id, p_kind: d.kind, p_period: d.period, p_email: d.email,
      });
      if (claimError) console.error('claim failed:', claimError.message);
      if (claimError || !id) continue;

      let patch: Record<string, unknown>;
      try {
        const r = await send(d.email, render(d), d.kind, true);
        patch = r.ok
          ? { status: 'sent', sent_at: new Date().toISOString(), postmark_message_id: r.out.MessageID ?? null }
          : { status: r.out.ErrorCode === 406 ? 'unsubscribed' : 'failed', error: String(r.out.Message ?? r.status).slice(0, 500) };
      } catch (e) {
        // No reply from Postmark: it may have gone, so leave it as 'sending' rather than risk a duplicate.
        patch = { error: `No response: ${String(e).slice(0, 400)}` };
      }
      const { error: saveError } = await sb.from('kudos_engagement_emails').update(patch).eq('id', id);
      if (saveError) console.error('log update failed:', saveError.message);
      results.push({ kind: d.kind, status: patch.status ?? 'unknown' });
    }
    return Response.json({ mode: 'live', due: due.length, results });
  } catch (err) {
    console.error('kudos-engagement:', err);
    return Response.json({ error: String((err as Error)?.message ?? err) }, { status: 500 });
  }
});
