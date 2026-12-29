// Records a visit to a profile or award page (sent by app/visit.js).
//   POST {agent_id, award_id?, ref?}
// Only the page and the referring site's hostname are kept, nothing about the visitor.

export const dynamic = 'force-dynamic';

const SUPABASE_URL = (process.env.SUPABASE_URL || '').replace(/\/+$/, '');
const KEY = process.env.SUPABASE_ANON_KEY;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const BOT = /bot|crawl|spider|slurp|preview|headless|lighthouse|facebookexternalhit/i;

const done = () => new Response(null, { status: 204 });

export async function POST(req) {
  if (BOT.test(req.headers.get('user-agent') || 'bot')) return done();
  const site = req.headers.get('sec-fetch-site');
  if (site && site !== 'same-origin') return done();

  let body = {};
  try {
    body = JSON.parse(await req.text()) || {};
  } catch {}
  if (!UUID.test(body.agent_id || '')) return done();

  let source = null;
  try {
    source = new URL(body.ref).hostname.toLowerCase().replace(/^www\./, '');
  } catch {}

  await fetch(`${SUPABASE_URL}/rest/v1/rpc/kudos_page_visit_log`, {
    method: 'POST',
    headers: { apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      p_agent: body.agent_id,
      p_award: UUID.test(body.award_id || '') ? body.award_id : null,
      p_source: source
    }),
    cache: 'no-store'
  }).catch((e) => console.error('visit log failed', e));
  return done();
}
