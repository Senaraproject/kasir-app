import { createClient } from "@/lib/supabase/server";
import { requireEmployee } from "@/lib/supabase/auth";
import { StokMinumanScreen } from "@/components/stok-minuman/StokMinumanScreen";
import { getKasirStatusRange } from "@/components/stok-minuman/dates";

export default async function StokMinumanPage() {
  const employee = await requireEmployee();
  const supabase = await createClient();
  const isAdmin = employee.role === "owner" || employee.role === "admin";

  if (!isAdmin) {
    // Kasir gak boleh lihat angka stok - cuma status sudah/belum & sesuai/tidak.
    const { from, to } = getKasirStatusRange();
    const { data: statuses, error } = await supabase.rpc("stok_minuman_status_cek", { p_from: from, p_to: to });
    return (
      <StokMinumanScreen
        employee={employee}
        isAdmin={false}
        initialStocks={[]}
        initialMutasi={[]}
        initialChecks={[]}
        initialStatuses={statuses ?? []}
        setupMissing={error ? "migration_016_stok_minuman_kasir_buta.sql" : null}
      />
    );
  }

  const [{ data: stocks }, { data: mutasi }, { data: checks }] = await Promise.all([
    supabase.from("stok_minuman").select("*").order("item"),
    supabase
      .from("stok_minuman_mutasi")
      .select("*, employee:employees(full_name)")
      .order("created_at", { ascending: false })
      .limit(300),
    supabase
      .from("stok_minuman_cek")
      .select("*, employee:employees(full_name)")
      .order("created_at", { ascending: false })
      .limit(120),
  ]);

  return (
    <StokMinumanScreen
      employee={employee}
      isAdmin
      initialStocks={stocks ?? []}
      initialMutasi={mutasi ?? []}
      initialChecks={checks ?? []}
      initialStatuses={[]}
      setupMissing={!stocks || stocks.length === 0 ? "migration_015_stok_minuman.sql" : null}
    />
  );
}
