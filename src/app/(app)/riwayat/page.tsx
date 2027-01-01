import { createClient } from "@/lib/supabase/server";
import { requireEmployee } from "@/lib/supabase/auth";
import { RiwayatScreen } from "@/components/riwayat/RiwayatScreen";
import { getStoreTodayRangeUtc } from "@/lib/utils/date";
import { buildBrandMap } from "@/lib/utils/brand";

export default async function RiwayatPage() {
  const employee = await requireEmployee();
  const supabase = await createClient();

  const { from, to } = getStoreTodayRangeUtc();

  const [{ data: transactions }, { data: productBrands }] = await Promise.all([
    supabase
    .from("transactions")
    .select("*, items:transaction_items(*), employee:employees(full_name), customer:customers(name)")
    .gte("created_at", from.toISOString())
    .lte("created_at", to.toISOString())
    .order("created_at", { ascending: false }),
    // Grup Naslur/Moyu per produk (kosong kalau migration 020 belum jalan -> semua dianggap Naslur)
    supabase.from("products").select("id, category:categories(brand)"),
  ]);

  return (
    <RiwayatScreen
      initialTransactions={transactions ?? []}
      brandMap={buildBrandMap(productBrands)}
      canCancel={employee.role === "owner" || employee.role === "admin"}
    />
  );
}
