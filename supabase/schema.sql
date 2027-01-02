-- ============================================================
-- Skema Database Aplikasi Kasir
-- Jalankan file ini di Supabase Dashboard > SQL Editor
-- ============================================================

create extension if not exists "pgcrypto";

-- ---------- BRANCHES (cabang toko, siap untuk multi-cabang nanti) ----------
create table if not exists branches (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  address text,
  phone text,
  created_at timestamptz not null default now()
);

-- Toko default untuk instalasi single-branch
insert into branches (id, name)
values ('00000000-0000-0000-0000-000000000001', 'Toko Utama')
on conflict (id) do nothing;

-- ---------- EMPLOYEES (karyawan, terhubung ke auth.users Supabase) ----------
create table if not exists employees (
  id uuid primary key references auth.users(id) on delete cascade,
  branch_id uuid references branches(id) on delete set null,
  full_name text not null,
  email text not null,
  role text not null default 'kasir' check (role in ('owner','admin','kasir')),
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

-- ---------- CATEGORIES (kategori produk) ----------
create table if not exists categories (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  created_at timestamptz not null default now()
);

-- ---------- PRODUCTS ----------
create table if not exists products (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid references branches(id) on delete set null,
  category_id uuid references categories(id) on delete set null,
  name text not null,
  sku text,
  barcode text,
  price numeric(12,2) not null default 0,
  cost_price numeric(12,2) not null default 0,
  stock integer not null default 999999,
  low_stock_threshold integer not null default 5,
  track_stock boolean not null default false,
  has_rice_option boolean not null default false,
  has_drink_option boolean not null default false,
  auto_discount_percent numeric(5,2) not null default 0,
  description text,
  item_type text not null default 'default' check (item_type in ('default','addon','paket')),
  image_url text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_products_category on products(category_id);
create index if not exists idx_products_barcode on products(barcode);

-- ---------- STOCK MOVEMENTS (riwayat perubahan stok) ----------
create table if not exists stock_movements (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references products(id) on delete cascade,
  change integer not null,
  reason text not null check (reason in ('penjualan','restock','penyesuaian','pembatalan')),
  employee_id uuid references employees(id) on delete set null,
  note text,
  created_at timestamptz not null default now()
);

-- ---------- CUSTOMERS (member/pelanggan) ----------
create table if not exists customers (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  phone text,
  email text,
  note text,
  created_at timestamptz not null default now()
);

-- ---------- TRANSACTIONS ----------
create table if not exists transactions (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid references branches(id) on delete set null,
  employee_id uuid references employees(id) on delete set null,
  customer_id uuid references customers(id) on delete set null,
  transaction_number text not null unique,
  subtotal numeric(12,2) not null default 0,
  discount numeric(12,2) not null default 0,
  tax numeric(12,2) not null default 0,
  total numeric(12,2) not null default 0,
  payment_method text not null check (payment_method in ('tunai','qris','gopay','ovo','dana','shopeepay','debit','kredit','transfer','ewallet','ceo')),
  cash_received numeric(12,2),
  change_amount numeric(12,2),
  note text,
  status text not null default 'selesai' check (status in ('selesai','dibatalkan')),
  created_at timestamptz not null default now()
);

create index if not exists idx_transactions_created on transactions(created_at);
create index if not exists idx_transactions_employee on transactions(employee_id);

-- ---------- HELD ORDERS (simpan pesanan sementara sebelum bayar) ----------
create table if not exists held_orders (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid references branches(id) on delete set null,
  employee_id uuid references employees(id) on delete set null,
  label text,
  items jsonb not null,
  discount numeric(12,2) not null default 0,
  note text,
  created_at timestamptz not null default now()
);

-- ---------- TRANSACTION ITEMS ----------
create table if not exists transaction_items (
  id uuid primary key default gen_random_uuid(),
  transaction_id uuid not null references transactions(id) on delete cascade,
  product_id uuid references products(id) on delete set null,
  product_name text not null,
  item_description text,
  price numeric(12,2) not null,
  qty integer not null,
  subtotal numeric(12,2) not null
);

create index if not exists idx_transaction_items_transaction on transaction_items(transaction_id);

-- ---------- STORE SETTINGS (info toko utk struk) ----------
create table if not exists store_settings (
  id int primary key default 1,
  store_name text not null default 'Toko Saya',
  address text,
  phone text,
  receipt_footer text default 'Terima kasih atas kunjungan Anda!',
  tax_percent numeric(5,2) not null default 0,
  constraint single_row check (id = 1)
);

insert into store_settings (id) values (1) on conflict (id) do nothing;

-- Stok cuma dikelola otomatis buat produk dengan track_stock = true.
-- Produk lain (default) stoknya murni manual lewat halaman Produk.
create or replace function fn_apply_stock_on_sale()
returns trigger as $$
begin
  update products set stock = greatest(0, stock - new.qty), updated_at = now()
  where id = new.product_id and track_stock = true;

  if found then
    insert into stock_movements (product_id, change, reason, employee_id)
    select new.product_id, -new.qty, 'penjualan', t.employee_id
    from transactions t where t.id = new.transaction_id;
  end if;

  return new;
end;
$$ language plpgsql security definer;

drop trigger if exists trg_apply_stock_on_sale on transaction_items;
create trigger trg_apply_stock_on_sale
  after insert on transaction_items
  for each row execute function fn_apply_stock_on_sale();

create or replace function fn_restore_stock_on_cancel()
returns trigger as $$
begin
  if new.status = 'dibatalkan' and old.status <> 'dibatalkan' then
    update products p set stock = p.stock + ti.qty, updated_at = now()
    from transaction_items ti
    where ti.transaction_id = new.id and ti.product_id = p.id and p.track_stock = true;

    insert into stock_movements (product_id, change, reason, employee_id)
    select ti.product_id, ti.qty, 'pembatalan', new.employee_id
    from transaction_items ti
    join products p on p.id = ti.product_id
    where ti.transaction_id = new.id and p.track_stock = true;
  end if;
  return new;
end;
$$ language plpgsql security definer;

drop trigger if exists trg_restore_stock_on_cancel on transactions;
create trigger trg_restore_stock_on_cancel
  after update on transactions
  for each row execute function fn_restore_stock_on_cancel();

-- ---------- CASHFLOW (Duit Cash, Duit Belanja, Data Belanja) ----------
create table if not exists cashflow_entries (
  id uuid primary key default gen_random_uuid(),
  pot text not null check (pot in ('cash', 'belanja')),
  amount numeric(12,2) not null,
  source text not null check (
    source in ('penjualan_tunai', 'pembatalan_penjualan', 'pindah_ke_belanja', 'dari_cash', 'suntik_modal', 'pembelian', 'diambil_owner')
  ),
  note text,
  transaction_id uuid references transactions(id) on delete set null,
  employee_id uuid references employees(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists idx_cashflow_entries_pot on cashflow_entries(pot, created_at desc);

-- Tiap transaksi tunai yang selesai otomatis nambah saldo Duit Cash.
create or replace function fn_cashflow_on_cash_sale()
returns trigger as $$
begin
  if new.status = 'selesai' and new.payment_method = 'tunai' then
    insert into cashflow_entries (pot, amount, source, note, transaction_id, employee_id)
    values ('cash', new.total, 'penjualan_tunai', new.transaction_number, new.id, new.employee_id);
  end if;
  return new;
end;
$$ language plpgsql security definer;

drop trigger if exists trg_cashflow_on_cash_sale on transactions;
create trigger trg_cashflow_on_cash_sale
  after insert on transactions
  for each row execute function fn_cashflow_on_cash_sale();

-- Kalau transaksi tunai dibatalkan, saldo Duit Cash yang udah masuk ditarik balik.
create or replace function fn_cashflow_on_cancel()
returns trigger as $$
begin
  if new.status = 'dibatalkan' and old.status <> 'dibatalkan' and new.payment_method = 'tunai' then
    insert into cashflow_entries (pot, amount, source, note, transaction_id, employee_id)
    values ('cash', -new.total, 'pembatalan_penjualan', new.transaction_number, new.id, new.employee_id);
  end if;
  return new;
end;
$$ language plpgsql security definer;

drop trigger if exists trg_cashflow_on_cancel on transactions;
create trigger trg_cashflow_on_cancel
  after update on transactions
  for each row execute function fn_cashflow_on_cancel();

-- ============================================================
-- ROW LEVEL SECURITY
-- ============================================================
alter table branches enable row level security;
alter table employees enable row level security;
alter table categories enable row level security;
alter table products enable row level security;
alter table stock_movements enable row level security;
alter table transactions enable row level security;
alter table transaction_items enable row level security;
alter table store_settings enable row level security;
alter table customers enable row level security;
alter table held_orders enable row level security;
alter table cashflow_entries enable row level security;

-- Helper: cek apakah user login adalah employee aktif
create or replace function is_active_employee()
returns boolean as $$
  select exists (
    select 1 from employees where id = auth.uid() and is_active = true
  );
$$ language sql security definer stable;

-- Helper: cek apakah user login owner/admin
create or replace function is_admin_or_owner()
returns boolean as $$
  select exists (
    select 1 from employees where id = auth.uid() and is_active = true and role in ('owner','admin')
  );
$$ language sql security definer stable;

-- branches: semua karyawan aktif boleh baca, hanya owner/admin boleh ubah
create policy "branches_select" on branches for select using (is_active_employee());
create policy "branches_write" on branches for all using (is_admin_or_owner()) with check (is_admin_or_owner());

-- employees: karyawan boleh lihat data diri sendiri & rekan kerja, hanya owner/admin boleh ubah data karyawan
create policy "employees_select" on employees for select using (is_active_employee());
create policy "employees_insert" on employees for insert with check (is_admin_or_owner());
create policy "employees_update" on employees for update using (is_admin_or_owner());
create policy "employees_delete" on employees for delete using (is_admin_or_owner());

-- categories & products: semua karyawan aktif boleh baca & kelola
create policy "categories_all" on categories for all using (is_active_employee()) with check (is_active_employee());
create policy "products_all" on products for all using (is_active_employee()) with check (is_active_employee());
create policy "stock_movements_all" on stock_movements for all using (is_active_employee()) with check (is_active_employee());

-- transactions & items: semua karyawan aktif boleh buat & lihat
create policy "transactions_select" on transactions for select using (is_active_employee());
create policy "transactions_insert" on transactions for insert with check (is_active_employee());
create policy "transactions_update" on transactions for update using (is_admin_or_owner());

create policy "transaction_items_select" on transaction_items for select using (is_active_employee());
create policy "transaction_items_insert" on transaction_items for insert with check (is_active_employee());

-- store_settings: semua karyawan boleh baca, hanya owner/admin boleh ubah
create policy "store_settings_select" on store_settings for select using (is_active_employee());
create policy "store_settings_write" on store_settings for update using (is_admin_or_owner());

-- customers & held_orders: semua karyawan aktif boleh kelola
create policy "customers_all" on customers for all using (is_active_employee()) with check (is_active_employee());
create policy "held_orders_all" on held_orders for all using (is_active_employee()) with check (is_active_employee());

-- cashflow_entries: cuma owner/admin yang boleh lihat & kelola
create policy "cashflow_entries_select" on cashflow_entries for select using (is_active_employee());
create policy "cashflow_entries_insert" on cashflow_entries for insert with check (is_active_employee());
create policy "cashflow_entries_delete" on cashflow_entries for delete using (is_admin_or_owner());

-- ============================================================
-- Menu Stok Minuman: stok khusus Aqua & Pucuk
-- - Stok terpisah total dari stok produk (tabel sendiri)
-- - Otomatis berkurang tiap ada penjualan Aqua/Pucuk (termasuk minuman
--   gratis Full Paket), balik lagi kalau transaksinya dibatalkan
-- - Cek harian Opening & Closing: hitung fisik, dicatat selisihnya
-- Jalankan file ini SEKALI di Supabase Dashboard > SQL Editor
-- ============================================================

-- ---------- Stok saat ini ----------
create table if not exists stok_minuman (
  item text primary key check (item in ('aqua', 'pucuk')),
  name text not null,
  stock integer not null default 0,
  updated_at timestamptz not null default now()
);

insert into stok_minuman (item, name) values ('aqua', 'Aqua'), ('pucuk', 'Pucuk')
on conflict (item) do nothing;

-- ---------- Riwayat keluar-masuk stok ----------
create table if not exists stok_minuman_mutasi (
  id uuid primary key default gen_random_uuid(),
  item text not null references stok_minuman(item),
  change integer not null,
  stock_after integer not null,
  reason text not null check (reason in ('penjualan', 'pembatalan', 'restock', 'opening', 'closing', 'koreksi')),
  transaction_id uuid references transactions(id) on delete set null,
  employee_id uuid references employees(id) on delete set null,
  note text,
  created_at timestamptz not null default now()
);

create index if not exists idx_stok_minuman_mutasi_created on stok_minuman_mutasi(created_at desc);
create index if not exists idx_stok_minuman_mutasi_trx on stok_minuman_mutasi(transaction_id);

-- ---------- Cek harian Opening / Closing ----------
create table if not exists stok_minuman_cek (
  id uuid primary key default gen_random_uuid(),
  check_date date not null,
  check_type text not null check (check_type in ('opening', 'closing')),
  item text not null references stok_minuman(item),
  system_stock integer not null,
  physical_stock integer not null,
  difference integer not null,
  employee_id uuid references employees(id) on delete set null,
  note text,
  created_at timestamptz not null default now()
);

create index if not exists idx_stok_minuman_cek_date on stok_minuman_cek(check_date desc, created_at desc);

-- ---------- Helper: baris transaksi ini Aqua / Pucuk / bukan? ----------
-- Dicocokkan dari nama barang. Produk paket (yang punya minuman gratis)
-- gak dihitung, yang dihitung baris minuman gratisnya sendiri.
create or replace function fn_stok_minuman_item(p_product_id uuid, p_product_name text)
returns text as $$
declare
  v_name text := lower(coalesce(p_product_name, ''));
  v_is_paket boolean := false;
begin
  if p_product_id is not null then
    select (item_type = 'paket' or has_drink_option) into v_is_paket
    from products where id = p_product_id;
  end if;

  if coalesce(v_is_paket, false) then
    return null;
  end if;

  if v_name like '%aqua%' then
    return 'aqua';
  elsif v_name like '%pucuk%' then
    return 'pucuk';
  end if;
  return null;
end;
$$ language plpgsql stable security definer set search_path = public;

-- ---------- Trigger: kurangi stok otomatis saat terjual ----------
create or replace function fn_stok_minuman_on_sale()
returns trigger as $$
declare
  v_item text;
  v_stock integer;
  v_employee uuid;
begin
  v_item := fn_stok_minuman_item(new.product_id, new.product_name);
  if v_item is null or new.qty <= 0 then
    return new;
  end if;

  update stok_minuman set stock = stock - new.qty, updated_at = now()
  where item = v_item
  returning stock into v_stock;

  select employee_id into v_employee from transactions where id = new.transaction_id;

  insert into stok_minuman_mutasi (item, change, stock_after, reason, transaction_id, employee_id)
  values (v_item, -new.qty, v_stock, 'penjualan', new.transaction_id, v_employee);

  return new;
end;
$$ language plpgsql security definer set search_path = public;

drop trigger if exists trg_stok_minuman_on_sale on transaction_items;
create trigger trg_stok_minuman_on_sale
  after insert on transaction_items
  for each row execute function fn_stok_minuman_on_sale();

-- ---------- Trigger: balikin stok kalau transaksi dibatalkan ----------
create or replace function fn_stok_minuman_on_cancel()
returns trigger as $$
declare
  r record;
  v_stock integer;
begin
  if new.status = 'dibatalkan' and old.status <> 'dibatalkan' then
    for r in
      select item, -sum(change)::integer as qty
      from stok_minuman_mutasi
      where transaction_id = new.id and reason = 'penjualan'
      group by item
    loop
      update stok_minuman set stock = stock + r.qty, updated_at = now()
      where item = r.item
      returning stock into v_stock;

      insert into stok_minuman_mutasi (item, change, stock_after, reason, transaction_id, employee_id, note)
      values (r.item, r.qty, v_stock, 'pembatalan', new.id, auth.uid(), new.transaction_number);
    end loop;
  end if;
  return new;
end;
$$ language plpgsql security definer set search_path = public;

drop trigger if exists trg_stok_minuman_on_cancel on transactions;
create trigger trg_stok_minuman_on_cancel
  after update on transactions
  for each row execute function fn_stok_minuman_on_cancel();

-- ---------- RPC: tambah stok (barang datang) ----------
create or replace function stok_minuman_restock(p_item text, p_qty integer, p_note text default null)
returns void as $$
declare
  v_stock integer;
begin
  if not is_active_employee() then
    raise exception 'Tidak punya akses';
  end if;
  if p_qty is null or p_qty <= 0 then
    raise exception 'Jumlah harus lebih dari 0';
  end if;

  update stok_minuman set stock = stock + p_qty, updated_at = now()
  where item = p_item
  returning stock into v_stock;

  if not found then
    raise exception 'Barang tidak dikenal';
  end if;

  insert into stok_minuman_mutasi (item, change, stock_after, reason, employee_id, note)
  values (p_item, p_qty, v_stock, 'restock', auth.uid(), nullif(trim(p_note), ''));
end;
$$ language plpgsql security definer set search_path = public;

-- ---------- RPC: cek harian Opening / Closing ----------
-- Nyimpen hasil hitung fisik + selisihnya terhadap stok sistem, lalu stok
-- sistem disamain ke hitungan fisik biar periode berikutnya mulai bersih.
create or replace function stok_minuman_cek_harian(
  p_type text,
  p_aqua integer,
  p_pucuk integer,
  p_note text default null
)
returns void as $$
declare
  v_date date := (now() at time zone 'Asia/Jakarta')::date;
  v_note text := nullif(trim(p_note), '');
  r record;
  v_physical integer;
begin
  if not is_active_employee() then
    raise exception 'Tidak punya akses';
  end if;
  if p_type not in ('opening', 'closing') then
    raise exception 'Tipe cek tidak valid';
  end if;
  if p_aqua is null or p_pucuk is null or p_aqua < 0 or p_pucuk < 0 then
    raise exception 'Jumlah fisik harus diisi (minimal 0)';
  end if;

  for r in select item, stock from stok_minuman for update loop
    v_physical := case r.item when 'aqua' then p_aqua else p_pucuk end;

    insert into stok_minuman_cek (check_date, check_type, item, system_stock, physical_stock, difference, employee_id, note)
    values (v_date, p_type, r.item, r.stock, v_physical, v_physical - r.stock, auth.uid(), v_note);

    if v_physical <> r.stock then
      update stok_minuman set stock = v_physical, updated_at = now() where item = r.item;

      insert into stok_minuman_mutasi (item, change, stock_after, reason, employee_id, note)
      values (r.item, v_physical - r.stock, v_physical, p_type, auth.uid(), v_note);
    end if;
  end loop;
end;
$$ language plpgsql security definer set search_path = public;

-- ---------- RPC: koreksi stok manual (khusus Owner/Admin) ----------
create or replace function stok_minuman_koreksi(p_item text, p_stock integer, p_note text default null)
returns void as $$
declare
  v_old integer;
begin
  if not is_admin_or_owner() then
    raise exception 'Cuma Owner/Admin yang boleh koreksi stok';
  end if;
  if p_stock is null or p_stock < 0 then
    raise exception 'Stok minimal 0';
  end if;

  select stock into v_old from stok_minuman where item = p_item for update;
  if not found then
    raise exception 'Barang tidak dikenal';
  end if;
  if v_old = p_stock then
    return;
  end if;

  update stok_minuman set stock = p_stock, updated_at = now() where item = p_item;

  insert into stok_minuman_mutasi (item, change, stock_after, reason, employee_id, note)
  values (p_item, p_stock - v_old, p_stock, 'koreksi', auth.uid(), nullif(trim(p_note), ''));
end;
$$ language plpgsql security definer set search_path = public;

-- ---------- Keamanan ----------
-- Semua karyawan aktif boleh LIHAT. Ngubah data cuma lewat fungsi di atas
-- (gak ada policy insert/update/delete), jadi riwayat gak bisa diutak-atik.
alter table stok_minuman enable row level security;
alter table stok_minuman_mutasi enable row level security;
alter table stok_minuman_cek enable row level security;

drop policy if exists "stok_minuman_select" on stok_minuman;
drop policy if exists "stok_minuman_mutasi_select" on stok_minuman_mutasi;
drop policy if exists "stok_minuman_cek_select" on stok_minuman_cek;

create policy "stok_minuman_select" on stok_minuman for select using (is_active_employee());
create policy "stok_minuman_mutasi_select" on stok_minuman_mutasi for select using (is_active_employee());
create policy "stok_minuman_cek_select" on stok_minuman_cek for select using (is_active_employee());

revoke all on function stok_minuman_restock(text, integer, text) from public, anon;
revoke all on function stok_minuman_cek_harian(text, integer, integer, text) from public, anon;
revoke all on function stok_minuman_koreksi(text, integer, text) from public, anon;
grant execute on function stok_minuman_restock(text, integer, text) to authenticated;
grant execute on function stok_minuman_cek_harian(text, integer, integer, text) to authenticated;
grant execute on function stok_minuman_koreksi(text, integer, text) to authenticated;


-- ============================================================
-- Stok Minuman: Kasir cuma setor angka, gak bisa lihat stok/selisih
-- - Angka stok, selisih & riwayat detail cuma bisa dibaca Owner/Admin
-- - Kasir cuma dapat info "Sesuai" / "Tidak sesuai"
-- - Kasir cuma bisa isi Opening & Closing SEKALI per hari, gak bisa diganti
-- Jalankan SETELAH migration_015_stok_minuman.sql
-- ============================================================

-- 1) Data detail cuma buat Owner/Admin
drop policy if exists "stok_minuman_select" on stok_minuman;
drop policy if exists "stok_minuman_mutasi_select" on stok_minuman_mutasi;
drop policy if exists "stok_minuman_cek_select" on stok_minuman_cek;

create policy "stok_minuman_select" on stok_minuman for select using (is_admin_or_owner());
create policy "stok_minuman_mutasi_select" on stok_minuman_mutasi for select using (is_admin_or_owner());
create policy "stok_minuman_cek_select" on stok_minuman_cek for select using (is_admin_or_owner());

-- 2) Cek harian: balikin true/false (sesuai atau gak), dan kasir cuma boleh
--    sekali per jenis cek per hari. Owner/Admin boleh cek ulang.
drop function if exists stok_minuman_cek_harian(text, integer, integer, text);

create function stok_minuman_cek_harian(
  p_type text,
  p_aqua integer,
  p_pucuk integer,
  p_note text default null
)
returns boolean as $$
declare
  v_date date := (now() at time zone 'Asia/Jakarta')::date;
  v_note text := nullif(trim(p_note), '');
  v_match boolean := true;
  r record;
  v_physical integer;
begin
  if not is_active_employee() then
    raise exception 'Tidak punya akses';
  end if;
  if p_type not in ('opening', 'closing') then
    raise exception 'Tipe cek tidak valid';
  end if;
  if p_aqua is null or p_pucuk is null or p_aqua < 0 or p_pucuk < 0 then
    raise exception 'Jumlah fisik harus diisi (minimal 0)';
  end if;

  -- Kunci dulu biar 2 HP yang nyimpen barengan gak lolos dua-duanya.
  perform 1 from stok_minuman for update;

  if not is_admin_or_owner() and exists (
    select 1 from stok_minuman_cek where check_date = v_date and check_type = p_type
  ) then
    raise exception '% hari ini sudah diisi dan tidak bisa diganti',
      case p_type when 'opening' then 'Opening' else 'Closing' end;
  end if;

  for r in select item, stock from stok_minuman loop
    v_physical := case r.item when 'aqua' then p_aqua else p_pucuk end;

    insert into stok_minuman_cek (check_date, check_type, item, system_stock, physical_stock, difference, employee_id, note)
    values (v_date, p_type, r.item, r.stock, v_physical, v_physical - r.stock, auth.uid(), v_note);

    if v_physical <> r.stock then
      v_match := false;
      update stok_minuman set stock = v_physical, updated_at = now() where item = r.item;

      insert into stok_minuman_mutasi (item, change, stock_after, reason, employee_id, note)
      values (r.item, v_physical - r.stock, v_physical, p_type, auth.uid(), v_note);
    end if;
  end loop;

  return v_match;
end;
$$ language plpgsql security definer set search_path = public;

revoke all on function stok_minuman_cek_harian(text, integer, integer, text) from public, anon;
grant execute on function stok_minuman_cek_harian(text, integer, integer, text) to authenticated;

-- 3) Status cek buat Kasir: cuma sudah/belum + sesuai/tidak, tanpa angka.
create or replace function stok_minuman_status_cek(p_from date, p_to date)
returns table (
  check_date date,
  check_type text,
  created_at timestamptz,
  employee_name text,
  sesuai boolean
) as $$
  select c.check_date, c.check_type, c.created_at, e.full_name, bool_and(c.difference = 0)
  from stok_minuman_cek c
  left join employees e on e.id = c.employee_id
  where is_active_employee() and c.check_date between p_from and p_to
  group by c.check_date, c.check_type, c.created_at, e.full_name
  order by c.created_at desc;
$$ language sql stable security definer set search_path = public;

revoke all on function stok_minuman_status_cek(date, date) from public, anon;
grant execute on function stok_minuman_status_cek(date, date) to authenticated;

-- ============================================================
-- Stok Minuman: setoran Opening/Closing karyawan TIDAK mengubah stok sistem
-- - Stok sistem cuma berubah karena: penjualan, stok masuk, koreksi Owner/Admin
-- - Opening/Closing cuma dicocokkan: dicatat angka setoran + selisihnya
-- - Selisih jadi numpuk (gak di-reset), jadi kelihatan total yang hilang
--   sampai Owner/Admin sendiri yang menyamakan lewat Koreksi Stok
-- Jalankan SETELAH migration_016_stok_minuman_kasir_buta.sql
-- (Angka stok sekarang gak diubah sama sekali.)
-- ============================================================

create or replace function stok_minuman_cek_harian(
  p_type text,
  p_aqua integer,
  p_pucuk integer,
  p_note text default null
)
returns boolean as $$
declare
  v_date date := (now() at time zone 'Asia/Jakarta')::date;
  v_note text := nullif(trim(p_note), '');
  v_match boolean := true;
  r record;
  v_physical integer;
begin
  if not is_active_employee() then
    raise exception 'Tidak punya akses';
  end if;
  if p_type not in ('opening', 'closing') then
    raise exception 'Tipe cek tidak valid';
  end if;
  if p_aqua is null or p_pucuk is null or p_aqua < 0 or p_pucuk < 0 then
    raise exception 'Jumlah fisik harus diisi (minimal 0)';
  end if;

  -- Kunci dulu biar 2 HP yang nyimpen barengan gak lolos dua-duanya.
  perform 1 from stok_minuman for update;

  if not is_admin_or_owner() and exists (
    select 1 from stok_minuman_cek where check_date = v_date and check_type = p_type
  ) then
    raise exception '% hari ini sudah diisi dan tidak bisa diganti',
      case p_type when 'opening' then 'Opening' else 'Closing' end;
  end if;

  -- Cuma dicatat & dibandingkan. Stok sistem GAK diubah.
  for r in select item, stock from stok_minuman loop
    v_physical := case r.item when 'aqua' then p_aqua else p_pucuk end;

    insert into stok_minuman_cek (check_date, check_type, item, system_stock, physical_stock, difference, employee_id, note)
    values (v_date, p_type, r.item, r.stock, v_physical, v_physical - r.stock, auth.uid(), v_note);

    if v_physical <> r.stock then
      v_match := false;
    end if;
  end loop;

  return v_match;
end;
$$ language plpgsql security definer set search_path = public;

revoke all on function stok_minuman_cek_harian(text, integer, integer, text) from public, anon;
grant execute on function stok_minuman_cek_harian(text, integer, integer, text) to authenticated;

-- ============================================================
-- Menu O-Aqua & O-Pucuk (harga 0, buat data doang)
-- - Tampil di Kasir kategori Minuman, harga Rp 0
-- - Tetap motong stok di menu Stok Minuman (namanya mengandung aqua/pucuk)
-- - Transaksi Rp 0 gak dicatat ke Cashflow (biar gak ada baris "+Rp 0")
-- Jalankan di Supabase SQL Editor
-- ============================================================

-- 1) Produk O-Aqua & O-Pucuk (aktifin lagi kalau udah pernah ada)
update products
set is_active = true,
    price = 0,
    category_id = (select id from categories where name ilike 'minuman' order by created_at limit 1),
    updated_at = now()
where lower(trim(name)) in ('o-aqua', 'o-pucuk');

insert into products (name, price, category_id, item_type, is_active)
select v.name, 0,
       (select id from categories where name ilike 'minuman' order by created_at limit 1),
       'default', true
from (values ('O-Aqua'), ('O-Pucuk')) as v(name)
where not exists (select 1 from products p where lower(trim(p.name)) = lower(v.name));

-- 2) Cashflow: lewati transaksi yang totalnya 0
create or replace function fn_cashflow_on_cash_sale()
returns trigger as $$
begin
  if new.status = 'selesai' and new.payment_method = 'tunai' and new.total > 0 then
    insert into cashflow_entries (pot, amount, source, note, transaction_id, employee_id)
    values ('cash', new.total, 'penjualan_tunai', new.transaction_number, new.id, new.employee_id);
  end if;
  return new;
end;
$$ language plpgsql security definer;

create or replace function fn_cashflow_on_cancel()
returns trigger as $$
begin
  if new.status = 'dibatalkan' and old.status <> 'dibatalkan' and new.payment_method = 'tunai' and new.total > 0 then
    insert into cashflow_entries (pot, amount, source, note, transaction_id, employee_id)
    values ('cash', -new.total, 'pembatalan_penjualan', new.transaction_number, new.id, new.employee_id);
  end if;
  return new;
end;
$$ language plpgsql security definer;

-- Cek hasil
select p.name, p.price, p.is_active, c.name as kategori
from products p left join categories c on c.id = p.category_id
where p.name ilike 'o-%';

-- ============================================================
-- Menu Analisa (Owner/Admin): ringkasan, tren, menu terlaris, jam ramai,
-- metode bayar - dibandingkan otomatis dengan periode sebelumnya.
-- Semua dihitung di database biar tetap cepat walau datanya setahun.
-- Jalankan di Supabase SQL Editor.
-- ============================================================

-- Mempercepat ambil item per transaksi (kalau belum ada)
create index if not exists idx_transaction_items_transaction on transaction_items(transaction_id);
create index if not exists idx_transactions_status_created on transactions(status, created_at);

create or replace function analisa_bisnis(p_from date, p_to date, p_grain text default 'day')
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_tz constant text := 'Asia/Jakarta';
  v_grain text := case when p_grain in ('day', 'week', 'month') then p_grain else 'day' end;
  v_days int;
  v_from_ts timestamptz;
  v_to_ts timestamptz;
  v_prev_from date;
  v_prev_from_ts timestamptz;
  v_result jsonb;
begin
  if not is_admin_or_owner() then
    raise exception 'Cuma Owner/Admin yang bisa lihat Analisa';
  end if;
  if p_from is null or p_to is null or p_to < p_from then
    raise exception 'Rentang tanggal tidak valid';
  end if;
  if p_to - p_from > 800 then
    raise exception 'Rentang maksimal sekitar 2 tahun';
  end if;

  -- Periode pembanding = jumlah hari yang sama, tepat sebelum p_from.
  v_days := p_to - p_from + 1;
  v_prev_from := p_from - v_days;
  v_from_ts := p_from::timestamp at time zone v_tz;
  v_to_ts := (p_to + 1)::timestamp at time zone v_tz;
  v_prev_from_ts := v_prev_from::timestamp at time zone v_tz;

  with trx as (
    select t.id, t.total, t.discount, t.payment_method, t.customer_id,
           (t.created_at at time zone v_tz) as lt,
           (t.created_at >= v_from_ts) as cur
    from transactions t
    where t.status = 'selesai'
      and t.created_at >= v_prev_from_ts
      and t.created_at < v_to_ts
  ),
  items as (
    select ti.product_id, ti.product_name, ti.price, ti.qty, ti.subtotal, ti.transaction_id, trx.cur
    from transaction_items ti
    join trx on trx.id = ti.transaction_id
  ),
  ringkas as (
    select cur,
           coalesce(sum(total), 0) as omzet,
           count(*) as transaksi,
           coalesce(sum(discount), 0) as diskon,
           count(customer_id) as transaksi_member
    from trx group by cur
  ),
  item_ringkas as (
    select cur, coalesce(sum(qty), 0) as item
    from items where price > 0 group by cur
  ),
  produk as (
    select coalesce(i.product_id::text, lower(trim(i.product_name))) as k,
           coalesce(max(p.name), max(i.product_name)) as nama,
           max(c.name) as kategori,
           coalesce(sum(i.qty) filter (where i.cur), 0) as qty,
           coalesce(sum(i.subtotal) filter (where i.cur), 0) as omzet,
           coalesce(sum(i.qty) filter (where not i.cur), 0) as qty_prev,
           coalesce(sum(i.subtotal) filter (where not i.cur), 0) as omzet_prev
    from items i
    left join products p on p.id = i.product_id
    left join categories c on c.id = p.category_id
    where i.price > 0
    group by 1
  ),
  terjual as (
    select distinct product_id from items where cur and product_id is not null
  )
  select jsonb_build_object(
    'periode', jsonb_build_object('from', p_from, 'to', p_to, 'prev_from', v_prev_from, 'prev_to', p_from - 1, 'grain', v_grain),
    'ringkasan', jsonb_build_object(
      'omzet', coalesce((select omzet from ringkas where cur), 0),
      'transaksi', coalesce((select transaksi from ringkas where cur), 0),
      'diskon', coalesce((select diskon from ringkas where cur), 0),
      'transaksi_member', coalesce((select transaksi_member from ringkas where cur), 0),
      'item', coalesce((select item from item_ringkas where cur), 0)
    ),
    'ringkasan_prev', jsonb_build_object(
      'omzet', coalesce((select omzet from ringkas where not cur), 0),
      'transaksi', coalesce((select transaksi from ringkas where not cur), 0),
      'diskon', coalesce((select diskon from ringkas where not cur), 0),
      'transaksi_member', coalesce((select transaksi_member from ringkas where not cur), 0),
      'item', coalesce((select item from item_ringkas where not cur), 0)
    ),
    'seri', coalesce((
      select jsonb_agg(jsonb_build_object('periode', b::date, 'omzet', coalesce(s.omzet, 0), 'transaksi', coalesce(s.n, 0)) order by b)
      from generate_series(
        date_trunc(v_grain, p_from::timestamp),
        date_trunc(v_grain, p_to::timestamp),
        ('1 ' || v_grain)::interval
      ) as b
      left join (
        select date_trunc(v_grain, lt) as k, sum(total) as omzet, count(*) as n
        from trx where cur group by 1
      ) s on s.k = b
    ), '[]'::jsonb),
    'jam', coalesce((
      select jsonb_agg(jsonb_build_object('hari', d, 'jam', h, 'omzet', omzet, 'transaksi', n))
      from (
        select extract(isodow from lt)::int as d, extract(hour from lt)::int as h, sum(total) as omzet, count(*) as n
        from trx where cur group by 1, 2
      ) x
    ), '[]'::jsonb),
    'pembayaran', coalesce((
      select jsonb_agg(jsonb_build_object('metode', payment_method, 'omzet', omzet, 'transaksi', n) order by omzet desc)
      from (
        select payment_method, sum(total) as omzet, count(*) as n
        from trx where cur group by 1
      ) x
    ), '[]'::jsonb),
    'produk', coalesce((
      select jsonb_agg(jsonb_build_object(
        'nama', nama, 'kategori', kategori,
        'qty', qty, 'omzet', omzet, 'qty_prev', qty_prev, 'omzet_prev', omzet_prev
      ) order by omzet desc, qty desc)
      from produk
    ), '[]'::jsonb),
    'tidak_terjual', coalesce((
      select jsonb_agg(jsonb_build_object('nama', p.name, 'kategori', c.name, 'harga', p.price) order by c.name nulls last, p.name)
      from products p
      left join categories c on c.id = p.category_id
      where p.is_active and p.price > 0 and p.id not in (select product_id from terjual)
    ), '[]'::jsonb)
  ) into v_result;

  return v_result;
end;
$$;

revoke all on function analisa_bisnis(date, date, text) from public, anon;
grant execute on function analisa_bisnis(date, date, text) to authenticated;

-- ============================================================
-- Menu Moyu + rapihin menu Naslur
--  - Kategori punya grup (brand): 'naslur' atau 'moyu'
--  - Kategori Moyu: Donat, Dessert, Kopi, Non Kopi
--  - Kopi Okki diganti nama jadi menu Moyu (riwayat penjualan tetap nyambung)
--  - Naslur: kategori "Add On" (lauk, nasi, telur crispy, kerupuk),
--    Snack -> "Cemilan" (Risol Ayam Pedes, Cireng, Tahu Crispy)
--  - Analisa bisa difilter per grup (Naslur / Moyu)
-- Tidak ada menu yang dihapus. Aman dijalankan ulang.
-- Jalankan di Supabase SQL Editor.
-- ============================================================

-- 1) Grup di kategori
alter table categories add column if not exists brand text not null default 'naslur';
do $$ begin
  alter table categories add constraint categories_brand_check check (brand in ('naslur', 'moyu'));
exception when duplicate_object then null;
end $$;

-- Helper sementara: ambil / bikin kategori
create or replace function pg_temp.kategori(p_name text, p_brand text) returns uuid
language plpgsql as $$
declare v_id uuid;
begin
  select id into v_id from categories where lower(trim(name)) = lower(p_name) order by created_at limit 1;
  if v_id is null then
    insert into categories (name, brand) values (p_name, p_brand) returning id into v_id;
  else
    update categories set brand = p_brand where id = v_id;
  end if;
  return v_id;
end $$;

-- Helper sementara: update produk kalau sudah ada (nama lama / nama baru), kalau belum ada bikin baru
create or replace function pg_temp.menu(p_old text[], p_name text, p_price numeric, p_cat uuid, p_type text)
returns void language plpgsql as $$
declare v_id uuid;
begin
  select id into v_id from products
  where lower(trim(name)) = lower(p_name)
  order by is_active desc, created_at limit 1;
  if v_id is null and p_old is not null then
    select id into v_id from products
    where lower(trim(name)) = any (select lower(x) from unnest(p_old) x)
    order by is_active desc, created_at limit 1;
  end if;

  if v_id is null then
    insert into products (name, price, category_id, item_type, is_active)
    values (p_name, p_price, p_cat, p_type, true);
  else
    update products
    set name = p_name, price = p_price, category_id = p_cat, item_type = p_type,
        is_active = true, updated_at = now()
    where id = v_id;
  end if;
end $$;

-- Helper sementara: pindah kategori tanpa ubah nama / harga
create or replace function pg_temp.pindah(p_name text, p_cat uuid, p_type text) returns void
language plpgsql as $$
begin
  update products set category_id = p_cat, item_type = coalesce(p_type, item_type), updated_at = now()
  where lower(trim(name)) = lower(p_name);
end $$;

do $$
declare
  c_donat uuid := pg_temp.kategori('Donat', 'moyu');
  c_dessert uuid := pg_temp.kategori('Dessert', 'moyu');
  c_kopi uuid := pg_temp.kategori('Kopi', 'moyu');
  c_nonkopi uuid := pg_temp.kategori('Non Kopi', 'moyu');
  c_addon uuid;
  c_cemilan uuid;
begin
  -- ---------- MOYU ----------
  -- Donat
  perform pg_temp.menu(null, 'Donat White Sugar', 13000, c_donat, 'default');
  perform pg_temp.menu(null, 'Donat Meses', 13000, c_donat, 'default');
  perform pg_temp.menu(null, 'Donat Choco Kacang', 13000, c_donat, 'default');
  perform pg_temp.menu(null, 'Donat Oreo', 13000, c_donat, 'default');
  perform pg_temp.menu(null, 'Donat Tiramisu', 13000, c_donat, 'default');
  perform pg_temp.menu(null, 'Donat Creme Brulee', 13000, c_donat, 'default');
  -- Donat 15K (Nutella, Biscoff, Ovomaltine) gak dijual: disembunyiin dari Kasir, riwayat penjualan tetap aman
  update products set is_active = false, updated_at = now()
  where lower(trim(name)) in ('donat nutella', 'donat biscoff', 'donat ovomaltine');
  perform pg_temp.menu(null, 'Donat Green Tea', 13000, c_donat, 'default');
  perform pg_temp.menu(null, 'Donat Ube', 13000, c_donat, 'default');
  perform pg_temp.menu(null, 'Donat Caramel', 13000, c_donat, 'default');

  -- Dessert
  perform pg_temp.menu(null, 'Tang Yuan Black Sesame', 28000, c_dessert, 'default');
  perform pg_temp.menu(null, 'Tang Yuan Nutella Biscuits', 28000, c_dessert, 'default');
  perform pg_temp.menu(null, 'Tang Yuan Lotus Biscoff', 28000, c_dessert, 'default');
  perform pg_temp.menu(null, 'Tang Yuan Oreo Cookies & Cream', 28000, c_dessert, 'default');
  perform pg_temp.menu(null, 'Taiwanese Dessert', 30000, c_dessert, 'default');

  -- Keterangan sesuai menu Moyu (ikut tampil di kartu menu & struk)
  update products set description = 'Kuah cream milk tea', updated_at = now()
  where name like 'Tang Yuan %' and category_id = c_dessert;
  update products set description = 'QQ ball, popping boba, oolong jelly, cincau, mango pudding', updated_at = now()
  where name = 'Taiwanese Dessert' and category_id = c_dessert;

  -- Kopi (Okki diganti nama)
  perform pg_temp.menu(array['Okki Americano', 'Americano'], 'Moyu Americano', 24000, c_kopi, 'default');
  perform pg_temp.menu(array['Okki coffee latte', 'Coffee Latte'], 'Moyu Coffee Latte', 26000, c_kopi, 'default');
  perform pg_temp.menu(null, 'Caramel Coffee Latte', 26000, c_kopi, 'default');
  perform pg_temp.menu(null, 'Vanilla Coffee Latte', 26000, c_kopi, 'default');
  perform pg_temp.menu(null, 'Pandan Coffee Latte', 26000, c_kopi, 'default');
  perform pg_temp.menu(array['Okki Cappucino', 'Okki Cappuccino', 'Cappuccino'], 'Moyu Cappuccino', 27000, c_kopi, 'default');
  perform pg_temp.menu(null, 'Aren Coffee Latte', 28000, c_kopi, 'default');

  -- Non Kopi
  perform pg_temp.menu(array['Okki Chocolate', 'Chocolate'], 'Moyu Chocolate', 29000, c_nonkopi, 'default');
  perform pg_temp.menu(array['Okki mint chocolate', 'Mint Chocolate'], 'Moyu Mint Chocolate', 31000, c_nonkopi, 'default');
  perform pg_temp.menu(null, 'Matcha Latte', 32000, c_nonkopi, 'default');
  perform pg_temp.menu(null, 'Foamy Matcha', 32000, c_nonkopi, 'default');

  -- Add on gula buat kopi Moyu (nama & harga tetap)
  perform pg_temp.pindah('Less sugar', c_kopi, 'addon');
  perform pg_temp.pindah('No sugar', c_kopi, 'addon');

  -- ---------- NASLUR ----------
  -- Snack -> Cemilan
  update categories set name = 'Cemilan', brand = 'naslur'
  where lower(trim(name)) = 'snack'
    and not exists (select 1 from categories where lower(trim(name)) = 'cemilan');
  c_cemilan := pg_temp.kategori('Cemilan', 'naslur');
  c_addon := pg_temp.kategori('Add On', 'naslur');

  -- Add On: lauk, nasi, telur crispy, kerupuk (nama & harga tetap)
  perform pg_temp.pindah('Ayam', c_addon, 'addon');
  perform pg_temp.pindah('Cakalang', c_addon, 'addon');
  perform pg_temp.pindah('Cumi', c_addon, 'addon');
  perform pg_temp.pindah('Telur Crispy', c_addon, 'addon');
  perform pg_temp.pindah('Nasi Wangi Jeruk', c_addon, 'addon');
  perform pg_temp.pindah('Nasi', c_addon, 'addon');
  perform pg_temp.pindah('Kerupuk', c_addon, 'addon');

  -- Cemilan
  perform pg_temp.menu(array['Cirenglah'], 'Cireng', 20000, c_cemilan, 'default');
  perform pg_temp.menu(null, 'Risol Ayam Pedes', 8000, c_cemilan, 'default');
  perform pg_temp.menu(null, 'Tahu Crispy', 15000, c_cemilan, 'default');
end $$;

-- ---------- ANALISA PER GRUP ----------
drop function if exists analisa_bisnis(date, date, text);

create or replace function analisa_bisnis(p_from date, p_to date, p_grain text default 'day', p_brand text default null)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_tz constant text := 'Asia/Jakarta';
  v_grain text := case when p_grain in ('day', 'week', 'month') then p_grain else 'day' end;
  v_brand text := case when p_brand in ('naslur', 'moyu') then p_brand else null end;
  v_days int;
  v_from_ts timestamptz;
  v_to_ts timestamptz;
  v_prev_from date;
  v_prev_from_ts timestamptz;
  v_result jsonb;
begin
  if not is_admin_or_owner() then
    raise exception 'Cuma Owner/Admin yang bisa lihat Analisa';
  end if;
  if p_from is null or p_to is null or p_to < p_from then
    raise exception 'Rentang tanggal tidak valid';
  end if;
  if p_to - p_from > 800 then
    raise exception 'Rentang maksimal sekitar 2 tahun';
  end if;

  v_days := p_to - p_from + 1;
  v_prev_from := p_from - v_days;
  v_from_ts := p_from::timestamp at time zone v_tz;
  v_to_ts := (p_to + 1)::timestamp at time zone v_tz;
  v_prev_from_ts := v_prev_from::timestamp at time zone v_tz;

  with trx0 as (
    select t.id, t.total, t.discount, t.payment_method, t.customer_id,
           (t.created_at at time zone v_tz) as lt,
           (t.created_at >= v_from_ts) as cur
    from transactions t
    where t.status = 'selesai'
      and t.created_at >= v_prev_from_ts
      and t.created_at < v_to_ts
  ),
  items_all as (
    select ti.product_id, ti.product_name, ti.price, ti.qty, ti.subtotal, ti.transaction_id, trx0.cur,
           coalesce(c.brand, 'naslur') as brand,
           p.name as p_name, c.name as c_name
    from transaction_items ti
    join trx0 on trx0.id = ti.transaction_id
    left join products p on p.id = ti.product_id
    left join categories c on c.id = p.category_id
  ),
  porsi as (
    select transaction_id,
           sum(subtotal) as sub_all,
           coalesce(sum(subtotal) filter (where v_brand is null or brand = v_brand), 0) as sub_brand,
           count(*) filter (where v_brand is null or brand = v_brand) as n_brand
    from items_all group by transaction_id
  ),
  -- Kalau difilter per grup: omzet transaksi campuran dibagi sesuai porsi item grup itu.
  trx as (
    select t.id, t.payment_method, t.customer_id, t.lt, t.cur,
           case
             when v_brand is null then t.total
             when coalesce(po.sub_all, 0) = 0 then 0
             else round(t.total * po.sub_brand / po.sub_all)
           end as total,
           case
             when v_brand is null then t.discount
             when coalesce(po.sub_all, 0) = 0 then 0
             else round(t.discount * po.sub_brand / po.sub_all)
           end as discount
    from trx0 t
    left join porsi po on po.transaction_id = t.id
    where v_brand is null or coalesce(po.n_brand, 0) > 0
  ),
  items as (
    select * from items_all where v_brand is null or brand = v_brand
  ),
  ringkas as (
    select cur,
           coalesce(sum(total), 0) as omzet,
           count(*) as transaksi,
           coalesce(sum(discount), 0) as diskon,
           count(customer_id) as transaksi_member
    from trx group by cur
  ),
  item_ringkas as (
    select cur, coalesce(sum(qty), 0) as item
    from items where price > 0 group by cur
  ),
  produk as (
    select coalesce(i.product_id::text, lower(trim(i.product_name))) as k,
           coalesce(max(i.p_name), max(i.product_name)) as nama,
           max(i.c_name) as kategori,
           coalesce(sum(i.qty) filter (where i.cur), 0) as qty,
           coalesce(sum(i.subtotal) filter (where i.cur), 0) as omzet,
           coalesce(sum(i.qty) filter (where not i.cur), 0) as qty_prev,
           coalesce(sum(i.subtotal) filter (where not i.cur), 0) as omzet_prev
    from items i
    where i.price > 0
    group by 1
  ),
  terjual as (
    select distinct product_id from items where cur and product_id is not null
  )
  select jsonb_build_object(
    'periode', jsonb_build_object('from', p_from, 'to', p_to, 'prev_from', v_prev_from, 'prev_to', p_from - 1, 'grain', v_grain, 'brand', v_brand),
    'ringkasan', jsonb_build_object(
      'omzet', coalesce((select omzet from ringkas where cur), 0),
      'transaksi', coalesce((select transaksi from ringkas where cur), 0),
      'diskon', coalesce((select diskon from ringkas where cur), 0),
      'transaksi_member', coalesce((select transaksi_member from ringkas where cur), 0),
      'item', coalesce((select item from item_ringkas where cur), 0)
    ),
    'ringkasan_prev', jsonb_build_object(
      'omzet', coalesce((select omzet from ringkas where not cur), 0),
      'transaksi', coalesce((select transaksi from ringkas where not cur), 0),
      'diskon', coalesce((select diskon from ringkas where not cur), 0),
      'transaksi_member', coalesce((select transaksi_member from ringkas where not cur), 0),
      'item', coalesce((select item from item_ringkas where not cur), 0)
    ),
    'seri', coalesce((
      select jsonb_agg(jsonb_build_object('periode', b::date, 'omzet', coalesce(s.omzet, 0), 'transaksi', coalesce(s.n, 0)) order by b)
      from generate_series(
        date_trunc(v_grain, p_from::timestamp),
        date_trunc(v_grain, p_to::timestamp),
        ('1 ' || v_grain)::interval
      ) as b
      left join (
        select date_trunc(v_grain, lt) as k, sum(total) as omzet, count(*) as n
        from trx where cur group by 1
      ) s on s.k = b
    ), '[]'::jsonb),
    'jam', coalesce((
      select jsonb_agg(jsonb_build_object('hari', d, 'jam', h, 'omzet', omzet, 'transaksi', n))
      from (
        select extract(isodow from lt)::int as d, extract(hour from lt)::int as h, sum(total) as omzet, count(*) as n
        from trx where cur group by 1, 2
      ) x
    ), '[]'::jsonb),
    'pembayaran', coalesce((
      select jsonb_agg(jsonb_build_object('metode', payment_method, 'omzet', omzet, 'transaksi', n) order by omzet desc)
      from (
        select payment_method, sum(total) as omzet, count(*) as n
        from trx where cur group by 1
      ) x
    ), '[]'::jsonb),
    'produk', coalesce((
      select jsonb_agg(jsonb_build_object(
        'nama', nama, 'kategori', kategori,
        'qty', qty, 'omzet', omzet, 'qty_prev', qty_prev, 'omzet_prev', omzet_prev
      ) order by omzet desc, qty desc)
      from produk
    ), '[]'::jsonb),
    'tidak_terjual', coalesce((
      select jsonb_agg(jsonb_build_object('nama', p.name, 'kategori', c.name, 'harga', p.price) order by c.name nulls last, p.name)
      from products p
      left join categories c on c.id = p.category_id
      where p.is_active and p.price > 0
        and (v_brand is null or coalesce(c.brand, 'naslur') = v_brand)
        and p.id not in (select product_id from terjual)
    ), '[]'::jsonb)
  ) into v_result;

  return v_result;
end;
$$;

revoke all on function analisa_bisnis(date, date, text, text) from public, anon;
grant execute on function analisa_bisnis(date, date, text, text) to authenticated;

