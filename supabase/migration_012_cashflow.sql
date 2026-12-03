-- ============================================================
-- Menu Cashflow: Duit Cash, Duit Belanja, Data Belanja
-- ============================================================

create table if not exists cashflow_entries (
  id uuid primary key default gen_random_uuid(),
  pot text not null check (pot in ('cash', 'belanja')),
  amount numeric(12,2) not null,
  source text not null check (
    source in ('penjualan_tunai', 'pembatalan_penjualan', 'pindah_ke_belanja', 'dari_cash', 'suntik_modal', 'pembelian')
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

alter table cashflow_entries enable row level security;

create policy "cashflow_entries_select" on cashflow_entries for select using (is_admin_or_owner());
create policy "cashflow_entries_insert" on cashflow_entries for insert with check (is_admin_or_owner());
create policy "cashflow_entries_delete" on cashflow_entries for delete using (is_admin_or_owner());
