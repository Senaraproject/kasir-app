-- Kasir juga perlu bisa lihat & catat Cashflow (bukan cuma Owner/Admin).
-- Hapus data tetap dibatasi Owner/Admin aja.
drop policy if exists "cashflow_entries_select" on cashflow_entries;
drop policy if exists "cashflow_entries_insert" on cashflow_entries;

create policy "cashflow_entries_select" on cashflow_entries for select using (is_active_employee());
create policy "cashflow_entries_insert" on cashflow_entries for insert with check (is_active_employee());
