import { getSupabase } from '@/lib/supabase';

export type MerchantDocument = {
  id: string;
  title: string;
  file_name: string;
  file_size: number;
  created_at: string;
};

export async function documentRequest<T>(url: string, form?: FormData): Promise<T> {
  const { data: { session } } = await getSupabase().auth.getSession();
  if (!session) throw new Error('Sign in to access your documents.');
  const response = await fetch(url, {
    method: form ? 'POST' : 'GET',
    headers: { Authorization: `Bearer ${session.access_token}` },
    ...(form ? { body: form } : { cache: 'no-store' }),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error ?? 'Document request failed.');
  return result;
}

export async function openDocument(id: string, download = false) {
  const preview = download ? null : window.open('', '_blank');
  if (preview) preview.opener = null;
  try {
    const endpoint = `/api/merchant/documents?id=${encodeURIComponent(id)}${download ? '&download=1' : ''}`;
    const { url } = await documentRequest<{ url: string }>(endpoint);
    (preview ?? window).location.assign(url);
  } catch (error) {
    preview?.close();
    throw error;
  }
}
