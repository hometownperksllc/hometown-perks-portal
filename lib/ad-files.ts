import {getSupabase} from '@/lib/supabase';
export interface AdRequest {
  id: string;
  user_id: string;
  business_name: string;
  status: string;
  promotion_title: string | null;
  promotion_details: string | null;
  uploaded_files: string[];
  preview_url: string | null;
  admin_notes: string | null;
  merchant_approval_status: string | null;
  merchant_feedback: string | null;
}
export async function signedFiles<T extends {preview_url?:string | null;uploaded_files?:string[] | null}>(rows:T[]):Promise<T[]> {
 return Promise.all(rows.map(async row=>{
  const files=await Promise.all((row.uploaded_files??[]).map(async path=>{
   const {data}=await getSupabase().storage.from('ad-request-files').createSignedUrl(path,3600);
   return data?.signedUrl??'';
  }));
  let preview='';
  if(row.preview_url){const {data}=await getSupabase().storage.from('ad-previews').createSignedUrl(row.preview_url,3600);preview=data?.signedUrl??'';}
  return {...row,uploaded_files:files.filter(Boolean),preview_url:preview};
 }));
}
