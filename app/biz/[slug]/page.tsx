import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import { database } from '@/lib/billing/server';
import {
  businessLogoBucket,
  connectPlateHref,
  connectPlateLinkTypes,
  isConnectPlateSlug,
  storedPublicLogoUrl,
} from '@/lib/connect-plate';
import LinkTracker, { PageViewTracker } from './LinkTracker';

const linkLabels = {
  website: 'Visit website',
  facebook: 'Facebook',
  instagram: 'Instagram',
  google_review: 'Leave a review',
  phone: 'Call business',
};

const linkIcons = { website: "🌐", facebook: "f", instagram: "◎", google_review: "★", phone: "☎" };

type Props = { params: Promise<{ slug: string }> };

const getBusiness = cache(async (slug: string) => {
  if (!isConnectPlateSlug(slug)) return null;
  const db = database();
  const { data, error } = await db.from('connect_plate_setups')
    .select('slug,business_display_name,website,facebook,instagram,google_review_link,phone,featured_message,logo_url')
    .eq('slug', slug).maybeSingle();
  if (error) throw error;
  if (!data) return null;
  return {
    ...data,
    logo_url: storedPublicLogoUrl(data.logo_url, path => db.storage.from(businessLogoBucket).getPublicUrl(path).data.publicUrl),
  };
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const business = await getBusiness(slug);
  return {
    title: business?.business_display_name || 'Connect Plate',
    description: business?.featured_message?.trim().slice(0, 160) || 'Find this business on Hometown Perks.',
  };
}

export default async function BusinessPage({ params }: Props) {
  const { slug } = await params;
  const business = await getBusiness(slug);
  if (!business) notFound();
  const links = connectPlateLinkTypes.flatMap(type => {
    const href = connectPlateHref(business, type);
    return href ? [{ href, type }] : [];
  });

  return (
    <main className="min-h-dvh bg-slate-950 px-4 py-8 text-white sm:px-8 sm:py-16">
      <PageViewTracker slug={business.slug} />
      <article className="mx-auto max-w-lg overflow-hidden rounded-3xl border border-slate-800 bg-slate-900 shadow-xl shadow-black/20">
        <header className="border-b border-blue-300/15 bg-linear-to-b from-blue-950 to-slate-900 px-6 py-8 text-center sm:px-10 sm:py-10">
          {business.logo_url && (
            // Published logos can be stored on Supabase or a legacy image host.
            // eslint-disable-next-line @next/next/no-img-element
            <img src={business.logo_url} alt="" width={96} height={96} referrerPolicy="no-referrer"
              className="mx-auto mb-5 size-24 rounded-2xl bg-white object-contain p-2" />
          )}
          <h1 className="text-3xl font-semibold tracking-tight break-words sm:text-4xl">{business.business_display_name}</h1>
          {business.featured_message && <p className="mt-4 whitespace-pre-line break-words text-slate-300">{business.featured_message}</p>}
        </header>
        {links.length > 0 && (
          <nav aria-label="Business links" className="grid gap-3 px-6 py-6 sm:px-10">
            {links.map(({ href, type }) => (
              <LinkTracker key={type} href={href} linkType={type} slug={business.slug}><span className="inline-flex items-center gap-3"><span aria-hidden="true" className="grid size-7 place-items-center rounded bg-blue-900/70">{linkIcons[type]}</span>{linkLabels[type]}</span></LinkTracker>
            ))}
          </nav>
        )}
        <footer className="px-6 pb-6 pt-2 text-center text-sm text-slate-400">Powered by Hometown Perks</footer>
      </article>
    </main>
  );
}
