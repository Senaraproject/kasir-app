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
