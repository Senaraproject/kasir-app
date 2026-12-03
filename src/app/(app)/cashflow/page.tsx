import { createClient } from "@/lib/supabase/server";
import { requireOwnerOrAdmin } from "@/lib/supabase/auth";
import { CashflowScreen } from "@/components/cashflow/CashflowScreen";

export default async function CashflowPage() {
  const employee = await requireOwnerOrAdmin();
  const supabase = await createClient();

  const { data: entries } = await supabase
    .from("cashflow_entries")
    .select("*, employee:employees(full_name)")
    .order("created_at", { ascending: false })
    .limit(300);

  return <CashflowScreen initialEntries={entries ?? []} employee={employee} />;
}
