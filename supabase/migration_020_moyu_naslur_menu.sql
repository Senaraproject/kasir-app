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

-- Cek hasil: daftar menu aktif per grup & kategori
select coalesce(c.brand, 'naslur') as grup, coalesce(c.name, '(tanpa kategori)') as kategori,
       p.name, p.price, p.item_type
from products p
left join categories c on c.id = p.category_id
where p.is_active
order by 1 desc, 2, p.name;
