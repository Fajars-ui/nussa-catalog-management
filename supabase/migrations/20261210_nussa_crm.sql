-- CRM Pelanggan NUSSA. Jalankan setelah Preview UI diperiksa dan disetujui.
-- Tidak mengubah tabel katalog yang sudah ada.
create table if not exists public.nussa_customers (
 id uuid primary key default gen_random_uuid(),
 full_name text not null,
 whatsapp_number text not null unique check (whatsapp_number ~ '^[0-9]{8,15}$'),
 promo_consent boolean not null default false,
 promo_consent_at timestamptz,
 notes text,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create table if not exists public.nussa_inquiries (
 id uuid primary key default gen_random_uuid(),
 customer_id uuid not null references public.nussa_customers(id) on delete restrict,
 inquiry_date timestamptz not null default now(),
 collection_id uuid references public.collections(id) on delete set null,
 product_name text,
 category text check (category is null or category in ('Melayu','Dayak','Jawa','Bali','Nusantara Lainnya')),
 size text,
 color text,
 package_type text,
 event_date date,
 status text not null default 'Pengajuan Baru'
  check (status in ('Pengajuan Baru','Dalam Proses','Menunggu Konfirmasi','Berhasil Sewa','Batal')),
 notes text,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create index if not exists nussa_customers_name_idx on public.nussa_customers (lower(full_name));
create index if not exists nussa_inquiries_customer_date_idx on public.nussa_inquiries (customer_id,inquiry_date desc);
create index if not exists nussa_inquiries_status_date_idx on public.nussa_inquiries (status,inquiry_date desc);
alter table public.nussa_customers enable row level security;
alter table public.nussa_inquiries enable row level security;
drop policy if exists "NUSSA admin can read customers" on public.nussa_customers;
drop policy if exists "NUSSA admin can insert customers" on public.nussa_customers;
drop policy if exists "NUSSA admin can update customers" on public.nussa_customers;
drop policy if exists "NUSSA admin can read inquiries" on public.nussa_inquiries;
drop policy if exists "NUSSA admin can insert inquiries" on public.nussa_inquiries;
drop policy if exists "NUSSA admin can update inquiries" on public.nussa_inquiries;
create policy "NUSSA admin can read customers" on public.nussa_customers for select to authenticated using ((auth.jwt()->>'email')='fajarkoma@gmail.com');
create policy "NUSSA admin can insert customers" on public.nussa_customers for insert to authenticated with check ((auth.jwt()->>'email')='fajarkoma@gmail.com');
create policy "NUSSA admin can update customers" on public.nussa_customers for update to authenticated using ((auth.jwt()->>'email')='fajarkoma@gmail.com') with check ((auth.jwt()->>'email')='fajarkoma@gmail.com');
create policy "NUSSA admin can read inquiries" on public.nussa_inquiries for select to authenticated using ((auth.jwt()->>'email')='fajarkoma@gmail.com');
create policy "NUSSA admin can insert inquiries" on public.nussa_inquiries for insert to authenticated with check ((auth.jwt()->>'email')='fajarkoma@gmail.com');
create policy "NUSSA admin can update inquiries" on public.nussa_inquiries for update to authenticated using ((auth.jwt()->>'email')='fajarkoma@gmail.com') with check ((auth.jwt()->>'email')='fajarkoma@gmail.com');
grant select,insert,update on public.nussa_customers to authenticated;
grant select,insert,update on public.nussa_inquiries to authenticated;
