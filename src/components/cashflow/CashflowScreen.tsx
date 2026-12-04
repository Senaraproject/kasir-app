"use client";

import { FormEvent, useMemo, useState } from "react";
import clsx from "clsx";
import { toast } from "sonner";
import { createClient } from "@/lib/supabase/client";
import { formatRupiah } from "@/lib/utils/currency";
import { getStoreTodayRangeUtc } from "@/lib/utils/date";
import { Button } from "@/components/ui/Button";
import { Input, Label } from "@/components/ui/Input";
import type { CashflowEntry, CashflowPot, CashflowSource, Employee } from "@/lib/types";

type Tab = "cash" | "belanja" | "data_belanja";

const TABS: { key: Tab; label: string }[] = [
  { key: "cash", label: "Duit Cash" },
  { key: "belanja", label: "Duit Belanja" },
  { key: "data_belanja", label: "Data Belanja" },
];

const SOURCE_LABELS: Record<CashflowSource, string> = {
  penjualan_tunai: "Penjualan Tunai",
  pembatalan_penjualan: "Pembatalan Transaksi",
  pindah_ke_belanja: "Pindah ke Duit Belanja",
  dari_cash: "Dari Duit Cash",
  suntik_modal: "Suntik Modal",
  pembelian: "Pembelian",
  diambil_owner: "Diambil Owner",
};

function formatDateTime(iso: string) {
  return new Date(iso).toLocaleString("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function BalanceCard({ label, amount, hint }: { label: string; amount: number; hint?: string }) {
  return (
    <div className="mb-4 rounded-xl border border-slate-200 bg-white p-4">
      <p className="text-sm text-slate-500">{label}</p>
      <p className={clsx("mt-1 text-2xl font-bold", amount < 0 ? "text-red-600" : "text-blue-600")}>
        {formatRupiah(amount)}
      </p>
      {hint && <p className="mt-1 text-xs text-slate-400">{hint}</p>}
    </div>
  );
}

/** Hitung saldo berjalan (mutasi pembukuan) per entry, berdasarkan urutan waktu asli
 * (bukan urutan tampil yang terbaru-dulu), biar tiap baris bisa nunjukin sisa saldo
 * setelah transaksi itu terjadi. */
function buildRunningBalanceMap(allEntries: CashflowEntry[], pot: CashflowPot) {
  const ascending = allEntries
    .filter((e) => e.pot === pot)
    .sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());

  const map = new Map<string, number>();
  let running = 0;
  for (const e of ascending) {
    running += e.amount;
    map.set(e.id, running);
  }
  return map;
}

function EntryList({
  entries,
  emptyText,
  balanceAfterById,
}: {
  entries: CashflowEntry[];
  emptyText: string;
  balanceAfterById?: Map<string, number>;
}) {
  if (entries.length === 0) {
    return <p className="py-10 text-center text-sm text-slate-400">{emptyText}</p>;
  }
  return (
    <ul className="divide-y divide-slate-100">
      {entries.map((e) => (
        <li key={e.id} className="flex items-center justify-between gap-3 py-3 text-sm">
          <div className="min-w-0">
            <p className="truncate font-medium text-slate-800">
              {e.source === "pembelian" ? e.note || "Pembelian" : SOURCE_LABELS[e.source]}
            </p>
            <p className="truncate text-xs text-slate-400">
              {formatDateTime(e.created_at)}
              {e.employee?.full_name ? ` · ${e.employee.full_name}` : ""}
              {e.source !== "pembelian" && e.note ? ` · ${e.note}` : ""}
            </p>
          </div>
          <div className="shrink-0 text-right">
            <span className={clsx("font-semibold", e.amount >= 0 ? "text-emerald-600" : "text-red-600")}>
              {e.amount >= 0 ? "+" : "-"}
              {formatRupiah(Math.abs(e.amount))}
            </span>
            {balanceAfterById?.has(e.id) && (
              <p className="text-xs text-slate-400">Sisa {formatRupiah(balanceAfterById.get(e.id) ?? 0)}</p>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}

export function CashflowScreen({
  initialEntries,
  employee,
}: {
  initialEntries: CashflowEntry[];
  employee: Employee;
}) {
  const [entries, setEntries] = useState(initialEntries);
  const [tab, setTab] = useState<Tab>("cash");

  async function refresh() {
    const supabase = createClient();
    const { data } = await supabase
      .from("cashflow_entries")
      .select("*, employee:employees(full_name)")
      .order("created_at", { ascending: false })
      .limit(300);
    setEntries(data ?? []);
  }

  const cashBalance = useMemo(
    () => entries.filter((e) => e.pot === "cash").reduce((sum, e) => sum + e.amount, 0),
    [entries]
  );
  const belanjaBalance = useMemo(
    () => entries.filter((e) => e.pot === "belanja").reduce((sum, e) => sum + e.amount, 0),
    [entries]
  );
  const cashEntries = useMemo(() => entries.filter((e) => e.pot === "cash"), [entries]);
  const belanjaTopupEntries = useMemo(
    () => entries.filter((e) => e.pot === "belanja" && e.source !== "pembelian"),
    [entries]
  );
  const belanjaPurchaseEntries = useMemo(
    () => entries.filter((e) => e.pot === "belanja" && e.source === "pembelian"),
    [entries]
  );

  // Saldo berjalan dihitung dari SELURUH mutasi pot terkait (topup + belanja digabung),
  // supaya urutannya tetap benar walau di tab Data Belanja cuma pembelian yang ditampilkan.
  const cashBalanceAfterById = useMemo(() => buildRunningBalanceMap(entries, "cash"), [entries]);
  const belanjaBalanceAfterById = useMemo(() => buildRunningBalanceMap(entries, "belanja"), [entries]);

  return (
    <div className="mx-auto max-w-4xl p-4 md:p-6">
      <h1 className="mb-6 text-xl font-semibold text-slate-900">Cashflow</h1>

      <div className="mb-4 flex gap-2 overflow-x-auto pb-1">
        {TABS.map((t) => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className={clsx(
              "shrink-0 rounded-full px-4 py-2 text-sm font-medium",
              tab === t.key ? "bg-blue-600 text-white" : "bg-slate-100 text-slate-600"
            )}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === "cash" && (
        <CashTab
          cashBalance={cashBalance}
          entries={cashEntries}
          balanceAfterById={cashBalanceAfterById}
          employee={employee}
          onChanged={refresh}
        />
      )}

      {tab === "belanja" && (
        <BelanjaTab
          cashBalance={cashBalance}
          belanjaBalance={belanjaBalance}
          entries={belanjaTopupEntries}
          balanceAfterById={belanjaBalanceAfterById}
          employee={employee}
          onChanged={refresh}
        />
      )}

      {tab === "data_belanja" && (
        <DataBelanjaTab
          belanjaBalance={belanjaBalance}
          entries={belanjaPurchaseEntries}
          balanceAfterById={belanjaBalanceAfterById}
          employee={employee}
          onChanged={refresh}
        />
      )}
    </div>
  );
}

function CashTab({
  cashBalance,
  entries,
  balanceAfterById,
  employee,
  onChanged,
}: {
  cashBalance: number;
  entries: CashflowEntry[];
  balanceAfterById: Map<string, number>;
  employee: Employee;
  onChanged: () => void;
}) {
  const [withdrawing, setWithdrawing] = useState(false);
  const canWithdraw = employee.role === "owner" || employee.role === "admin";

  const todayCashSales = useMemo(() => {
    const { from, to } = getStoreTodayRangeUtc();
    return entries
      .filter((e) => e.source === "penjualan_tunai" || e.source === "pembatalan_penjualan")
      .filter((e) => {
        const createdAt = new Date(e.created_at);
        return createdAt >= from && createdAt <= to;
      })
      .reduce((sum, e) => sum + e.amount, 0);
  }, [entries]);

  async function handleWithdraw() {
    if (cashBalance <= 0) return;
    const confirmed = window.confirm(
      `Tandai ${formatRupiah(cashBalance)} sudah diambil Owner? Saldo Duit Cash akan kembali jadi Rp0.`
    );
    if (!confirmed) return;

    setWithdrawing(true);
    const supabase = createClient();
    const { error } = await supabase.from("cashflow_entries").insert({
      pot: "cash",
      amount: -cashBalance,
      source: "diambil_owner",
      employee_id: employee.id,
    });
    setWithdrawing(false);

    if (error) {
      toast.error("Gagal mencatat pengambilan: " + error.message);
      return;
    }

    toast.success("Saldo Duit Cash sudah direset ke Rp0");
    onChanged();
  }

  return (
    <div>
      <div className="mb-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
        <BalanceCard
          label="Saldo Duit Cash"
          amount={cashBalance}
          hint="Uang fisik yang masih ada sekarang. Berkurang kalau dipindah ke Duit Belanja atau diambil Owner."
        />
        <BalanceCard
          label="Penjualan Tunai Hari Ini"
          amount={todayCashSales}
          hint="Total transaksi tunai hari ini saja, gak kepengaruh ambil-ambilan atau sisa saldo hari sebelumnya."
        />
      </div>

      {canWithdraw && (
        <Button
          type="button"
          variant="secondary"
          className="mb-4 w-full"
          disabled={withdrawing || cashBalance <= 0}
          onClick={handleWithdraw}
        >
          {withdrawing ? "Menyimpan..." : "Sudah Diambil Owner"}
        </Button>
      )}

      <div className="rounded-xl border border-slate-200 bg-white p-4">
        <h2 className="mb-3 text-sm font-semibold text-slate-700">Riwayat Duit Cash</h2>
        <EntryList entries={entries} emptyText="Belum ada transaksi tunai." balanceAfterById={balanceAfterById} />
      </div>
    </div>
  );
}

function BelanjaTab({
  cashBalance,
  belanjaBalance,
  entries,
  balanceAfterById,
  employee,
  onChanged,
}: {
  cashBalance: number;
  belanjaBalance: number;
  entries: CashflowEntry[];
  balanceAfterById: Map<string, number>;
  employee: Employee;
  onChanged: () => void;
}) {
  const [source, setSource] = useState<"dari_cash" | "suntik_modal">("dari_cash");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const value = Number(amount);
    if (!value || value <= 0) {
      toast.error("Masukkan nominal yang benar");
      return;
    }
    if (source === "dari_cash" && value > cashBalance) {
      toast.error("Saldo Duit Cash tidak cukup");
      return;
    }

    setSaving(true);
    const supabase = createClient();
    const trimmedNote = note.trim() || null;
    const rows =
      source === "dari_cash"
        ? [
            { pot: "cash", amount: -value, source: "pindah_ke_belanja", note: trimmedNote, employee_id: employee.id },
            { pot: "belanja", amount: value, source: "dari_cash", note: trimmedNote, employee_id: employee.id },
          ]
        : [{ pot: "belanja", amount: value, source: "suntik_modal", note: trimmedNote, employee_id: employee.id }];

    const { error } = await supabase.from("cashflow_entries").insert(rows);
    setSaving(false);

    if (error) {
      toast.error("Gagal menambah saldo: " + error.message);
      return;
    }

    toast.success("Saldo Duit Belanja bertambah");
    setAmount("");
    setNote("");
    onChanged();
  }

  return (
    <div>
      <div className="mb-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
        <BalanceCard label="Saldo Duit Belanja" amount={belanjaBalance} />
        <BalanceCard label="Saldo Duit Cash" amount={cashBalance} hint="Buat referensi kalau mau pindah dari sini." />
      </div>

      <form onSubmit={handleSubmit} className="mb-4 space-y-3 rounded-xl border border-slate-200 bg-white p-4">
        <h2 className="text-sm font-semibold text-slate-700">Tambah Saldo Duit Belanja</h2>

        <div>
          <Label>Sumber Dana</Label>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setSource("dari_cash")}
              className={clsx(
                "rounded-lg border px-3 py-2 text-sm font-medium",
                source === "dari_cash"
                  ? "border-blue-600 bg-blue-50 text-blue-700"
                  : "border-slate-200 text-slate-600 hover:bg-slate-50"
              )}
            >
              Dari Duit Cash
            </button>
            <button
              type="button"
              onClick={() => setSource("suntik_modal")}
              className={clsx(
                "rounded-lg border px-3 py-2 text-sm font-medium",
                source === "suntik_modal"
                  ? "border-blue-600 bg-blue-50 text-blue-700"
                  : "border-slate-200 text-slate-600 hover:bg-slate-50"
              )}
            >
              Disuntik Kembali
            </button>
          </div>
          <p className="mt-1 text-xs text-slate-400">
            {source === "dari_cash"
              ? "Uang dipindah dari saldo Duit Cash (mengurangi saldo Duit Cash)."
              : "Uang segar dari luar, gak ngurangin saldo Duit Cash."}
          </p>
        </div>

        <div>
          <Label>Nominal (Rp)</Label>
          <Input
            type="number"
            min={0}
            required
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder="0"
          />
        </div>

        <div>
          <Label>Catatan (opsional)</Label>
          <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Contoh: modal belanja minggu ini" />
        </div>

        <Button type="submit" className="w-full" disabled={saving}>
          {saving ? "Menyimpan..." : "Tambah Saldo"}
        </Button>
      </form>

      <div className="rounded-xl border border-slate-200 bg-white p-4">
        <h2 className="mb-3 text-sm font-semibold text-slate-700">Riwayat Penambahan Saldo</h2>
        <EntryList
          entries={entries}
          emptyText="Belum ada penambahan saldo Duit Belanja."
          balanceAfterById={balanceAfterById}
        />
      </div>
    </div>
  );
}

function DataBelanjaTab({
  belanjaBalance,
  entries,
  balanceAfterById,
  employee,
  onChanged,
}: {
  belanjaBalance: number;
  entries: CashflowEntry[];
  balanceAfterById: Map<string, number>;
  employee: Employee;
  onChanged: () => void;
}) {
  const [itemName, setItemName] = useState("");
  const [amount, setAmount] = useState("");
  const [saving, setSaving] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const value = Number(amount);
    if (!itemName.trim()) {
      toast.error("Masukkan nama barang");
      return;
    }
    if (!value || value <= 0) {
      toast.error("Masukkan nominal yang benar");
      return;
    }

    setSaving(true);
    const supabase = createClient();
    const { error } = await supabase.from("cashflow_entries").insert({
      pot: "belanja",
      amount: -value,
      source: "pembelian",
      note: itemName.trim(),
      employee_id: employee.id,
    });
    setSaving(false);

    if (error) {
      toast.error("Gagal mencatat belanja: " + error.message);
      return;
    }

    toast.success("Belanja tercatat");
    setItemName("");
    setAmount("");
    onChanged();
  }

  return (
    <div>
      <BalanceCard label="Sisa Saldo Duit Belanja" amount={belanjaBalance} />

      <form onSubmit={handleSubmit} className="mb-4 space-y-3 rounded-xl border border-slate-200 bg-white p-4">
        <h2 className="text-sm font-semibold text-slate-700">Catat Belanja</h2>

        <div>
          <Label>Nama Barang</Label>
          <Input
            required
            value={itemName}
            onChange={(e) => setItemName(e.target.value)}
            placeholder="Contoh: Ayam 5kg"
          />
        </div>

        <div>
          <Label>Nominal (Rp)</Label>
          <Input
            type="number"
            min={0}
            required
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder="0"
          />
        </div>

        <Button type="submit" className="w-full" disabled={saving}>
          {saving ? "Menyimpan..." : "Catat Belanja"}
        </Button>
      </form>

      <div className="rounded-xl border border-slate-200 bg-white p-4">
        <h2 className="mb-3 text-sm font-semibold text-slate-700">Daftar Belanja</h2>
        <EntryList
          entries={entries}
          emptyText="Belum ada belanja yang dicatat."
          balanceAfterById={balanceAfterById}
        />
      </div>
    </div>
  );
}
