import { expect, test } from "@playwright/test";

const user = {id:"22222222-2222-4222-8222-222222222222",aud:"authenticated",role:"authenticated"};
const id = "11111111-1111-4111-8111-111111111111";
const supabase = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL);
const storageKey = `sb-${supabase.hostname.split(".")[0]}-auth-token`;

async function mockPortal(page, handle) {
  const expires = Math.floor(Date.now()/1000)+3600;
  const claims=Buffer.from(JSON.stringify({sub:user.id,exp:expires,role:user.role})).toString("base64url");
  const session={access_token:`eyJhbGciOiJIUzI1NiJ9.${claims}.c3ludGhldGlj`,refresh_token:"synthetic",token_type:"bearer",expires_at:expires,expires_in:3600,user};
  await page.addInitScript(({key,data})=>localStorage.setItem(key,JSON.stringify(data)),{key:storageKey,data:session});
  await page.route("**/*", async route=>{
    const url=new URL(route.request().url());
    if(url.hostname===supabase.hostname) {
      if(url.pathname==="/auth/v1/user") return route.fulfill({json:user});
      const result=await handle(route.request(),url);
      return route.fulfill(result??{json:[]});
    }
    if(url.hostname!=="localhost"&&url.hostname!=="127.0.0.1") return route.abort();
    if(!url.pathname.startsWith("/api/"))return route.continue();
    const result=await handle(route.request(),url);
    return route.fulfill(result??{status:404,json:{error:"Unmocked portal request"}});
  });
}

test("owner can recover from a stale lead update and then approve a conversion", async ({page})=>{
  let revision=6;
  let converted=false;
  let rejectSave=true;
  await mockPortal(page,(request,url)=>{
    if(url.pathname==="/api/admin/inquiries") return {json:{total:1,inquiries:[{
      id,business_name:"Example advertiser",contact_name:"Sample Contact",email:"sample@example.invalid",
      phone:"",service_area:"Town",message:"Interested in advertising",created_at:"2026-11-01T12:00:00Z",
    }]}};
    if(url.pathname!=="/api/admin/leads")return null;
    if(request.method()==="POST"){
      if(rejectSave){rejectSave=false;revision++;return {status:409,json:{error:"This record changed. Reload it and try again."}};}
      expect(request.postDataJSON()).toMatchObject({id,revision,status:"converted",merchant:user.id});
      converted=true;revision++;
      return {json:{success:true}};
    }
    return {json:{workflow:{status:converted?"converted":"onboarding",revision,merchant_id:converted?user.id:null},
      merchants:[{id:user.id,business_name:"Existing shop"}],activity:[]}};
  });
  await page.goto("/admin/inquiries");
  await page.getByRole("button",{name:"Manage lead"}).click();
  await page.getByRole("combobox",{name:"Stage",exact:true}).selectOption("converted");
  await page.getByRole("combobox",{name:"Approve conversion to existing merchant"}).selectOption(user.id);
  await page.getByRole("button",{name:"Approve conversion",exact:true}).click();
  await expect(page.getByRole("article").getByRole("alert")).toContainText("Reload it");
  await page.getByRole("button",{name:"Reload lead"}).click();
  await expect(page.getByRole("combobox",{name:"Stage",exact:true})).toHaveValue("onboarding");
  await page.getByRole("combobox",{name:"Stage",exact:true}).selectOption("converted");
  await page.getByRole("combobox",{name:"Approve conversion to existing merchant"}).selectOption(user.id);
  await page.getByRole("button",{name:"Approve conversion",exact:true}).click();
  await expect(page.getByText("Converted to Existing shop.")).toBeVisible();
  await expect(page.getByRole("combobox",{name:"Stage",exact:true})).toBeDisabled();
});

test("merchant previews Connect Plate changes before publishing and keeps the QR path",async({page})=>{
  let writes=0;
  let custom=null;
  await mockPortal(page,(request,url)=>{
    if(url.pathname==="/api/update-connect-plate")return {json:{canPublish:true,plate:{id,slug:"permanent-slug",business_display_name:"Sample Shop",website:"https://example.invalid"}}};
    if(url.pathname!=="/api/connect-plate/customization")return null;
    if(request.method()==="POST"){writes++;custom=request.postDataJSON().fields;return {json:{success:true}};}
    return {json:{custom,buttons:[]}};
  });
  await page.setViewportSize({width:390,height:844});
  await page.goto("/edit-connect-plate");
  await page.getByRole("button",{name:"Manage customization"}).click();
  await page.getByLabel("Business hours").fill("Monday–Friday, 9–5");
  await page.getByRole("button",{name:"Preview public details"}).click();
  await expect(page.getByLabel("Pending public changes")).toContainText("Monday");
  expect(writes).toBe(0);
  await page.getByRole("button",{name:"Publish customization"}).click();
  await expect(page.getByLabel("Pending public changes")).toHaveCount(0);
  expect(writes).toBe(1);
  await expect(page.getByRole("textbox",{name:"Public page address"})).toHaveValue(/\/biz\/permanent-slug$/);
});

test("merchant can read and mark an in-portal notification",async({page})=>{
  let read=null;
  await mockPortal(page,(request,url)=>{
    if(url.pathname!=="/rest/v1/portal_notification_records")return null;
    if(request.method()==="PATCH"){
      expect(url.searchParams.get("id")).toBe("eq."+id);
      read="2026-12-01T12:03:00Z";
      return {json:{id,read_at:read}};
    }
    return {json:[{id,kind:"ad_proof_ready",ad_request_id:id,document_id:null,created_at:"2026-12-01T12:00:00Z",read_at:read}]};
  });
  await page.goto("/notifications");
  await expect(page.getByRole("link",{name:"A new proof is ready"})).toHaveAttribute("href",`/ad-timeline#request-${id}`);
  await page.getByRole("button",{name:"Mark as read"}).click();
  await expect(page.getByRole("button",{name:"Mark as read"})).toHaveCount(0);
  await expect(page.getByText(/· Read/)).toBeVisible();
});

test("merchant sees earlier ad activity with unknown authors and no private notes",async({page})=>{
  await mockPortal(page,(_request,url)=>{
    if(url.pathname==="/rest/v1/ad_requests")return {json:[{id,user_id:user.id,business_name:"Sample shop",promotion_title:"Winter special",
      status:"In Design",uploaded_files:[],created_at:"2026-12-01T12:00:00Z"}]};
    if(url.pathname==="/api/ad-history") {
      expect(url.searchParams.has("view")).toBe(false);
      return {json:{events:[{order:1,text:"Proof preparation started",actor:null,time:"2026-12-01T12:00:00Z"}],versions:[],legacy:null,schedule:null}};
    }
    return null;
  });
  await page.goto("/ad-timeline");
  await page.getByRole("button",{name:"Load history"}).click();
  await expect(page.getByText("Proof preparation started")).toBeVisible();
  await expect(page.getByText(/Author unknown/)).toBeVisible();
  await expect(page.getByText("Private administrator notes")).toHaveCount(0);
});

test("merchant recovers from a stale proof and sees attributed revision history", async ({page})=>{
  const instant="2026-12-01T12:00:00Z";
  const feedback="Please enlarge the heading.";
  const proofPath=`${user.id}/${id}/updated-proof.png`;
  const ad={
    id,user_id:user.id,business_name:"Sample shop",promotion_title:"Winter proof",
    status:"Ready for Review",merchant_approval_status:null,created_at:instant,
    uploaded_files:[],preview_url:proofPath,
  };
  let attempts=0;
  await mockPortal(page,(request,url)=>{
    if(url.pathname==="/rest/v1/ad_requests")return {json:[ad]};
    if(url.pathname.startsWith("/storage/v1/object/sign/ad-previews/")){
      return {json:{signedURL:"/object/sign/ad-previews/updated-proof.png?token=synthetic"}};
    }
    if(url.pathname==="/api/merchant/ad-requests" && request.method()==="PATCH"){
      attempts++;
      expect(request.postDataJSON()).toMatchObject({id,preview_path:proofPath,decision:"Changes Requested",feedback});
      if(attempts===1)return {status:409,json:{error:"This proof changed during review."}};
      Object.assign(ad,{status:"Changes Requested",merchant_approval_status:"Changes Requested",merchant_feedback:feedback});
      return {json:{request:ad}};
    }
    if(url.pathname==="/api/ad-history"){
      return {json:{events:[
        {order:1,text:"Proof ready",actor:"owner",time:instant},
        {order:2,text:feedback,actor:"merchant",time:instant},
      ],versions:[],legacy:null,schedule:null}};
    }
    return null;
  });
  await page.goto(`/ad-timeline#request-${id}`);
  for(let attempt=1;attempt<=2;attempt++){
    await page.getByRole("button",{name:"Request changes",exact:true}).click();
    await page.getByLabel("Requested changes").fill(feedback);
    await page.getByRole("button",{name:"Send revision request"}).click();
    if(attempt===1){
      await expect(page.getByRole("dialog").getByRole("alert")).toContainText("changed during review");
      await page.getByRole("button",{name:"Refresh timeline"}).click();
    }
  }
  await expect(page.getByText("Your revision request was sent to Hometown Perks.")).toBeVisible();
  await page.getByRole("button",{name:"Load history"}).click();
  const history=page.getByRole("heading",{name:"Advertisement history"}).locator("../..");
  await expect(history.getByRole("listitem").filter({hasText:"Proof ready"})).toContainText("Hometown Perks");
  await expect(history.getByRole("listitem").filter({hasText:feedback})).toContainText("Merchant");
});

test("owner manages a private ad note separately from the merchant update",async({page})=>{
  let notes=[];
  await mockPortal(page,(request,url)=>{
    if(url.pathname==="/api/admin/ad-requests")return {json:{requests:[{
      id,user_id:user.id,business_name:"Sample shop",promotion_title:"Winter offer",status:"In Design",
      uploaded_files:[],created_at:"2026-12-01T12:00:00Z",admin_notes:"Public update",
    }]}};
    if(url.pathname!=="/api/ad-history")return null;
    expect(url.searchParams.get("view")).toBe("owner");
    if(request.method()==="POST"){
      const body=request.postDataJSON();
      if(body.action==="note")notes=[{id,revision:0,body:body.text,redacted:false}];
      if(body.action==="revision")notes=[{id,revision:1,body:null,redacted:true}];
      return {json:{success:true}};
    }
    return {json:{events:[],versions:[],legacy:null,schedule:null,notes}};
  });
  await page.goto("/admin/ad-requests");
  await page.getByRole("button",{name:/Winter offer/}).click();
  await page.getByRole("button",{name:"Load history"}).click();
  await page.getByRole("textbox",{name:"New private note"}).fill("Internal approval question");
  await page.getByRole("button",{name:"Save private note"}).click();
  await expect(page.getByText("Internal approval question",{exact:true})).toBeVisible();
  await page.getByRole("button",{name:"Correct or redact"}).click();
  await page.getByRole("checkbox",{name:"Redact note"}).check();
  await page.getByRole("textbox",{name:"Correction or redaction reason"}).fill("No longer needed on screen");
  await page.getByRole("button",{name:"Save revision"}).click();
  await expect(page.getByText("Redacted note",{exact:true})).toBeVisible();
  await expect(page.getByRole("textbox",{name:"Note to merchant"})).toHaveValue("Public update");
});

test("merchant can still access the details of a shared archived agreement",async({page})=>{
  await mockPortal(page,(_request,url)=>{
    if(url.pathname==="/api/merchant/documents")return {json:{documents:[{
      id,title:"Sample agreement",file_name:"agreement.pdf",file_size:2000,created_at:"2026-12-01T12:00:00Z",
    }]}};
    if(url.pathname==="/api/document-lifecycle")return {json:{
      lifecycle:{category:"agreement",agreement_status:"active",archived_at:"2026-12-01T12:00:00Z",revision:2},
      history:[{event_order:1,kind:"archived",recorded_at:"2026-12-01T12:00:00Z",state:"active"}],
    }};
    return null;
  });
  await page.goto("/documents");
  await page.getByRole("button",{name:"Document details and history"}).click();
  await expect(page.getByText("agreement · Active · Archived")).toBeVisible();
  await expect(page.getByRole("button",{name:/View PDF/})).toBeEnabled();
  await expect(page.getByRole("button",{name:"Save document details"})).toHaveCount(0);
});
