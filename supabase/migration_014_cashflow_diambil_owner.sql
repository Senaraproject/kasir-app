-- Tombol "Sudah Diambil Owner" di tab Duit Cash: menarik semua saldo Duit Cash jadi 0.
alter table cashflow_entries drop constraint if exists cashflow_entries_source_check;

alter table cashflow_entries add constraint cashflow_entries_source_check
  check (
    source in (
      'penjualan_tunai', 'pembatalan_penjualan', 'pindah_ke_belanja',
      'dari_cash', 'suntik_modal', 'pembelian', 'diambil_owner'
    )
  );
