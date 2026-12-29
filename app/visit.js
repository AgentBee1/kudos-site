'use client';

import { useEffect } from 'react';

// Counts a visit to an agent's profile or award page, for their monthly summary.
// Once per page per browser tab. Skips anyone signed in to a Kudos account (agents checking
// their own page, and AgentBee admins). Nothing about the visitor is stored.
export default function Visit({ agentId, awardId = null }) {
  useEffect(() => {
    try {
      if (navigator.webdriver) return;
      if (Object.keys(localStorage).some((k) => /^sb-.*-auth-token/.test(k))) return;
      const seen = `kudos-visit-${awardId || agentId}`;
      if (sessionStorage.getItem(seen)) return;
      sessionStorage.setItem(seen, '1');
      navigator.sendBeacon('/api/visit', JSON.stringify({ agent_id: agentId, award_id: awardId, ref: document.referrer }));
    } catch {}
  }, [agentId, awardId]);
  return null;
}
