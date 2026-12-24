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
