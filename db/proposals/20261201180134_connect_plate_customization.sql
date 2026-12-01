begin;

create table public.connect_plate_customization (
  plate_id uuid primary key references public.connect_plate_setups(id) on delete cascade,
  business_email text check (char_length(business_email) <= 254 and business_email !~ '[[:space:][:cntrl:]]'),
  business_address text check (char_length(business_address) <= 500),
  business_hours text check (char_length(business_hours) <= 1000),
  tiktok_url text check (tiktok_url ~ '^https://[^[:space:][:cntrl:]]+$' and char_length(tiktok_url) <= 1000),
  youtube_url text check (youtube_url ~ '^https://[^[:space:][:cntrl:]]+$' and char_length(youtube_url) <= 1000),
  directions_url text check (directions_url ~ '^https://[^[:space:][:cntrl:]]+$' and char_length(directions_url) <= 1000),
  accent_color text check (accent_color ~ '^#[0-9A-Fa-f]{6}$'),
  promotion_ends_at timestamptz
);

create table public.connect_plate_buttons (
  plate_id uuid not null references public.connect_plate_setups(id) on delete cascade,
  button_key text not null check (button_key in
    ('website', 'facebook', 'instagram', 'google_review', 'phone', 'tiktok', 'youtube', 'email', 'directions')
    or button_key ~ '^custom:[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'),
  position integer not null check (position between 1 and 30),
  label text check (char_length(btrim(label)) between 1 and 80),
  target_url text check (target_url ~ '^https://[^[:space:][:cntrl:]]+$' and char_length(target_url) <= 1000),
  visible boolean not null default true,
  primary key (plate_id, button_key),
  unique (plate_id, position) deferrable initially immediate,
  check (case when button_key like 'custom:%'
    then label is not null and target_url is not null
    else target_url is null end)
);

alter table public.connect_plate_customization enable row level security;
alter table public.connect_plate_buttons enable row level security;
revoke all on public.connect_plate_customization, public.connect_plate_buttons from public, anon, authenticated, service_role;
grant select, insert, update on public.connect_plate_customization to service_role;
grant select, insert, update, delete on public.connect_plate_buttons to service_role;

commit;
