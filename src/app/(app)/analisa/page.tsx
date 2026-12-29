import { createClient } from "@/lib/supabase/server";
import { requireOwnerOrAdmin } from "@/lib/supabase/auth";
import { AnalisaScreen } from "@/components/analisa/AnalisaScreen";
import { autoGrain, presetRange } from "@/components/analisa/format";
import type { AnalisaData } from "@/components/analisa/types";

export default async function AnalisaPage() {
  await requireOwnerOrAdmin();
  const supabase = await createClient();

  const initialPreset = "30d" as const;
  const { from, to } = presetRange(initialPreset);
  const { data, error } = await supabase.rpc("analisa_bisnis", {
    p_from: from,
    p_to: to,
    p_grain: autoGrain(from, to),
  });

  return (
    <AnalisaScreen
      initialData={(data as AnalisaData | null) ?? null}
      initialPreset={initialPreset}
      initialError={error?.message ?? null}
    />
  );
}
