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
