// The Kudos engagement emails. Copy lives here; who gets what is decided in the database
// (public.kudos_engagement_due).

const SITE = 'https://kudos.agentbee.net';
const ACCOUNT = `${SITE}/account`;

export type Due = {
  account_id: string; kind: string; period: string; email: string; agency: string | null; embed_key: string | null;
  is_pro: boolean; awards: number; views: number; clicks: number; new_awards: number; month_label: string; blocked_domain: string | null;
  profile_visits: number; award_visits: number;
  recent?: Award[]; // the agency's latest awards, for share_awards
};
export type Award = { award_title: string; award_slug: string; issuer_name: string | null; agent_slug: string };
export type Email = { subject: string; html: string; text: string };

const esc = (t: unknown) =>
  String(t ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
const num = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-AU')} ${n === 1 ? one : many}`;

const button = (href: string, label: string) =>
  `<p style="margin:24px 0;"><a href="${href}" style="background:#e0a83a;color:#fff;padding:12px 22px;text-decoration:none;border-radius:8px;font-weight:bold;display:inline-block;">${esc(label)}</a></p>`;
const code = (s: string) =>
  `<pre style="background:#0f172a;color:#e2e8f0;padding:12px 14px;border-radius:8px;font-size:12px;white-space:pre-wrap;word-break:break-all;">${esc(s)}</pre>`;

// Links that open LinkedIn, Facebook or WhatsApp ready to post.
const shareLinks = (url: string, message: string): [string, string][] => [
  ['LinkedIn', `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(url)}`],
  ['Facebook', `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}`],
  ['WhatsApp', `https://wa.me/?text=${encodeURIComponent(`${message}: ${url}`)}`],
];
const shareRow = (url: string, message: string) =>
  `<p style="margin:8px 0 0;">${shareLinks(url, message)
    .map(([l, h]) => `<a href="${esc(h)}" style="border:1px solid #cfd8e6;color:#1f2430;padding:7px 13px;margin:0 6px 6px 0;text-decoration:none;border-radius:8px;font-size:13px;font-weight:bold;display:inline-block;">${l}</a>`)
    .join('')}</p>`;

function build(subject: string, why: string, body: string, text: string): Email {
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.55;color:#1f2430;max-width:560px;">
<p>Hi,</p>
${body}
<p style="color:#6b7280;font-size:12px;margin-top:32px;border-top:1px solid #eee;padding-top:12px;">${esc(why)}<br>Kudos by AgentBee, GEGM Enterprises Pty Ltd (ACN 102 353 275), Australia · <a href="${SITE}" style="color:#6b7280;">kudos.agentbee.net</a> · <a href="{{{ pm:unsubscribe_url }}}" style="color:#6b7280;">Unsubscribe</a></p>
</div>`;
  return {
    subject,
    html,
    text: `Hi,\n\n${text}\n\n--\n${why}\nKudos by AgentBee, GEGM Enterprises Pty Ltd (ACN 102 353 275), Australia\nUnsubscribe: {{{ pm:unsubscribe_url }}}`,
  };
}

export function render(d: Due): Email {
  const agency = d.agency || 'your agency';
  const b = `<strong>${esc(agency)}</strong>`;
  const manage = `You're receiving this because you manage ${agency} on Kudos.`;
  const awardsUrl = `${ACCOUNT}?tab=awards`;

  switch (d.kind) {
    case 'no_agency':
      return build(
        'Finish setting up your Kudos account',
        "You're receiving this because you signed in to Kudos.",
        `<p>You've signed in to Kudos, AgentBee's directory of agent awards, but your account isn't linked to an agency yet.</p>
<p>Search for your agency and select it. If it isn't listed, you can ask us to add it.</p>
${button(ACCOUNT, 'Find your agency')}
<p>Once you're linked, you can add your awards and show them on your own website. It's free to start.</p>
<p>Stuck? Reply to this email and we'll help.</p>`,
        `You've signed in to Kudos, AgentBee's directory of agent awards, but your account isn't linked to an agency yet.\n\nSearch for your agency and select it. If it isn't listed, you can ask us to add it.\n\nFind your agency: ${ACCOUNT}\n\nOnce you're linked, you can add your awards and show them on your own website. It's free to start.\n\nStuck? Reply to this email and we'll help.`,
      );

    case 'no_awards_1':
      return build(
        `Add your first award for ${agency}`,
        manage,
        `<p>${b} is set up on Kudos, but no awards are listed yet.</p>
<p>Any award or recognition from a university, college or agent aggregator counts. You'll need:</p>
<ul><li>the name of the award</li><li>who gave it to you</li><li>a link to a post about it, or a photo of the certificate</li></ul>
${button(awardsUrl, 'Add an award')}
<p>We check each award before it appears, usually within a day.</p>`,
        `${agency} is set up on Kudos, but no awards are listed yet.\n\nAny award or recognition from a university, college or agent aggregator counts. You'll need:\n- the name of the award\n- who gave it to you\n- a link to a post about it, or a photo of the certificate\n\nAdd an award: ${awardsUrl}\n\nWe check each award before it appears, usually within a day.`,
      );

    case 'no_awards_2':
      return build(
        `${agency} has no awards on Kudos yet`,
        manage,
        `<p>${b} still has no awards on Kudos, so there's nothing to show on your profile or website yet.</p>
<p>Adding one is a short form: the award's name, who gave it to you, and a link or photo. Awards from previous years count too.</p>
${button(awardsUrl, 'Add an award')}
<p>This is our last reminder about adding a first award.</p>`,
        `${agency} still has no awards on Kudos, so there's nothing to show on your profile or website yet.\n\nAdding one is a short form: the award's name, who gave it to you, and a link or photo. Awards from previous years count too.\n\nAdd an award: ${awardsUrl}\n\nThis is our last reminder about adding a first award.`,
      );

    case 'widget_blocked': {
      const site = d.blocked_domain ?? 'your website';
      return build(
        "Your awards widget isn't showing on your website",
        manage,
        `<p>The awards widget for ${b} has been added to <strong>${esc(site)}</strong>, but it isn't showing there because that website isn't on your allowed list.</p>
<p>To fix it, open your Kudos account, add the website under "Your website" on the Widget tab, and save. You don't need to change the code on your site.</p>
${button(ACCOUNT, 'Update allowed websites')}
<p>Not your website? You can ignore this email, and the widget will stay blocked there.</p>`,
        `The awards widget for ${agency} has been added to ${site}, but it isn't showing there because that website isn't on your allowed list.\n\nTo fix it, open your Kudos account, add the website under "Your website" on the Widget tab, and save. You don't need to change the code on your site.\n\nUpdate allowed websites: ${ACCOUNT}\n\nNot your website? You can ignore this email, and the widget will stay blocked there.`,
      );
    }

    case 'no_widget': {
      const snippet = `<script src="${SITE}/embed.js" data-key="${d.embed_key}" async></script>`;
      return build(
        `Show ${agency}'s awards on your website`,
        manage,
        `<p>${b} has ${num(d.awards, 'award')} on Kudos, but we haven't seen your awards widget on your website yet.</p>
<p>To add it, paste this code where you'd like your awards to appear:</p>
${code(snippet)}
<p>Someone else looks after your website? Forward them this email. You can change the layout and colours first if you like.</p>
${button(ACCOUNT, 'Preview your widget')}
<p>If you need a hand installing it, reply and tell us what your website is built with.</p>`,
        `${agency} has ${num(d.awards, 'award')} on Kudos, but we haven't seen your awards widget on your website yet.\n\nTo add it, paste this code where you'd like your awards to appear:\n\n${snippet}\n\nSomeone else looks after your website? Forward them this email. You can change the layout and colours first if you like.\n\nPreview your widget: ${ACCOUNT}\n\nIf you need a hand installing it, reply and tell us what your website is built with.`,
      );
    }

    case 'share_awards': {
      const recent = d.recent ?? [];
      const profile = `${SITE}/agent/${recent[0]?.agent_slug ?? ''}`;
      const profileMsg = `See ${agency}'s awards and recognition on Kudos by AgentBee`;
      const items = recent.map((a) => ({
        title: a.award_title,
        issuer: a.issuer_name ?? '',
        url: `${SITE}/award/${a.award_slug}`,
        msg: `${agency} received ${a.award_title}${a.issuer_name ? ` from ${a.issuer_name}` : ''}`,
      }));
      return build(
        `Share ${agency}'s awards`,
        manage,
        `<p>Every award you add to Kudos gets its own page, and ${b} has a profile that brings them together. Both are ready to share with students and partners.</p>
<div style="background:#f7f8fb;border-radius:10px;padding:14px 16px;margin:18px 0;">
<strong>Your profile</strong><br><a href="${profile}" style="color:#b45309;">${profile.replace('https://', '')}</a>
${shareRow(profile, profileMsg)}
<p style="margin:6px 0 0;color:#6b7280;font-size:13px;">Copy the link into your Instagram bio or email signature too.</p>
</div>
<p style="margin-bottom:0;"><strong>${items.length > 1 ? 'Or share one award' : 'Or share your award'}</strong></p>
${items.map((i) => `<div style="border-bottom:1px solid #eee;padding:12px 0;"><a href="${i.url}" style="color:#1f2430;font-weight:bold;">${esc(i.title)}</a><br><span style="color:#6b7280;font-size:13px;">${esc(i.issuer)}</span>${shareRow(i.url, i.msg)}</div>`).join('\n')}
${button(`${ACCOUNT}?tab=share`, d.awards > items.length ? `Share any of your ${d.awards} awards` : 'Open your Share page')}`,
        `Every award you add to Kudos gets its own page, and ${agency} has a profile that brings them together. Both are ready to share with students and partners.\n\nYour profile: ${profile}\n\n${items.map((i) => `${i.title}${i.issuer ? ` (${i.issuer})` : ''}: ${i.url}`).join('\n')}\n\nShare buttons for LinkedIn, Facebook and WhatsApp: ${ACCOUNT}?tab=share`,
      );
    }

    case 'monthly': {
      const rows: [string, number][] = [];
      if (d.views > 0) rows.push(['Widget views', d.views], ['Clicks on your awards', d.clicks]);
      if (d.profile_visits > 0) rows.push(['Visits to your Kudos profile', d.profile_visits]);
      if (d.award_visits > 0) rows.push(['Visits to your award pages', d.award_visits]);
      if (d.new_awards > 0) rows.push(['New awards on Kudos', d.new_awards]);
      const more = !d.is_pro && d.awards > 3;
      const proUrl = `${ACCOUNT}?tab=plan`;
      return build(
        `${agency} on Kudos in ${d.month_label}`,
        manage,
        `<p>Here's how ${b} did on Kudos in ${esc(d.month_label)}:</p>
<table cellpadding="8" style="border-collapse:collapse;font-size:15px;">${rows
          .map(([l, n]) => `<tr><td style="border-bottom:1px solid #eee;color:#6b7280;">${l}</td><td style="border-bottom:1px solid #eee;font-weight:bold;text-align:right;">${n.toLocaleString('en-AU')}</td></tr>`)
          .join('')}</table>
${more ? `<p>Your widget shows 3 of your ${d.awards} awards. <a href="${proUrl}" style="color:#b45309;">Kudos Pro</a> shows all of them.</p>` : ''}
${button(`${ACCOUNT}?tab=share`, 'Share your awards')}
<p>Won something recently? <a href="${awardsUrl}" style="color:#b45309;">Add it to your profile</a>.</p>`,
        `Here's how ${agency} did on Kudos in ${d.month_label}:\n\n${rows.map(([l, n]) => `${l}: ${n.toLocaleString('en-AU')}`).join('\n')}\n${more ? `\nYour widget shows 3 of your ${d.awards} awards. Kudos Pro shows all of them: ${proUrl}\n` : ''}\nShare your awards: ${ACCOUNT}?tab=share\nWon something recently? Add it: ${awardsUrl}`,
      );
    }

    case 'yearly':
      return build(
        `Any new awards for ${agency} this year?`,
        manage,
        `<p>It's been a year since ${b}'s Kudos profile was last added to.</p>
<p>If you've received an award or recognition since then, add it now so your profile and website stay current.</p>
${button(awardsUrl, 'Add an award')}`,
        `It's been a year since ${agency}'s Kudos profile was last added to.\n\nIf you've received an award or recognition since then, add it now so your profile and website stay current.\n\nAdd an award: ${awardsUrl}`,
      );
  }
  throw new Error(`Unknown email kind: ${d.kind}`);
}

// One made-up example of each, for test sends and previews.
const base = {
  account_id: '', period: '', email: '', agency: 'Example Education', embed_key: 'kd_example12345',
  is_pro: false, awards: 0, views: 0, clicks: 0, new_awards: 0, month_label: 'December 2026', blocked_domain: null,
  profile_visits: 0, award_visits: 0,
};
export const SAMPLES: Due[] = [
  { ...base, kind: 'no_agency', agency: null },
  { ...base, kind: 'no_awards_1' },
  { ...base, kind: 'no_awards_2' },
  { ...base, kind: 'no_widget', awards: 4 },
  { ...base, kind: 'widget_blocked', awards: 4, blocked_domain: 'example.com' },
  { ...base, kind: 'share_awards', awards: 5, recent: [
    { award_title: 'Partner of the Year 2026', award_slug: 'example-education-partner-of-the-year-2026-000000', issuer_name: 'Example University', agent_slug: 'example-education' },
    { award_title: 'Top Recruitment Partner', award_slug: 'example-education-top-recruitment-partner-000000', issuer_name: 'Sample College', agent_slug: 'example-education' },
    { award_title: 'Rising Star', award_slug: 'example-education-rising-star-000000', issuer_name: 'Example Institute', agent_slug: 'example-education' },
  ] },
  { ...base, kind: 'monthly', awards: 7, views: 1240, clicks: 38, new_awards: 1, profile_visits: 86, award_visits: 41 },
  { ...base, kind: 'yearly', awards: 4 },
];
