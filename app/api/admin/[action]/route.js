// Admin actions that need a server (everything else is a kudos_admin_* database function).
//
//   POST /api/admin/award              approve / reject an award   → review tool /api/review
//   POST /api/admin/institution-email  save an institution's email → review tool /api/set-institution-email
//   POST /api/admin/refresh            show a plan change on the public site straight away
//
// Awards are published by the existing review tool (Circle post, client tickers, emails), so there
// is only one copy of that logic. The admin's own sign-in is passed along and checked again there.
import { revalidateTag } from 'next/cache';

export const dynamic = 'force-dynamic';

const SUPABASE_URL = (process.env.SUPABASE_URL || '').replace(/\/+$/, '');
const ANON = process.env.SUPABASE_ANON_KEY;
const REVIEW_TOOL = (process.env.KUDOS_REVIEW_TOOL_URL || 'https://incident-report-widget.vercel.app').replace(/\/+$/, '');
const FORWARD = { award: '/api/review', 'institution-email': '/api/set-institution-email' };

async function isAdmin(token) {
  if (!token) return false;
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/kudos_is_admin`, {
    method: 'POST',
    headers: { apikey: ANON, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: '{}',
    cache: 'no-store'
  });
  return res.ok && (await res.json()) === true;
}

export async function POST(req, { params }) {
  try {
    const { action } = await params;
    const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
    if (!(await isAdmin(token))) return Response.json({ error: 'Please sign in as admin again.' }, { status: 401 });

    if (action === 'refresh') {
      revalidateTag('kudos');
      return Response.json({ ok: true });
    }
    if (!Object.hasOwn(FORWARD, action)) return Response.json({ error: 'Unknown action.' }, { status: 404 });

    const res = await fetch(`${REVIEW_TOOL}${FORWARD[action]}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-kudos-admin': token },
      body: await req.text(),
      cache: 'no-store'
    });
    const out = await res.json().catch(() => ({}));
    if (res.status === 401) {
      return Response.json(
        { error: 'The review tool did not accept this sign-in. Use the old review page for this award.' },
        { status: 502 }
      );
    }
    return Response.json(res.ok ? out : { error: out.error || out.message || `Review tool error (${res.status})` }, {
      status: res.status
    });
  } catch (e) {
    console.error('admin', e);
    return Response.json({ error: 'Something went wrong. Please try again.' }, { status: 500 });
  }
}
