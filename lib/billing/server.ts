import 'server-only';
import { createClient } from '@supabase/supabase-js';
import { SquareClient, SquareEnvironment } from 'square';
import { legacySupabaseRole, publicSupabaseConfig } from '../supabase-config';
import { localDate } from './recurring';
export function database() {
 const url=process.env.NEXT_PUBLIC_SUPABASE_URL, key=process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
 if(!url || !key || (!key.startsWith('sb_secret_') && legacySupabaseRole(key) !== 'service_role')) throw new Error('Billing database is not configured');
 return createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
}
export function squareEnvironment() {
 const mode=process.env.SQUARE_ENVIRONMENT;
 if(mode!=='sandbox' && mode!=='production') throw new Error('Square environment must be explicit');
 return mode;
}
export function square() {
 const mode=squareEnvironment(), token=process.env.SQUARE_ACCESS_TOKEN;
 if(!token || !process.env.SQUARE_LOCATION_ID || !process.env.SQUARE_WEBHOOK_SIGNATURE_KEY) throw new Error('Square checkout is not configured');
 return new SquareClient({token,environment:mode==='production'?SquareEnvironment.Production:SquareEnvironment.Sandbox});
}
export async function userFor(request:Request) {
 const token=request.headers.get('authorization')?.match(/^Bearer ([^\s,]+)$/i)?.[1];
 if(!token) return null;
 const {url,key}=publicSupabaseConfig();
 const auth=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}}).auth;
 const {data,error}=await auth.getUser(token);
 if(error) {
  if(!error.status || error.status===429 || error.status>=500) throw new Error('Authentication service is unavailable');
  return null;
 }
 return !data.user?.email_confirmed_at || data.user.is_anonymous ? null : data.user;
}
export async function settings() {
 const {data,error}=await database().from('enrollment_settings').select('*').eq('id',true).single();
 if(error) throw error;
 return data;
}
export function launchReady(config:{enabled:boolean;terms_version?:string;terms_text?:string;launch_deadline?:string;confirmed_locations?:string[]}, now = new Date()) {
 return process.env.PAID_ENROLLMENT_ENABLED==='true' && config.enabled && !!config.terms_version?.trim() && !!config.terms_text?.trim()
  && !!config.launch_deadline && config.launch_deadline >= localDate(now) && !!config.confirmed_locations?.length
  && config.confirmed_locations.every(location => typeof location === 'string' && !!location.trim());
}
export function billingOrigin() {
 const origin=process.env.PORTAL_ORIGIN;
 if(!origin || !/^https:\/\//.test(origin)) throw new Error('Portal origin is not configured');
 return new URL(origin).origin;
}

export function squareCheckoutConfiguration() {
 const environment = squareEnvironment();
 const locationId = process.env.SQUARE_LOCATION_ID;
 const callback = process.env.SQUARE_WEBHOOK_NOTIFICATION_URL;
 if (!locationId || !process.env.SQUARE_ACCESS_TOKEN || !process.env.SQUARE_WEBHOOK_SIGNATURE_KEY || !callback) {
  throw new Error('Square checkout is not configured');
 }
 const webhookUrl = new URL(callback);
 if (webhookUrl.protocol !== 'https:' || webhookUrl.username || webhookUrl.password || webhookUrl.hash) {
  throw new Error('Square webhook callback is not configured');
 }
 return { environment, locationId, redirectUrl: billingOrigin() + '/enroll?checkout=returned' };
}

export async function adminFor(request:Request) {
 const user=await userFor(request);
 if(!user) return null;
 const {data,error}=await database().from('portal_admin_users').select('user_id').eq('user_id',user.id).maybeSingle();
 if(error) throw new Error('Administrator access could not be checked');
 return data ? user : null;
}
