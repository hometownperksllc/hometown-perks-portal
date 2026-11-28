-- Core objects assumed by the feature migrations. Apply to a fresh Supabase project.
create table public.merchants (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  business_name text not null,
  contact_name text,
  email text not null,
  phone text,
  onboarding_status text not null default 'Pending',
  created_at timestamptz not null default now()
);

create table public.ad_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  business_name text not null,
  promotion_title text,
  promotion_details text,
  preferred_wording text,
  start_date date,
  end_date date,
  images_notes text,
  request_month text,
  uploaded_files text[] not null default '{}',
  status text not null default 'Request Submitted',
  merchant_approval_status text check (merchant_approval_status in ('Approved', 'Changes Requested')),
  merchant_feedback text,
  approved_at timestamptz,
  admin_notes text,
  preview_url text,
  created_at timestamptz not null default now()
);

create table public.connect_plate_setups (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  merchant_id uuid references public.merchants(id) on delete set null,
  slug text not null unique,
  business_display_name text not null,
  website text,
  facebook text,
  instagram text,
  google_review_link text,
  phone text,
  featured_message text,
  logo_url text,
  status text not null default 'submitted',
  created_at timestamptz not null default now()
);

create table public.connect_plate_scans (
  id uuid primary key default gen_random_uuid(),
  plate_id uuid not null references public.connect_plate_setups(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  slug text not null,
  source text not null,
  created_at timestamptz not null default now()
);

create table public.connect_plate_link_clicks (
  id uuid primary key default gen_random_uuid(),
  plate_id uuid not null references public.connect_plate_setups(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  slug text not null,
  link_type text not null check (link_type in ('website', 'facebook', 'instagram', 'google_review', 'phone')),
  created_at timestamptz not null default now()
);

create index ad_requests_user_created_idx on public.ad_requests(user_id, created_at desc);
create index connect_plate_scans_user_idx on public.connect_plate_scans(user_id);
create index connect_plate_link_clicks_user_type_idx on public.connect_plate_link_clicks(user_id, link_type);

alter table public.merchants enable row level security;
alter table public.ad_requests enable row level security;
alter table public.connect_plate_setups enable row level security;
alter table public.connect_plate_scans enable row level security;
alter table public.connect_plate_link_clicks enable row level security;

revoke all on public.merchants, public.ad_requests, public.connect_plate_setups,
  public.connect_plate_scans, public.connect_plate_link_clicks from public, anon, authenticated;

grant select on public.merchants, public.ad_requests to authenticated;
grant all on public.merchants, public.ad_requests, public.connect_plate_setups,
  public.connect_plate_scans, public.connect_plate_link_clicks to service_role;

create policy "Read own merchant" on public.merchants
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "Read own ad requests" on public.ad_requests
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "Insert own ad requests" on public.ad_requests
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "Review own ad requests" on public.ad_requests
  for update to authenticated using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('business-logos', 'business-logos', true, 5242880, array['image/jpeg','image/png','image/webp']),
  ('ad-request-files', 'ad-request-files', false, 10485760, array['image/jpeg','image/png','image/webp','application/pdf']),
  ('ad-previews', 'ad-previews', false, 10485760, array['image/jpeg','image/png','image/webp','application/pdf']);
