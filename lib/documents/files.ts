export const DOCUMENT_LIMIT = 3 * 1024 * 1024;

export function documentName(name: string) {
  const base = name.replace(/[^a-zA-Z0-9._ -]/g, '_').slice(0, 175).replace(/\.pdf$/i, '').trim();
  return (base || 'document') + '.pdf';
}

export function validPdf(bytes: Uint8Array) {
  return bytes.length > 5 && bytes.length <= DOCUMENT_LIMIT
    && new TextDecoder().decode(bytes.subarray(0, 5)) === '%PDF-';
}

export function validId(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}
