-- NUSSA WhatsApp campaign history and promo image storage.
-- Applied to project zqahvwqkjtresldynymc on 2026-12-11.
begin;

create table if not exists public.nussa_whatsapp_campaigns (
  id uuid primary key default gen_random_uuid(),
  campaign_name text not null check (length(trim(campaign_name)) between 2 and 120),
  message_template text not null check (length(trim(message_template)) > 0),
  image_path text,
  image_file_name text,
  created_at timestamptz not null default now(),
  created_by uuid
);

create table if not exists public.nussa_whatsapp_campaign_recipients (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.nussa_whatsapp_campaigns(id) on delete cascade,
  customer_id uuid not null references public.nussa_customers(id) on delete restrict,
  normalized_phone text not null check (normalized_phone ~ '^[0-9]{8,15}$'),
  customer_name text not null,
  message_content text not null,
  status text not null default 'prepared' check (status in ('prepared','opened','sent')),
  prepared_at timestamptz not null default now(),
  opened_at timestamptz,
  sent_at timestamptz,
  constraint nussa_whatsapp_campaign_recipient_unique unique (campaign_id, normalized_phone)
);

create index if not exists nussa_whatsapp_campaigns_created_idx
  on public.nussa_whatsapp_campaigns (created_at desc);
create index if not exists nussa_whatsapp_campaign_recipients_campaign_idx
  on public.nussa_whatsapp_campaign_recipients (campaign_id, prepared_at);

alter table public.nussa_whatsapp_campaigns enable row level security;
alter table public.nussa_whatsapp_campaign_recipients enable row level security;

drop policy if exists "NUSSA admin manages WA campaigns" on public.nussa_whatsapp_campaigns;
drop policy if exists "NUSSA admin manages WA campaign recipients" on public.nussa_whatsapp_campaign_recipients;

create policy "NUSSA admin manages WA campaigns"
on public.nussa_whatsapp_campaigns for all to authenticated
using ((auth.jwt()->>'email')='fajarkoma@gmail.com')
with check ((auth.jwt()->>'email')='fajarkoma@gmail.com');

create policy "NUSSA admin manages WA campaign recipients"
on public.nussa_whatsapp_campaign_recipients for all to authenticated
using ((auth.jwt()->>'email')='fajarkoma@gmail.com')
with check ((auth.jwt()->>'email')='fajarkoma@gmail.com');

grant select, insert, update, delete on public.nussa_whatsapp_campaigns to authenticated;
grant select, insert, update, delete on public.nussa_whatsapp_campaign_recipients to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('nussa-promo-images', 'nussa-promo-images', true, 5242880, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "NUSSA admin uploads promo images" on storage.objects;
drop policy if exists "NUSSA admin updates promo images" on storage.objects;
drop policy if exists "NUSSA admin deletes promo images" on storage.objects;
drop policy if exists "Public can view NUSSA promo images" on storage.objects;

create policy "NUSSA admin uploads promo images"
on storage.objects for insert to authenticated
with check (bucket_id = 'nussa-promo-images' and (auth.jwt()->>'email')='fajarkoma@gmail.com');

create policy "NUSSA admin updates promo images"
on storage.objects for update to authenticated
using (bucket_id = 'nussa-promo-images' and (auth.jwt()->>'email')='fajarkoma@gmail.com')
with check (bucket_id = 'nussa-promo-images' and (auth.jwt()->>'email')='fajarkoma@gmail.com');

create policy "NUSSA admin deletes promo images"
on storage.objects for delete to authenticated
using (bucket_id = 'nussa-promo-images' and (auth.jwt()->>'email')='fajarkoma@gmail.com');

create policy "Public can view NUSSA promo images"
on storage.objects for select to anon, authenticated
using (bucket_id = 'nussa-promo-images');

commit;
