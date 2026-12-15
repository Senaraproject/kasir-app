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
