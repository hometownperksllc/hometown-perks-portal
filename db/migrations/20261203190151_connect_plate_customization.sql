begin;

-- Custom HTTP targets use a normalized ASCII hostname, with no user info or raw controls.
-- The server still parses the complete URL and checks the normalized result before storing/rendering it.
create function public.portal_connect_https(p_url text)
returns boolean language sql immutable strict security invoker set search_path = '' as $$
  select char_length(p_url) <= 1000
    and p_url ~* '^https://[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+(:[0-9]{1,5})?([/?#][^[:space:][:cntrl:]]*)?$'
    and strpos(p_url, chr(92)) = 0
    and p_url !~* '%(0[0-9a-f]|1[0-9a-f]|7f)'
$$;
revoke all on function public.portal_connect_https(text) from public, anon, authenticated, service_role;
grant execute on function public.portal_connect_https(text) to service_role;

create table public.connect_plate_customization (
  plate_id uuid primary key references public.connect_plate_setups(id) on delete cascade,
  business_email text check (char_length(business_email) <= 254 and business_email ~ '^[^[:space:][:cntrl:]<>&?]+@[^[:space:][:cntrl:]<>&?@]+$'),
  business_address text check (char_length(business_address) <= 500),
  business_hours text check (char_length(business_hours) <= 1000),
  tiktok_url text check (public.portal_connect_https(tiktok_url)),
  youtube_url text check (public.portal_connect_https(youtube_url)),
  directions_url text check (public.portal_connect_https(directions_url)),
  accent_color text check (accent_color ~ '^#[0-9A-Fa-f]{6}$'),
  promotion_ends_at timestamptz
);

create table public.connect_plate_buttons (
  plate_id uuid not null references public.connect_plate_setups(id) on delete cascade,
  button_key text not null check (button_key in
    ('website', 'facebook', 'instagram', 'google_review', 'phone', 'tiktok', 'youtube', 'email', 'directions')
    or button_key ~ '^custom:[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'),
  button_type text generated always as (split_part(button_key, ':', 1)) stored,
  position integer not null check (position between 1 and 30),
  label text check (char_length(btrim(label)) between 1 and 80),
  target_url text check (public.portal_connect_https(target_url)),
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

create function public.reorder_portal_connect_plate_buttons(p_actor uuid, p_plate_id uuid, p_keys text[])
returns void language plpgsql security invoker set search_path = '' as $$
declare plate_owner uuid;
begin
  select user_id into strict plate_owner from public.connect_plate_setups where id = p_plate_id for update;
  if p_actor is distinct from plate_owner then
    perform public.require_portal_owner(p_actor);
  end if;
  if p_keys is null or cardinality(p_keys) > 30
    or cardinality(p_keys) <> (select count(distinct key) from unnest(p_keys) as requested(key))
    or cardinality(p_keys) <> (select count(*) from public.connect_plate_buttons where plate_id = p_plate_id)
    or exists (
      select from unnest(p_keys) as requested(key)
      where not exists (
        select from public.connect_plate_buttons where plate_id = p_plate_id and button_key = requested.key
      )
    )
  then
    raise check_violation using message = 'Supply every configured button exactly once.';
  end if;

  -- Keep this a single UPDATE. The deferrable constraint checks the final order
  -- at statement end, so two occupied positions can be swapped atomically.
  update public.connect_plate_buttons b set position = requested.position::integer
  from unnest(p_keys) with ordinality as requested(key, position)
  where b.plate_id = p_plate_id and b.button_key = requested.key;
end;
$$;

-- Current legacy destinations are returned unchanged to the existing app normalizers.
-- Explicit order comes first. Unconfigured built-ins keep their original relative order.
create function public.get_portal_connect_plate_buttons(p_plate_id uuid)
returns table (button_key text, button_type text, label text, destination text, display_order integer)
language sql stable security invoker set search_path = '' as $$
  select defaults.key, defaults.key, b.label, defaults.destination, coalesce(b.position, 30 + defaults.position) as display_order
  from public.connect_plate_setups plate
  left join public.connect_plate_customization c on c.plate_id = plate.id
  cross join lateral (values
    ('website', plate.website, 1), ('facebook', plate.facebook, 2), ('instagram', plate.instagram, 3),
    ('google_review', plate.google_review_link, 4), ('phone', plate.phone, 5),
    ('tiktok', c.tiktok_url, 6), ('youtube', c.youtube_url, 7), ('email', c.business_email, 8),
    ('directions', c.directions_url, 9)
  ) defaults(key, destination, position)
  left join public.connect_plate_buttons b on b.plate_id = plate.id and b.button_key = defaults.key
  where plate.id = p_plate_id and coalesce(b.visible, true) and nullif(btrim(defaults.destination), '') is not null
  union all
  select b.button_key, b.button_type, b.label, b.target_url, b.position
  from public.connect_plate_buttons b
  where b.plate_id = p_plate_id and b.button_type = 'custom' and b.visible
  order by display_order
$$;

revoke all on function public.reorder_portal_connect_plate_buttons(uuid, uuid, text[]),
  public.get_portal_connect_plate_buttons(uuid) from public, anon, authenticated, service_role;
grant execute on function public.reorder_portal_connect_plate_buttons(uuid, uuid, text[]),
  public.get_portal_connect_plate_buttons(uuid) to service_role;

commit;
