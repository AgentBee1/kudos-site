import AdminApp from './admin-app';
import { SITE_URL } from '../../../lib/data';

export const dynamic = 'force-dynamic';

export const metadata = { title: 'Kudos admin', robots: { index: false, follow: false } };

export default function AdminPage() {
  // Nothing private is sent here: all data comes from database functions that check the admin sign-in.
  return (
    <AdminApp
      supabaseUrl={process.env.SUPABASE_URL}
      supabaseKey={process.env.SUPABASE_ANON_KEY}
      siteUrl={SITE_URL}
      reviewToolUrl={process.env.KUDOS_REVIEW_TOOL_URL || 'https://incident-report-widget.vercel.app'}
      awardFormUrl={process.env.KUDOS_AWARD_FORM_URL || 'https://incident-report-widget.vercel.app/submit-award.html'}
      billing
    />
  );
}
