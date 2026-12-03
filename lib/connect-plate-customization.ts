import { normalizeWebLink, phoneLink } from "./connect-plate";

export const plateButtonLabels = {
  website:"Visit website",facebook:"Facebook",instagram:"Instagram",google_review:"Leave a review",phone:"Call business",
  tiktok:"TikTok",youtube:"YouTube",email:"Email",directions:"Directions",
} as const;
export const platePublicFields = {
  business_email:["Business email",254], business_address:["Business address",500], business_hours:["Business hours",1000],
  tiktok_url:["TikTok URL",1000],youtube_url:["YouTube URL",1000],directions_url:["Directions URL",1000],accent_color:["Accent color",7],
} as const;
export type PlateFields = Partial<Record<keyof typeof platePublicFields,string|null>>;
export type PlateButton = {button_key:string;button_type:string;label:string|null;target_url:string|null;position:number;visible:boolean};
export type PublicPlateButton = {button_key:string;button_type:string;label:string|null;destination:string};

export function plateHttps(value:string) {
  if(!/^https:\/\//i.test(value)||/%(?:0[0-9a-f]|1[0-9a-f]|7f)/i.test(value))return null;
  return normalizeWebLink(value);
}

export function plateButtonHref(button:PublicPlateButton) {
  if(button.button_type==="phone") return phoneLink(button.destination);
  if(button.button_type==="email") return /^[a-z0-9._+\-]+@[a-z0-9.\-]+$/i.test(button.destination)
    ? `mailto:${encodeURIComponent(button.destination).replace("%40","@")}`:null;
  return ["custom","tiktok","youtube","directions"].includes(button.button_type)
    ? plateHttps(button.destination):normalizeWebLink(button.destination);
}
