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
