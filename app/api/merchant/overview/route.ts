import { analyticsPeriod } from '@/lib/analytics-period';
import {database,userFor} from '@/lib/billing/server';
export async function GET(request:Request){
 try{
  const user=await userFor(request);if(!user)return Response.json({error:'Sign in to view your dashboard.'},{status:401});
  const params = new URL(request.url).searchParams;
  const from = params.get('from');
  const to = params.get('to');
  const period = from && to ? analyticsPeriod(from, to) : null;
  if ((from !== null || to !== null) && !period) {
    return Response.json({error:'Choose a valid date range of up to one year.'},{status:400});
  }
  const db=database();
  const count=(table:string)=>db.from(table).select('id',{count:'exact',head:true}).eq('user_id',user.id);
  const eventCount = (table: string) => {
    const query = count(table);
    return period ? query.gte('created_at', period.start).lt('created_at', period.end) : query;
  };
  const previousClicks = period
    ? count('connect_plate_link_clicks').gte('created_at', period.previous).lt('created_at', period.start)
    : Promise.resolve({count:null,error:null});
  const results=await Promise.all([
   db.from('merchants').select('business_name').eq('user_id',user.id).maybeSingle(),
   db.from('paid_enrollments').select('status').eq('user_id',user.id).maybeSingle(),
   db.from('portal_admin_users').select('user_id').eq('user_id',user.id).maybeSingle(),
   db.from('connect_plate_setups').select('slug').eq('user_id',user.id).maybeSingle(),
   count('ad_requests'),count('ad_requests').eq('merchant_approval_status','Approved').in('status',['Approved','Scheduled','Running']),count('ad_requests').eq('status','Running'),
   eventCount('connect_plate_scans'), previousClicks,
   db.from('ad_requests').select('id,promotion_title,status,created_at').eq('user_id',user.id).order('created_at',{ascending:false}).limit(6),
   db.from('ad_requests').select('id,promotion_title').eq('user_id',user.id).eq('status','Ready for Review').is('merchant_approval_status',null).not('preview_url','is',null).order('created_at',{ascending:false}).limit(6),
   ...['website','facebook','instagram','google_review','phone'].map(link=>eventCount('connect_plate_link_clicks').eq('link_type',link)),
  ]);
  if(results.some(r=>r.error))throw Error('Overview unavailable');
  const [merchant,enrollment,owner,plate,total,approved,running,views,previous,recent,review,...counts]=results;
  return Response.json({businessName:merchant.data?.business_name??null,enrollmentStatus:enrollment.data?.status??null,isOwner:!!owner.data,plateSlug:plate.data?.slug??null,previousClicks:previous.count,recent:recent.data??[],review:review.data??[],counts:{requests:total.count??0,approved:approved.count??0,running:running.count??0,views:views.count??0,website:counts[0].count??0,facebook:counts[1].count??0,instagram:counts[2].count??0,reviews:counts[3].count??0,phone:counts[4].count??0}},{headers:{'Cache-Control':'no-store'}});
 }catch{return Response.json({error:'Dashboard data could not be loaded. Please try again.'},{status:503});}
}
