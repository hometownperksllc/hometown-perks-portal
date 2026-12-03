'use client';

import Link from 'next/link';
import PlateCustomization from './PlateCustomization';
import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import QRCodeBlock from '@/app/dashboard/QRCodeBlock';
import { isDevelopmentPortal } from '@/lib/portal-environment';
import {
  businessLogoBucket,
  connectPlateInputs,
  connectPlateLinkMaxLength,
  connectPlateName,
  connectPlateWebFields,
  parseConnectPlateFields,
  storedPublicLogoUrl,
  validatedLogoExtension,
  type ConnectPlateFields,
} from '@/lib/connect-plate';
import { getSupabase } from '@/lib/supabase';

type Form = ConnectPlateFields & { business_display_name: string };
type Plate = { id: string; slug: string; logo_url: string | null } & { [K in keyof Form]: Form[K] | null };
type LogoSelection = { status: 'checking' | 'invalid' } | { status: 'ready'; file: File; extension: string; previewUrl: string };
const emptyForm: Form = {
  business_display_name: '', website: '', facebook: '', instagram: '', google_review_link: '', phone: '', featured_message: '',
};

function formFromPlate(plate: Plate | null): Form {
  return {
    business_display_name: plate?.business_display_name ?? '',
    website: plate?.website ?? '',
    facebook: plate?.facebook ?? '',
    instagram: plate?.instagram ?? '',
    google_review_link: plate?.google_review_link ?? '',
    phone: plate?.phone ?? '',
    featured_message: plate?.featured_message ?? '',
  };
}

export default function ConnectPlateEditor({ editing = false }: { editing?: boolean }) {
  const [form, setForm] = useState<Form>(emptyForm);
  const [plate, setPlate] = useState<Plate | null>(null);
  const [removeLogo, setRemoveLogo] = useState(false);
  const [origin, setOrigin] = useState('');
  const [loadState, setLoadState] = useState<'loading' | 'sign-in' | 'setup-required' | 'error' | 'ready'>('loading');
  const [attempt, setAttempt] = useState(0);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ text: string; error?: boolean } | null>(null);
  const [copyStatus, setCopyStatus] = useState('');
  const [logoSelection, setLogoSelection] = useState<LogoSelection | null>(null);
  const logoInput = useRef<HTMLInputElement>(null);
  const publicAddress = useRef<HTMLInputElement>(null);
  const uploadedLogo = useRef<{ file: File; path: string } | null>(null);
  const busy = useRef(false);
  const previewUrl = logoSelection?.status === 'ready' ? logoSelection.previewUrl : null;

  useEffect(() => {
    return () => { if (previewUrl) URL.revokeObjectURL(previewUrl); };
  }, [previewUrl]);

  useEffect(() => {
    let active = true;
    const abort = new AbortController();
    async function load() {
      try {
        const { data: { session } } = await getSupabase().auth.getSession();
        if (!active) return;
        if (!session) { setLoadState('sign-in'); return; }
        const response = await fetch('/api/update-connect-plate', {
          headers: { Authorization: `Bearer ${session.access_token}` },
          cache: 'no-store',
          signal: abort.signal,
        });
        if (!active) return;
        if (response.status === 401) { setLoadState('sign-in'); return; }
        if (!response.ok) throw new Error('Unable to load the Connect Plate.');
        const result: { plate: Plate | null; canPublish: boolean } = await response.json();
        if (!active) return;
        if (!result.canPublish) { setLoadState('setup-required'); return; }
        setPlate(result.plate);
      setRemoveLogo(false);
        setForm(formFromPlate(result.plate));
        setOrigin(window.location.origin);
        setLoadState('ready');
      } catch {
        if (active) setLoadState('error');
      }
    }
    void load();
    return () => { active = false; abort.abort(); };
  }, [attempt]);

  function clearLogoSelection() {
    if (logoInput.current) logoInput.current.value = '';
    uploadedLogo.current = null;
    setLogoSelection(null);
  }

  async function selectLogo(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    if (!file) { clearLogoSelection(); return; }
    setLogoSelection({ status: 'checking' });
    let url: string | undefined;
    try {
      const extension = await validatedLogoExtension(file);
      if (!extension) throw new Error('Invalid logo file');
      url = URL.createObjectURL(file);
      const image = new Image();
      image.src = url;
      await image.decode();
      if (logoInput.current?.files?.[0] === file) {
        setLogoSelection({ status: 'ready', file, extension, previewUrl: url });
        return;
      }
    } catch {
      if (logoInput.current?.files?.[0] === file) setLogoSelection({ status: 'invalid' });
    }
    if (url) URL.revokeObjectURL(url);
  }

  async function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy.current || (logoSelection && logoSelection.status !== 'ready')) return;
    setNotice(null);
    const businessName = connectPlateName(form.business_display_name);
    const parsed = parseConnectPlateFields(form);
    if (!businessName) { setNotice({ text: 'Enter a business name of up to 120 characters.', error: true }); return; }
    if ('error' in parsed) { setNotice({ text: parsed.error, error: true }); return; }
    busy.current = true;
    setSaving(true);
    try {
      const client = getSupabase();
      const { data: { session } } = await client.auth.getSession();
      if (!session) { setLoadState('sign-in'); return; }
      let logoPath: string | undefined;
      if (logoSelection?.status === 'ready') {
        const { file, extension } = logoSelection;
        if (uploadedLogo.current?.file === file) {
          logoPath = uploadedLogo.current.path;
        } else {
          logoPath = `${session.user.id}/${crypto.randomUUID()}.${extension}`;
          const { error } = await client.storage.from(businessLogoBucket).upload(logoPath, file, {
            contentType: file.type,
            upsert: false,
          });
          if (error) throw new Error('The logo could not be uploaded. Try again.');
          uploadedLogo.current = { file, path: logoPath };
        }
      }
      const response = await fetch('/api/update-connect-plate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify({ ...parsed.fields, business_display_name: businessName, id: plate?.id, logoPath, removeLogo: removeLogo && !logoPath ? true : undefined }),
      });
      if (response.status === 401) { setLoadState('sign-in'); return; }
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Your Connect Plate could not be saved. Try again.');
      setNotice({ text: plate ? 'Connect Plate changes saved.' : 'Your Connect Plate is ready to share.' });
      setPlate(result.plate);
      setRemoveLogo(false);
      setForm(formFromPlate(result.plate));
      clearLogoSelection();
    } catch (error) {
      setNotice({ text: error instanceof Error ? error.message : 'Your Connect Plate could not be saved. Try again.', error: true });
    } finally {
      setSaving(false);
      busy.current = false;
    }
  }

  const livePath = plate ? `/biz/${encodeURIComponent(plate.slug)}` : '';
  const development = isDevelopmentPortal();
  const liveUrl = livePath && origin ? `${development ? origin : 'https://portal.hometownperksusa.com'}${livePath}` : '';
  const title = plate || (editing && loadState !== 'ready') ? 'Edit Connect Plate' : 'Set up Connect Plate';
  const logo = storedPublicLogoUrl(removeLogo ? null : plate?.logo_url, path => getSupabase().storage.from(businessLogoBucket).getPublicUrl(path).data.publicUrl);

  async function copyPublicLink() {
    try {
      await navigator.clipboard.writeText(liveUrl);
      setCopyStatus('Public page link copied.');
    } catch {
      publicAddress.current?.focus();
      setCopyStatus('Select the public address to copy it.');
    }
  }

  return (
    <main className="portal-workspace">
      <div className="portal-container max-w-6xl">
        <header className="mb-7 flex flex-wrap items-start justify-between gap-4 sm:mb-9">
          <div>
            <h1 className="portal-heading">{title}</h1>
            <p className="portal-muted mt-2 max-w-xl">Manage the business information and links customers see when they scan your Connect Plate.</p>
          </div>
          <Link href="/dashboard" className="portal-button">Back to dashboard</Link>
        </header>

        {loadState === 'loading' && <p role="status" className="portal-panel p-6">Loading your Connect Plate…</p>}
        {loadState === 'sign-in' && <div className="portal-panel p-6">
          <p className="mb-4">Sign in to manage your Connect Plate.</p><Link href="/login" className="portal-button portal-button-primary">Go to sign in</Link>
        </div>}
        {loadState === 'setup-required' && <p role="status" className="portal-panel p-6">Ask Hometown Perks to finish setting up your merchant account before publishing a Connect Plate.</p>}
        {loadState === 'error' && <div className="portal-panel p-6">
          <p role="alert" className="mb-4">Your Connect Plate could not be loaded.</p>
          <button className="portal-button" onClick={() => { setLoadState('loading'); setAttempt(value => value + 1); }}>Try again</button>
        </div>}

        {loadState === 'ready' && <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
          <form onSubmit={handleSave} aria-busy={saving} className="portal-panel min-w-0 p-5 sm:p-7">
            <fieldset disabled={saving} className="grid min-w-0 gap-5">
              <label className="grid gap-2 text-sm font-semibold">Public business name
                <input required maxLength={120} autoComplete="organization" className="portal-field" value={form.business_display_name}
                  onChange={event => setForm({ ...form, business_display_name: event.target.value })} />
              </label>
              <div className="grid gap-5 sm:grid-cols-2">
                {connectPlateWebFields.map(field => <label key={field} className="grid min-w-0 gap-2 text-sm font-semibold">{connectPlateInputs[field]}
                  <input inputMode="url" autoCapitalize="none" spellCheck={false} maxLength={connectPlateLinkMaxLength} placeholder="https://"
                    className="portal-field" value={form[field]} onChange={event => setForm({ ...form, [field]: event.target.value })} />
                </label>)}
              </div>
              <label className="grid gap-2 text-sm font-semibold">Business phone
                <input type="tel" autoComplete="tel" maxLength={50} className="portal-field" value={form.phone}
                  onChange={event => setForm({ ...form, phone: event.target.value })} />
              </label>
              <label className="grid gap-2 text-sm font-semibold">Featured message
                <textarea rows={4} maxLength={1000} className="portal-field" value={form.featured_message}
                  onChange={event => setForm({ ...form, featured_message: event.target.value })} />
              </label>
              <div className="flex flex-wrap items-start gap-4">
                {(previewUrl || logo) && (
                  // Published logos can be stored on Supabase or a legacy image host.
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={previewUrl || logo || undefined} alt={previewUrl ? 'Selected business logo' : 'Current business logo'} width={64} height={64} referrerPolicy="no-referrer"
                    className="size-16 rounded-xl bg-white object-contain p-1.5" />
                )}
                <div className="min-w-0 flex-1">
                  <label htmlFor="connect-plate-logo" className="mb-2 block text-sm font-semibold">{logo ? 'Replace business logo' : 'Business logo'}</label>
                  <input ref={logoInput} id="connect-plate-logo" type="file" accept="image/jpeg,image/png,image/webp"
                    onChange={event => void selectLogo(event)} aria-invalid={logoSelection?.status === 'invalid'}
                    aria-describedby={logoSelection?.status === 'invalid' ? 'connect-plate-logo-help connect-plate-logo-error' : 'connect-plate-logo-help'}
                    className="portal-field text-sm" />
                  <p id="connect-plate-logo-help" className="mt-2 text-xs text-slate-400">Optional. JPG, PNG or WebP, up to 5 MB.</p>
                  {logoSelection?.status === 'checking' && <p role="status" className="mt-2 text-sm">Checking logo…</p>}
                  {logoSelection?.status === 'invalid' && <p id="connect-plate-logo-error" role="alert" className="mt-2 text-sm text-rose-200">Choose a valid JPG, PNG or WebP image up to 5 MB.</p>}
                  {plate?.logo_url && <button type="button" onClick={() => { clearLogoSelection(); setRemoveLogo(!removeLogo); }} className="portal-button mt-3">{removeLogo ? 'Keep current logo' : 'Remove current logo'}</button>}
                  {logoSelection && <button type="button" onClick={() => { clearLogoSelection(); logoInput.current?.focus(); }} className="portal-button mt-3">Clear selected logo</button>}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-4 border-t border-slate-800 pt-5">
                <button type="submit" disabled={!!logoSelection && logoSelection.status !== 'ready'} className="portal-button portal-button-primary">{saving ? 'Saving…' : (plate ? 'Save changes' : 'Publish Connect Plate')}</button>
                <Link href="/analytics" className="text-sm font-semibold text-blue-300 hover:underline">View analytics</Link>
              </div>
            </fieldset>
            {notice && <p role={notice.error ? 'alert' : 'status'} className={`mt-4 rounded-xl border px-4 py-3 text-sm ${notice.error ? 'border-rose-400/25 bg-rose-950/40 text-rose-100' : 'border-emerald-400/25 bg-emerald-950/40 text-emerald-100'}`}>{notice.text}</p>}
          </form>

          <aside aria-label="Public Connect Plate" className="portal-panel min-w-0 p-5 sm:p-6">
            <h2 className="text-xl font-semibold">Public page</h2>
            <section className="mx-auto mt-4 max-w-[18rem] rounded-3xl border border-blue-400/30 bg-slate-950 p-4 text-center" aria-label="Mobile page preview">
              <p className="mb-2 text-xs text-slate-400">Mobile preview · unsaved changes</p>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {(previewUrl || logo) && <img src={previewUrl || logo || undefined} className="mx-auto mb-2 size-14 rounded-lg object-contain" alt="" />}
              <p className="break-words text-lg font-semibold">{form.business_display_name || "Your business"}</p>
              {form.featured_message && <p className="mt-2 whitespace-pre-line break-words text-sm text-slate-300">{form.featured_message}</p>}
              <ul className="mt-3 space-y-1.5">
                {connectPlateWebFields.filter(field => form[field].trim()).map(field => <li key={field} className="rounded-md bg-blue-950 px-2 py-1 text-sm">{connectPlateInputs[field]}</li>)}
                {form.phone.trim() && <li className="rounded-md bg-blue-950 px-2 py-1 text-sm">Call</li>}
              </ul>
            </section>
            {liveUrl ? <>
              <p className="mt-2 text-sm text-slate-300">Share this link or scan the QR code to open your Connect Plate.</p>
              <QRCodeBlock url={liveUrl} development={development} />
              <input ref={publicAddress} aria-label="Public page address" readOnly value={liveUrl} onFocus={event => event.currentTarget.select()}
                className="portal-field mt-5 text-sm" />
              <div className="mt-4 flex flex-wrap gap-2">
                <a href={liveUrl} target="_blank" rel="noopener noreferrer" className="portal-button portal-button-primary">Open public page</a>
                <button onClick={() => void copyPublicLink()} className="portal-button">Copy link</button>
              </div>
              {copyStatus && <p role="status" className="mt-3 text-sm text-blue-200">{copyStatus}</p>}
            </> : <p className="mt-2 text-sm text-slate-300">Publish your Connect Plate to get a shareable link and a QR code.</p>}
          </aside>
        </div>}
        {loadState === 'ready' && plate && <PlateCustomization />}
      </div>
    </main>
  );
}
