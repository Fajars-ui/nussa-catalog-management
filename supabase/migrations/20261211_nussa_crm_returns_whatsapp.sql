-- NUSSA CRM: return tracking, WhatsApp templates/activity, and atomic inquiry creation.
-- Apply manually in Supabase only after Preview review and explicit approval.
begin;

alter table public.nussa_customers
  add column if not exists promo_consent_revoked_at timestamptz;

alter table public.nussa_inquiries
  add column if not exists promo_consent boolean,
  add column if not exists promo_consent_at timestamptz,
  add column if not exists return_deadline date,
  add column if not exists return_deadline_is_manual boolean not null default false,
  add column if not exists return_deadline_updated_at timestamptz,
  add column if not exists return_deadline_updated_by uuid;

alter table public.nussa_inquiries
  drop constraint if exists nussa_inquiries_status_check;

alter table public.nussa_inquiries
  add constraint nussa_inquiries_status_check
  check (status in ('Pengajuan Baru','Dalam Proses','Menunggu Konfirmasi','Berhasil Sewa','Belum Kembali','Sudah Dikembalikan','Batal'));

update public.nussa_inquiries
set return_deadline = event_date + 2
where event_date is not null and return_deadline is null;

create index if not exists nussa_inquiries_return_deadline_idx
  on public.nussa_inquiries (return_deadline, status);

create table if not exists public.nussa_whatsapp_templates (
  id uuid primary key default gen_random_uuid(),
  template_key text not null unique,
  label text not null,
  category text not null check (category in ('operational','marketing')),
  message text not null,
  is_active boolean not null default true,
  updated_at timestamptz not null default now()
);

create table if not exists public.nussa_whatsapp_activity (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.nussa_customers(id) on delete restrict,
  inquiry_id uuid references public.nussa_inquiries(id) on delete set null,
  template_key text not null,
  content text not null,
  action_state text not null default 'prepared'
    check (action_state in ('prepared','opened','sent')),
  prepared_at timestamptz not null default now(),
  opened_at timestamptz,
  sent_at timestamptz,
  created_by uuid
);

create index if not exists nussa_whatsapp_activity_customer_date_idx
  on public.nussa_whatsapp_activity (customer_id, prepared_at desc);
create index if not exists nussa_whatsapp_activity_inquiry_date_idx
  on public.nussa_whatsapp_activity (inquiry_id, prepared_at desc);

alter table public.nussa_whatsapp_templates enable row level security;
alter table public.nussa_whatsapp_activity enable row level security;

drop policy if exists "NUSSA admin can read WA templates" on public.nussa_whatsapp_templates;
drop policy if exists "NUSSA admin can manage WA templates" on public.nussa_whatsapp_templates;
drop policy if exists "NUSSA admin can read WA activity" on public.nussa_whatsapp_activity;
drop policy if exists "NUSSA admin can insert WA activity" on public.nussa_whatsapp_activity;
drop policy if exists "NUSSA admin can update WA activity" on public.nussa_whatsapp_activity;

create policy "NUSSA admin can read WA templates"
on public.nussa_whatsapp_templates for select to authenticated
using ((auth.jwt()->>'email')='fajarkoma@gmail.com');
create policy "NUSSA admin can manage WA templates"
on public.nussa_whatsapp_templates for all to authenticated
using ((auth.jwt()->>'email')='fajarkoma@gmail.com')
with check ((auth.jwt()->>'email')='fajarkoma@gmail.com');
create policy "NUSSA admin can read WA activity"
on public.nussa_whatsapp_activity for select to authenticated
using ((auth.jwt()->>'email')='fajarkoma@gmail.com');
create policy "NUSSA admin can insert WA activity"
on public.nussa_whatsapp_activity for insert to authenticated
with check ((auth.jwt()->>'email')='fajarkoma@gmail.com');
create policy "NUSSA admin can update WA activity"
on public.nussa_whatsapp_activity for update to authenticated
using ((auth.jwt()->>'email')='fajarkoma@gmail.com')
with check ((auth.jwt()->>'email')='fajarkoma@gmail.com');

grant select,insert,update on public.nussa_whatsapp_templates to authenticated;
grant select,insert,update on public.nussa_whatsapp_activity to authenticated;

insert into public.nussa_whatsapp_templates (template_key,label,category,message) values
('inquiry_new','Pengajuan Baru','operational','Halo {nama}, terima kasih sudah menghubungi NUSSA. Pengajuan {produk} untuk tanggal acara {tanggal_acara} sudah kami terima. Admin kami akan membantu proses selanjutnya.'),
('rental_confirmed','Berhasil Sewa','operational','Halo {nama}, terima kasih telah menyewa kostum di NUSSA. Pesanan {produk} untuk tanggal acara {tanggal_acara} telah kami konfirmasi. Mohon simpan pesan ini sebagai informasi penyewaan.'),
('return_h1','Pengingat Pengembalian H-1','operational','Halo {nama}, kami mengingatkan dengan ramah bahwa kostum {produk} dijadwalkan kembali besok, {deadline}. Terima kasih telah membantu menjaga koleksi NUSSA.'),
('return_today','Pengingat Pengembalian Hari Ini','operational','Halo {nama}, kami mengingatkan bahwa hari ini, {deadline}, adalah jadwal pengembalian kostum {produk}. Terima kasih, kami tunggu kedatangannya.'),
('return_overdue','Pengingat Pengembalian Terlambat','operational','Halo {nama}, kami ingin mengingatkan bahwa kostum {produk} dengan jadwal pengembalian {deadline} belum tercatat kembali. Mohon kabari Admin NUSSA mengenai rencana pengembaliannya. Terima kasih.'),
('returned','Kostum Sudah Dikembalikan','operational','Halo {nama}, terima kasih. Pengembalian kostum {produk} sudah kami catat. Semoga berkenan menggunakan layanan NUSSA kembali pada kesempatan berikutnya.'),
('marketing','Informasi Promo NUSSA','marketing','Halo {nama}! Ada informasi dan promo terbaru dari NUSSA. {pesan_promo} Jika tidak ingin menerima informasi promo lagi, silakan sampaikan kepada Admin kami.')
on conflict (template_key) do nothing;

create or replace function public.nussa_create_inquiries(
  p_full_name text,
  p_whatsapp_number text,
  p_promo_consent boolean,
  p_event_date date,
  p_items jsonb,
  p_notes text default null
) returns jsonb
language plpgsql
set search_path = public
as $$
declare
  v_customer_id uuid;
  v_item jsonb;
  v_inquiry_ids uuid[] := '{}';
  v_inquiry_id uuid;
  v_consent boolean := coalesce(p_promo_consent,false);
begin
  if length(trim(coalesce(p_full_name,''))) < 2 then
    raise exception 'Nama pelanggan tidak valid.';
  end if;
  if p_whatsapp_number !~ '^[0-9]{8,15}$' then
    raise exception 'Nomor WhatsApp tidak valid.';
  end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) < 1 or jsonb_array_length(p_items) > 10 then
    raise exception 'Daftar pengajuan tidak valid.';
  end if;

  insert into public.nussa_customers
    (full_name, whatsapp_number, promo_consent, promo_consent_at, updated_at)
  values
    (trim(p_full_name), p_whatsapp_number, v_consent,
     case when v_consent then now() else null end, now())
  on conflict (whatsapp_number) do update set
    full_name = excluded.full_name,
    promo_consent = case when v_consent then true else nussa_customers.promo_consent end,
    promo_consent_at = case when v_consent then coalesce(nussa_customers.promo_consent_at, now()) else nussa_customers.promo_consent_at end,
    promo_consent_revoked_at = case when v_consent then null else nussa_customers.promo_consent_revoked_at end,
    updated_at = now()
  returning id into v_customer_id;

  for v_item in select value from jsonb_array_elements(p_items)
  loop
    insert into public.nussa_inquiries
      (customer_id, collection_id, product_name, category, size, color,
       package_type, event_date, return_deadline, status, notes,
       promo_consent, promo_consent_at)
    values
      (v_customer_id,
       nullif(v_item->>'collection_id','')::uuid,
       nullif(v_item->>'product_name',''),
       nullif(v_item->>'category',''),
       nullif(v_item->>'size',''),
       nullif(v_item->>'color',''),
       nullif(v_item->>'package_type',''),
       p_event_date,
       case when p_event_date is null then null else p_event_date + 2 end,
       coalesce(nullif(v_item->>'status',''),'Pengajuan Baru'),
       coalesce(nullif(v_item->>'notes',''),p_notes),
       v_consent,
       case when v_consent then now() else null end)
    returning id into v_inquiry_id;
    v_inquiry_ids := array_append(v_inquiry_ids,v_inquiry_id);
  end loop;

  return jsonb_build_object('customer_id',v_customer_id,'inquiry_ids',to_jsonb(v_inquiry_ids));
end;
$$;

grant execute on function public.nussa_create_inquiries(text,text,boolean,date,jsonb,text) to authenticated, service_role;

commit;
