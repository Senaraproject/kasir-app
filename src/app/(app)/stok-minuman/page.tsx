import { createClient } from "@/lib/supabase/server";
import { requireEmployee } from "@/lib/supabase/auth";
import { StokMinumanScreen } from "@/components/stok-minuman/StokMinumanScreen";

export default async function StokMinumanPage() {
  const employee = await requireEmployee();
  const supabase = await createClient();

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
      initialStocks={stocks ?? []}
      initialMutasi={mutasi ?? []}
      initialChecks={checks ?? []}
      employee={employee}
    />
  );
}
