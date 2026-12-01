'use client';

import { useEffect, useRef, type ReactNode } from 'react';
import type { ConnectPlateLinkType } from '@/lib/connect-plate';

function recordEvent(slug: string, eventType: ConnectPlateLinkType | 'page_view') {
  void fetch('/api/connect-plate/track', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ slug, eventType }),
    keepalive: true,
  }).catch(() => undefined);
}

export function PageViewTracker({ slug }: { slug: string }) {
  const recorded = useRef<string | null>(null);

  useEffect(() => {
    function recordVisiblePage() {
      if (recorded.current === slug || document.visibilityState !== 'visible') return;
      recorded.current = slug;
      recordEvent(slug, 'page_view');
    }
    function onPageShow(event: PageTransitionEvent) {
      if (!event.persisted) return;
      recorded.current = null;
      recordVisiblePage();
    }
    recordVisiblePage();
    document.addEventListener('visibilitychange', recordVisiblePage);
    window.addEventListener('pageshow', onPageShow);
    return () => {
      document.removeEventListener('visibilitychange', recordVisiblePage);
      window.removeEventListener('pageshow', onPageShow);
    };
  }, [slug]);

  return null;
}

export default function LinkTracker({ href, linkType, slug, children }: {
  href: string;
  linkType: ConnectPlateLinkType;
  slug: string;
  children: ReactNode;
}) {
  return (
    <a
      href={href}
      onClick={() => recordEvent(slug, linkType)}
      onAuxClick={event => { if (event.button === 1) recordEvent(slug, linkType); }}
      target={linkType === 'phone' ? undefined : '_blank'}
      rel={linkType === 'phone' ? undefined : 'noopener noreferrer'}
      className="flex min-h-12 items-center justify-between gap-4 rounded-xl border border-blue-300/20 bg-blue-950/70 px-5 py-3.5 text-left font-semibold text-white transition hover:border-blue-300/60 hover:bg-blue-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-300"
    >
      {children}
      <span aria-hidden="true" className="text-blue-300">↗</span>
    </a>
  );
}
