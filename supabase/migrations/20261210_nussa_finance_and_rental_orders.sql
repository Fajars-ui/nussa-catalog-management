-- NUSSA rental order and cash-basis finance schema.
-- Applied to Supabase project zqahvwqkjtresldynymc on 2026-12-10.
BEGIN;

ALTER TABLE public.nussa_inquiries
  ADD COLUMN IF NOT EXISTS promo_consent boolean,
  ADD COLUMN IF NOT EXISTS promo_consent_at timestamptz;

CREATE SEQUENCE IF NOT EXISTS public.nussa_order_number_seq;
CREATE OR REPLACE FUNCTION public.nussa_generate_order_number()
RETURNS text LANGUAGE sql VOLATILE SET search_path = '' AS $$
  SELECT 'NS-' || to_char((now() AT TIME ZONE 'Asia/Pontianak')::date, 'YYYY') ||
         '-' || lpad(nextval('public.nussa_order_number_seq'::regclass)::text, 6, '0');
$$;

CREATE TABLE IF NOT EXISTS public.nussa_rental_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_number text NOT NULL UNIQUE DEFAULT public.nussa_generate_order_number(),
  customer_id uuid NOT NULL REFERENCES public.nussa_customers(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  order_date date NOT NULL DEFAULT (now() AT TIME ZONE 'Asia/Pontianak')::date,
  event_date date,
  total_amount bigint NOT NULL DEFAULT 0 CHECK (total_amount >= 0),
  status text NOT NULL DEFAULT 'Aktif' CHECK (status IN ('Aktif','Selesai','Batal')),
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS nussa_rental_orders_customer_date_idx ON public.nussa_rental_orders(customer_id,order_date DESC);
CREATE INDEX IF NOT EXISTS nussa_rental_orders_status_date_idx ON public.nussa_rental_orders(status,order_date DESC);

CREATE TABLE IF NOT EXISTS public.nussa_rental_order_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.nussa_rental_orders(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  inquiry_id uuid NOT NULL UNIQUE REFERENCES public.nussa_inquiries(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  item_amount bigint NOT NULL CHECK (item_amount > 0),
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS nussa_rental_order_items_order_idx ON public.nussa_rental_order_items(order_id);

CREATE OR REPLACE FUNCTION public.nussa_validate_order_item_customer()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE v_order_customer uuid; v_inquiry_customer uuid;
BEGIN
  SELECT customer_id INTO v_order_customer FROM public.nussa_rental_orders WHERE id=NEW.order_id;
  SELECT customer_id INTO v_inquiry_customer FROM public.nussa_inquiries WHERE id=NEW.inquiry_id;
  IF v_order_customer IS NULL OR v_inquiry_customer IS NULL THEN RAISE EXCEPTION 'Pesanan atau pengajuan tidak ditemukan.'; END IF;
  IF v_order_customer <> v_inquiry_customer THEN RAISE EXCEPTION 'Pengajuan dan pesanan harus dimiliki pelanggan yang sama.'; END IF;
  RETURN NEW;
END; $$;
DROP TRIGGER IF EXISTS nussa_validate_order_item_customer_trg ON public.nussa_rental_order_items;
CREATE TRIGGER nussa_validate_order_item_customer_trg BEFORE INSERT OR UPDATE OF order_id,inquiry_id
ON public.nussa_rental_order_items FOR EACH ROW EXECUTE FUNCTION public.nussa_validate_order_item_customer();

CREATE OR REPLACE FUNCTION public.nussa_guard_order_total()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF TG_OP='INSERT' THEN NEW.total_amount:=0;
  ELSIF NEW.total_amount IS DISTINCT FROM OLD.total_amount AND pg_trigger_depth()<2 THEN
    RAISE EXCEPTION 'Total pesanan dihitung otomatis dari rincian item.';
  END IF;
  RETURN NEW;
END; $$;
DROP TRIGGER IF EXISTS nussa_guard_order_total_trg ON public.nussa_rental_orders;
CREATE TRIGGER nussa_guard_order_total_trg BEFORE INSERT OR UPDATE OF total_amount
ON public.nussa_rental_orders FOR EACH ROW EXECUTE FUNCTION public.nussa_guard_order_total();

CREATE OR REPLACE FUNCTION public.nussa_recalculate_order_total()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE v_old_order_id uuid; v_new_order_id uuid;
BEGIN
  IF TG_OP IN ('UPDATE','DELETE') THEN v_old_order_id:=OLD.order_id; END IF;
  IF TG_OP IN ('INSERT','UPDATE') THEN v_new_order_id:=NEW.order_id; END IF;
  IF v_old_order_id IS NOT NULL THEN
    UPDATE public.nussa_rental_orders o SET total_amount=COALESCE((SELECT sum(i.item_amount) FROM public.nussa_rental_order_items i WHERE i.order_id=v_old_order_id),0),updated_at=now() WHERE o.id=v_old_order_id;
  END IF;
  IF v_new_order_id IS NOT NULL AND v_new_order_id IS DISTINCT FROM v_old_order_id THEN
    UPDATE public.nussa_rental_orders o SET total_amount=COALESCE((SELECT sum(i.item_amount) FROM public.nussa_rental_order_items i WHERE i.order_id=v_new_order_id),0),updated_at=now() WHERE o.id=v_new_order_id;
  ELSIF v_new_order_id IS NOT NULL AND v_old_order_id IS NULL THEN
    UPDATE public.nussa_rental_orders o SET total_amount=COALESCE((SELECT sum(i.item_amount) FROM public.nussa_rental_order_items i WHERE i.order_id=v_new_order_id),0),updated_at=now() WHERE o.id=v_new_order_id;
  END IF;
  RETURN NULL;
END; $$;
DROP TRIGGER IF EXISTS nussa_recalculate_order_total_trg ON public.nussa_rental_order_items;
CREATE TRIGGER nussa_recalculate_order_total_trg AFTER INSERT OR UPDATE OR DELETE
ON public.nussa_rental_order_items FOR EACH ROW EXECUTE FUNCTION public.nussa_recalculate_order_total();

CREATE TABLE IF NOT EXISTS public.nussa_finance_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  entry_date date NOT NULL DEFAULT (now() AT TIME ZONE 'Asia/Pontianak')::date,
  entry_type text NOT NULL CHECK (entry_type IN ('Pemasukan','Pengeluaran')),
  category text NOT NULL,
  amount bigint NOT NULL CHECK (amount>0),
  order_id uuid REFERENCES public.nussa_rental_orders(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  payment_stage text,
  payment_method text,
  description text NOT NULL,
  reference_number text,
  notes text,
  voided_at timestamptz,
  void_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT nussa_finance_category_stage_check CHECK (
    (entry_type='Pemasukan' AND (
      (category='Pembayaran Sewa' AND payment_stage IN ('DP','Pelunasan','Pembayaran Tambahan') AND order_id IS NOT NULL)
      OR (category='Pendapatan Lainnya' AND payment_stage='Pendapatan Lainnya' AND order_id IS NULL)
    ))
    OR (entry_type='Pengeluaran' AND category IN (
      'Laundry dan Perawatan Kostum','Perbaikan dan Penjahitan','Transportasi dan Pengiriman',
      'Perlengkapan dan Aksesoris','Operasional Kantor','Pemasaran','Gaji atau Honor',
      'Listrik dan Internet','Pengeluaran Lainnya'
    ) AND payment_stage IS NULL AND order_id IS NULL)
  ),
  CONSTRAINT nussa_finance_void_check CHECK (
    (voided_at IS NULL AND void_reason IS NULL)
    OR (voided_at IS NOT NULL AND nullif(btrim(void_reason),'') IS NOT NULL)
  )
);
CREATE INDEX IF NOT EXISTS nussa_finance_entries_date_type_idx ON public.nussa_finance_entries(entry_date DESC,entry_type) WHERE voided_at IS NULL;
CREATE INDEX IF NOT EXISTS nussa_finance_entries_order_idx ON public.nussa_finance_entries(order_id) WHERE order_id IS NOT NULL AND voided_at IS NULL;
CREATE INDEX IF NOT EXISTS nussa_finance_entries_category_date_idx ON public.nussa_finance_entries(category,entry_date DESC) WHERE voided_at IS NULL;

CREATE OR REPLACE FUNCTION public.nussa_set_updated_at()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN NEW.updated_at:=now(); RETURN NEW; END; $$;
DROP TRIGGER IF EXISTS nussa_rental_orders_updated_at_trg ON public.nussa_rental_orders;
CREATE TRIGGER nussa_rental_orders_updated_at_trg BEFORE UPDATE ON public.nussa_rental_orders FOR EACH ROW EXECUTE FUNCTION public.nussa_set_updated_at();
DROP TRIGGER IF EXISTS nussa_rental_order_items_updated_at_trg ON public.nussa_rental_order_items;
CREATE TRIGGER nussa_rental_order_items_updated_at_trg BEFORE UPDATE ON public.nussa_rental_order_items FOR EACH ROW EXECUTE FUNCTION public.nussa_set_updated_at();
DROP TRIGGER IF EXISTS nussa_finance_entries_updated_at_trg ON public.nussa_finance_entries;
CREATE TRIGGER nussa_finance_entries_updated_at_trg BEFORE UPDATE ON public.nussa_finance_entries FOR EACH ROW EXECUTE FUNCTION public.nussa_set_updated_at();

ALTER TABLE public.nussa_rental_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.nussa_rental_order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.nussa_finance_entries ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "NUSSA admin can select rental orders" ON public.nussa_rental_orders;
CREATE POLICY "NUSSA admin can select rental orders" ON public.nussa_rental_orders FOR SELECT TO authenticated USING ((SELECT auth.jwt()->>'email')='fajarkoma@gmail.com');
DROP POLICY IF EXISTS "NUSSA admin can insert rental orders" ON public.nussa_rental_orders;
CREATE POLICY "NUSSA admin can insert rental orders" ON public.nussa_rental_orders FOR INSERT TO authenticated WITH CHECK ((SELECT auth.jwt()->>'email')='fajarkoma@gmail.com');
DROP POLICY IF EXISTS "NUSSA admin can update rental orders" ON public.nussa_rental_orders;
CREATE POLICY "NUSSA admin can update rental orders" ON public.nussa_rental_orders FOR UPDATE TO authenticated USING ((SELECT auth.jwt()->>'email')='fajarkoma@gmail.com') WITH CHECK ((SELECT auth.jwt()->>'email')='fajarkoma@gmail.com');

DROP POLICY IF EXISTS "NUSSA admin can select rental order items" ON public.nussa_rental_order_items;
CREATE POLICY "NUSSA admin can select rental order items" ON public.nussa_rental_order_items FOR SELECT TO authenticated USING ((SELECT auth.jwt()->>'email')='fajarkoma@gmail.com');
DROP POLICY IF EXISTS "NUSSA admin can insert rental order items" ON public.nussa_rental_order_items;
CREATE POLICY "NUSSA admin can insert rental order items" ON public.nussa_rental_order_items FOR INSERT TO authenticated WITH CHECK ((SELECT auth.jwt()->>'email')='fajarkoma@gmail.com');
DROP POLICY IF EXISTS "NUSSA admin can update rental order items" ON public.nussa_rental_order_items;
CREATE POLICY "NUSSA admin can update rental order items" ON public.nussa_rental_order_items FOR UPDATE TO authenticated USING ((SELECT auth.jwt()->>'email')='fajarkoma@gmail.com') WITH CHECK ((SELECT auth.jwt()->>'email')='fajarkoma@gmail.com');

DROP POLICY IF EXISTS "NUSSA admin can select finance entries" ON public.nussa_finance_entries;
CREATE POLICY "NUSSA admin can select finance entries" ON public.nussa_finance_entries FOR SELECT TO authenticated USING ((SELECT auth.jwt()->>'email')='fajarkoma@gmail.com');
DROP POLICY IF EXISTS "NUSSA admin can insert finance entries" ON public.nussa_finance_entries;
CREATE POLICY "NUSSA admin can insert finance entries" ON public.nussa_finance_entries FOR INSERT TO authenticated WITH CHECK ((SELECT auth.jwt()->>'email')='fajarkoma@gmail.com');
DROP POLICY IF EXISTS "NUSSA admin can update finance entries" ON public.nussa_finance_entries;
CREATE POLICY "NUSSA admin can update finance entries" ON public.nussa_finance_entries FOR UPDATE TO authenticated USING ((SELECT auth.jwt()->>'email')='fajarkoma@gmail.com') WITH CHECK ((SELECT auth.jwt()->>'email')='fajarkoma@gmail.com');

REVOKE ALL ON FUNCTION public.nussa_generate_order_number() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.nussa_generate_order_number() TO authenticated,service_role;
REVOKE ALL ON TABLE public.nussa_rental_orders,public.nussa_rental_order_items,public.nussa_finance_entries FROM anon;
GRANT SELECT,INSERT,UPDATE ON TABLE public.nussa_rental_orders,public.nussa_rental_order_items,public.nussa_finance_entries TO authenticated,service_role;
GRANT USAGE,SELECT ON SEQUENCE public.nussa_order_number_seq TO authenticated,service_role;

COMMIT;
