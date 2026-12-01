export const connectPlateLinkTypes = ['website', 'facebook', 'instagram', 'google_review', 'phone'] as const;
export type ConnectPlateLinkType = (typeof connectPlateLinkTypes)[number];

export const connectPlateWebFields = ['website', 'facebook', 'instagram', 'google_review_link'] as const;
export type ConnectPlateWebField = (typeof connectPlateWebFields)[number];
export type ConnectPlateFields = Record<ConnectPlateWebField, string> & {
  phone: string;
  featured_message: string;
};

export const connectPlateInputs = {
  website: 'Website',
  facebook: 'Facebook',
  instagram: 'Instagram',
  google_review_link: 'Google review link',
  phone: 'Business phone',
  featured_message: 'Featured message',
};

export const businessLogoBucket = 'business-logos';
export const businessLogoMaxSize = 5 * 1024 * 1024;
export const connectPlateLinkMaxLength = 1000;
const businessLogoExtensions: Readonly<Record<string, string>> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

export type ConnectPlateLinkFields = Partial<Record<ConnectPlateWebField | 'phone', string | null>>;

export function normalizeWebLink(value: string | null | undefined) {
  const link = value?.trim();
  if (!link || link.length > connectPlateLinkMaxLength || /[\s\\]/.test(link) || link.startsWith('/')) return null;
  // Keep compatibility with existing merchants who entered bare domain names.
  const absolute = /^https?:\/\//i.test(link);
  const bareHostWithPort = /^[a-z0-9.-]+\.[a-z0-9.-]+:\d+(?:[/?#]|$)/i.test(link);
  if (!absolute && !bareHostWithPort && /^[a-z][a-z0-9+.-]*:/i.test(link)) return null;
  try {
    const url = new URL(absolute ? link : `https://${link}`);
    if (!['https:', 'http:'].includes(url.protocol) || !url.hostname || url.username || url.password || url.href.length > connectPlateLinkMaxLength) return null;
    return url.href;
  } catch {
    return null;
  }
}

export function phoneLink(value: string | null | undefined) {
  const phone = value?.trim().replace(/^tel:/i, '');
  const match = phone?.match(/^(\+?[\d .()-]+?)(?:\s*(?:x|ext\.?|;ext=)\s*(\d{1,10}))?$/i);
  if (!match) return null;
  const digits = match[1].replace(/[^\d+]/g, '');
  if (digits.replace('+', '').length < 3 || digits.length > 25) return null;
  return `tel:${digits}${match[2] ? `;ext=${match[2]}` : ''}`;
}

export function connectPlateHref(plate: ConnectPlateLinkFields, type: ConnectPlateLinkType) {
  if (type === 'phone') return phoneLink(plate.phone);
  return normalizeWebLink(plate[type === 'google_review' ? 'google_review_link' : type]);
}

export function isConnectPlateSlug(slug: unknown): slug is string {
  return typeof slug === 'string' && /^[a-z0-9-]{1,150}$/i.test(slug);
}

export function connectPlateSlug(name: string) {
  return name.normalize('NFKD').toLowerCase().replace(/\p{M}/gu, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 90).replace(/-+$/, '') || 'business';
}

export function connectPlateName(value: unknown) {
  if (typeof value !== 'string') return null;
  const name = value.trim();
  return name && name.length <= 120 && !name.includes('\0') ? name : null;
}

export function parseConnectPlateFields(data: Record<string, unknown>):
  { fields: ConnectPlateFields } | { error: string } {
  const fields = {} as ConnectPlateFields;
  for (const field of connectPlateWebFields) {
    const value = data[field];
    if (typeof value !== 'string') return { error: `Enter a valid ${connectPlateInputs[field].toLowerCase()}.` };
    const link = normalizeWebLink(value);
    if (value.trim() && !link) return { error: `Enter a valid ${connectPlateInputs[field].toLowerCase()} using http or https and no more than 1,000 characters.` };
    fields[field] = link ?? '';
  }
  if (typeof data.phone !== 'string' || data.phone.length > 50 || (data.phone.trim() && !phoneLink(data.phone))) {
    return { error: 'Enter a valid business phone number.' };
  }
  if (typeof data.featured_message !== 'string' || data.featured_message.length > 1000 || data.featured_message.includes('\0')) {
    return { error: 'Enter a featured message of up to 1,000 characters.' };
  }
  fields.phone = data.phone.trim();
  fields.featured_message = data.featured_message.trim();
  return { fields };
}

function hasBytes(bytes: Uint8Array, start: number, expected: number[]) {
  return expected.every((byte, offset) => bytes[start + offset] === byte);
}

export async function validatedLogoExtension(file: Blob) {
  const extension = businessLogoExtensions[file.type];
  if (!extension || file.size < 24 || file.size > businessLogoMaxSize) return null;
  const header = await file.slice(0, 24).arrayBuffer();
  const bytes = new Uint8Array(header);
  const fields = new DataView(header);
  if (extension === 'jpg' && hasBytes(bytes, 0, [255, 216, 255])) return extension;
  if (extension === 'png' && file.size > 45 && hasBytes(bytes, 0, [137, 80, 78, 71, 13, 10, 26, 10])
    && hasBytes(bytes, 8, [0, 0, 0, 13, 73, 72, 68, 82]) && fields.getUint32(16) > 0 && fields.getUint32(20) > 0) return extension;
  if (extension === 'webp' && hasBytes(bytes, 0, [82, 73, 70, 70]) && hasBytes(bytes, 8, [87, 69, 66, 80, 86, 80, 56])
    && [32, 76, 88].includes(bytes[15]) && fields.getUint32(16, true) > 0
    && fields.getUint32(4, true) >= 12 + fields.getUint32(16, true)
    && fields.getUint32(4, true) + 8 <= file.size) return extension;
  return null;
}

export function merchantLogoPath(value: unknown, userId: string) {
  if (typeof value !== 'string') return null;
  const [owner, fileName, extra] = value.split('/');
  if (owner !== userId || extra !== undefined || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\.(?:jpg|png|webp)$/i.test(fileName ?? '')) return null;
  return value;
}

export function storedPublicLogoUrl(value: string | null | undefined, publicUrlFor: (path: string) => string) {
  if (!value) return null;
  if (/^[0-9a-f-]{36}\/[a-z0-9_-][a-z0-9._-]*$/i.test(value)) return publicUrlFor(value);
  return /^https?:\/\//i.test(value) ? normalizeWebLink(value) : null;
}
