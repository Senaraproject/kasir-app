"use client";

import { FormEvent, useMemo, useState } from "react";
import clsx from "clsx";
import { toast } from "sonner";
import { CheckCircle2, Circle, AlertTriangle } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { getStoreTodayRangeUtc } from "@/lib/utils/date";
import { Button } from "@/components/ui/Button";
import { Input, Label } from "@/components/ui/Input";
import type {
  Employee,
  StokMinuman,
  StokMinumanCek,
  StokMinumanCheckType,
  StokMinumanItem,
  StokMinumanMutasi,
  StokMinumanReason,
} from "@/lib/types";

type Tab = "cek" | "tambah" | "riwayat_cek" | "riwayat_stok";

const ITEMS: StokMinumanItem[] = ["aqua", "pucuk"];

/** Aqua & Pucuk sama-sama datang per dus isi 24. */
const PCS_PER_DUS = 24;

/** 53 -> "2 dus + 5 pcs" */
function formatDus(qty: number) {
  if (qty < 0) return null;
  const dus = Math.floor(qty / PCS_PER_DUS);
  const sisa = qty % PCS_PER_DUS;
  if (dus === 0) return `${sisa} pcs`;
  return sisa === 0 ? `${dus} dus` : `${dus} dus + ${sisa} pcs`;
}

const ITEM_LABELS: Record<StokMinumanItem, string> = {
  aqua: "Aqua",
  pucuk: "Pucuk",
};

const CHECK_LABELS: Record<StokMinumanCheckType, string> = {
  opening: "Opening",
  closing: "Closing",
};

const REASON_LABELS: Record<StokMinumanReason, string> = {
  penjualan: "Terjual",
  pembatalan: "Transaksi Dibatalkan",
  restock: "Stok Masuk",
  opening: "Selisih Opening",
  closing: "Selisih Closing",
  koreksi: "Koreksi Owner/Admin",
};

// Selalu pakai WIB biar tampilan di server (UTC) & di HP/tablet sama persis.
const TZ = "Asia/Jakarta";

function formatDateTime(iso: string) {
  return new Date(iso).toLocaleString("id-ID", {
    timeZone: TZ,
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatTime(iso: string) {
  return new Date(iso).toLocaleTimeString("id-ID", { timeZone: TZ, hour: "2-digit", minute: "2-digit" });
}

function formatDate(dateStr: string) {
  return new Date(`${dateStr}T12:00:00+07:00`).toLocaleDateString("id-ID", {
    timeZone: TZ,
    weekday: "short",
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function todayDateStr() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function DiffBadge({ diff }: { diff: number }) {
  if (diff === 0) {
    return <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700">Pas</span>;
  }
  if (diff < 0) {
    return (
      <span className="rounded-full bg-red-50 px-2 py-0.5 text-xs font-semibold text-red-700">
        Kurang {Math.abs(diff)}
      </span>
    );
  }
  return (
    <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-700">Lebih {diff}</span>
  );
}

/** Satu kali cek (Opening/Closing) nyimpen 1 baris per barang - dikelompokkan lagi jadi 1 sesi. */
interface CheckSession {
  key: string;
  check_date: string;
  check_type: StokMinumanCheckType;
  created_at: string;
  employeeName: string | null;
  note: string | null;
  rows: StokMinumanCek[];
}

function groupChecks(checks: StokMinumanCek[]): CheckSession[] {
  const map = new Map<string, CheckSession>();
  for (const c of checks) {
    const key = `${c.check_type}-${c.created_at}`;
    let session = map.get(key);
    if (!session) {
      session = {
        key,
        check_date: c.check_date,
        check_type: c.check_type,
        created_at: c.created_at,
        employeeName: c.employee?.full_name ?? null,
        note: c.note,
        rows: [],
      };
      map.set(key, session);
    }
    session.rows.push(c);
  }
  for (const s of map.values()) {
    s.rows.sort((a, b) => ITEMS.indexOf(a.item) - ITEMS.indexOf(b.item));
  }
  return [...map.values()];
}

export function StokMinumanScreen({
  initialStocks,
  initialMutasi,
  initialChecks,
  employee,
}: {
  initialStocks: StokMinuman[];
  initialMutasi: StokMinumanMutasi[];
  initialChecks: StokMinumanCek[];
  employee: Employee;
}) {
  const [stocks, setStocks] = useState(initialStocks);
  const [mutasi, setMutasi] = useState(initialMutasi);
  const [checks, setChecks] = useState(initialChecks);
  const [tab, setTab] = useState<Tab>("cek");

  const isAdmin = employee.role === "owner" || employee.role === "admin";

  async function refresh() {
    const supabase = createClient();
    const [s, m, c] = await Promise.all([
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
    if (s.data) setStocks(s.data);
    if (m.data) setMutasi(m.data);
    if (c.data) setChecks(c.data);
  }

  const stockOf = (item: StokMinumanItem) => stocks.find((s) => s.item === item)?.stock ?? 0;

  const today = todayDateStr();
  const sessions = useMemo(() => groupChecks(checks), [checks]);
  const todayOpening = sessions.find((s) => s.check_date === today && s.check_type === "opening");
  const todayClosing = sessions.find((s) => s.check_date === today && s.check_type === "closing");

  const todayStats = useMemo(() => {
    const from = getStoreTodayRangeUtc().from.getTime();
    const stats: Record<StokMinumanItem, { sold: number; masuk: number }> = {
      aqua: { sold: 0, masuk: 0 },
      pucuk: { sold: 0, masuk: 0 },
    };
    for (const m of mutasi) {
      if (new Date(m.created_at).getTime() < from) continue;
      if (m.reason === "penjualan" || m.reason === "pembatalan") stats[m.item].sold -= m.change;
      if (m.reason === "restock") stats[m.item].masuk += m.change;
    }
    return stats;
  }, [mutasi]);

  // Total barang yang "hilang" (selisih kurang) dari cek 7 hari terakhir.
  const loss7Days = useMemo(() => {
    const since = getStoreTodayRangeUtc().from.getTime() - 6 * 24 * 60 * 60 * 1000;
    const loss: Record<StokMinumanItem, number> = { aqua: 0, pucuk: 0 };
    for (const c of checks) {
      if (new Date(c.created_at).getTime() < since) continue;
      if (c.difference < 0) loss[c.item] += -c.difference;
    }
    return loss;
  }, [checks]);

  if (stocks.length === 0) {
    return (
      <div className="mx-auto max-w-4xl p-4 md:p-6">
        <h1 className="mb-4 text-xl font-semibold text-slate-900">Stok Minuman</h1>
        <div className="flex gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
          <AlertTriangle size={18} className="mt-0.5 shrink-0" />
          <p>
            Database stok minuman belum disiapkan. Jalankan file{" "}
            <code className="font-mono">supabase/migration_015_stok_minuman.sql</code> di Supabase SQL Editor dulu.
          </p>
        </div>
      </div>
    );
  }

  const tabs: { key: Tab; label: string }[] = [
    { key: "cek", label: "Cek Harian" },
    { key: "tambah", label: isAdmin ? "Tambah / Koreksi Stok" : "Tambah Stok" },
    { key: "riwayat_cek", label: "Riwayat Cek" },
    { key: "riwayat_stok", label: "Riwayat Stok" },
  ];

  return (
    <div className="mx-auto max-w-4xl p-4 md:p-6">
      <h1 className="text-xl font-semibold text-slate-900">Stok Minuman</h1>
      <p className="mb-5 text-sm text-slate-500">
        Khusus Aqua &amp; Pucuk. Otomatis berkurang tiap terjual di Kasir (termasuk gratisan Full Paket).
      </p>

      {/* Stok saat ini */}
      <div className="mb-4 grid grid-cols-2 gap-3">
        {ITEMS.map((item) => (
          <div key={item} className="rounded-xl border border-slate-200 bg-white p-4">
            <p className="text-sm font-medium text-slate-500">{ITEM_LABELS[item]}</p>
            {isAdmin ? (
              <p className={clsx("mt-1 text-3xl font-bold", stockOf(item) < 0 ? "text-red-600" : "text-blue-600")}>
                {stockOf(item)}
                <span className="ml-1 text-sm font-medium text-slate-400">pcs</span>
                {formatDus(stockOf(item)) && stockOf(item) >= PCS_PER_DUS && (
                  <span className="block text-xs font-medium text-slate-500">= {formatDus(stockOf(item))}</span>
                )}
              </p>
            ) : (
              <p className="mt-1 text-sm text-slate-400">Stok sistem cuma dilihat Owner/Admin</p>
            )}
            <p className="mt-1 text-xs text-slate-500">
              Hari ini: terjual {todayStats[item].sold} · masuk {todayStats[item].masuk}
            </p>
            {isAdmin && loss7Days[item] > 0 && (
              <p className="mt-1 text-xs font-medium text-red-600">Kurang {loss7Days[item]} pcs (7 hari terakhir)</p>
            )}
          </div>
        ))}
      </div>

      {/* Status cek hari ini */}
      <div className="mb-5 grid grid-cols-2 gap-3">
        {([
          ["opening", todayOpening],
          ["closing", todayClosing],
        ] as const).map(([type, session]) => (
          <div
            key={type}
            className={clsx(
              "rounded-xl border p-3",
              session ? "border-emerald-200 bg-emerald-50" : "border-slate-200 bg-white"
            )}
          >
            <p className="flex items-center gap-1.5 text-sm font-semibold text-slate-800">
              {session ? (
                <CheckCircle2 size={16} className="text-emerald-600" />
              ) : (
                <Circle size={16} className="text-slate-300" />
              )}
              {CHECK_LABELS[type]} hari ini
            </p>
            {session ? (
              <>
                <p className="mt-0.5 text-xs text-slate-500">
                  {formatTime(session.created_at)}
                  {session.employeeName ? ` · ${session.employeeName}` : ""}
                </p>
                <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1">
                  {session.rows.map((r) => (
                    <span key={r.id} className="flex items-center gap-1 text-xs text-slate-600">
                      {ITEM_LABELS[r.item]} <DiffBadge diff={r.difference} />
                    </span>
                  ))}
                </div>
              </>
            ) : (
              <p className="mt-0.5 text-xs text-slate-400">Belum dicek</p>
            )}
          </div>
        ))}
      </div>

      <div className="mb-4 flex gap-2 overflow-x-auto pb-1">
        {tabs.map((t) => (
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

      {tab === "cek" && (
        <CekHarianForm
          defaultType={todayOpening ? "closing" : "opening"}
          alreadyDone={{ opening: Boolean(todayOpening), closing: Boolean(todayClosing) }}
          onSaved={refresh}
        />
      )}
      {tab === "tambah" && (
        <div className="space-y-4">
          <RestockForm onSaved={refresh} />
          {isAdmin && <KoreksiForm stockOf={stockOf} onSaved={refresh} />}
        </div>
      )}
      {tab === "riwayat_cek" && <RiwayatCek sessions={sessions} />}
      {tab === "riwayat_stok" && <RiwayatStok mutasi={mutasi} showStockAfter={isAdmin} />}
    </div>
  );
}

function ItemToggle({ value, onChange }: { value: StokMinumanItem; onChange: (v: StokMinumanItem) => void }) {
  return (
    <div className="grid grid-cols-2 gap-2">
      {ITEMS.map((item) => (
        <button
          key={item}
          type="button"
          onClick={() => onChange(item)}
          className={clsx(
            "rounded-lg border px-3 py-2 text-sm font-medium",
            value === item ? "border-blue-600 bg-blue-50 text-blue-700" : "border-slate-200 text-slate-600 hover:bg-slate-50"
          )}
        >
          {ITEM_LABELS[item]}
        </button>
      ))}
    </div>
  );
}

function parseCount(value: string): number | null {
  if (value.trim() === "") return null;
  const n = Number(value);
  return Number.isInteger(n) && n >= 0 ? n : null;
}

function CekHarianForm({
  defaultType,
  alreadyDone,
  onSaved,
}: {
  defaultType: StokMinumanCheckType;
  alreadyDone: Record<StokMinumanCheckType, boolean>;
  onSaved: () => Promise<void>;
}) {
  const [type, setType] = useState<StokMinumanCheckType>(defaultType);
  const [aqua, setAqua] = useState("");
  const [pucuk, setPucuk] = useState("");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const aquaCount = parseCount(aqua);
    const pucukCount = parseCount(pucuk);
    if (aquaCount == null || pucukCount == null) {
      toast.error("Isi jumlah fisik Aqua & Pucuk (angka bulat, minimal 0)");
      return;
    }
    if (alreadyDone[type] && !confirm(`${CHECK_LABELS[type]} hari ini sudah pernah diisi. Simpan cek ulang?`)) {
      return;
    }

    setSaving(true);
    const supabase = createClient();
    const { error } = await supabase.rpc("stok_minuman_cek_harian", {
      p_type: type,
      p_aqua: aquaCount,
      p_pucuk: pucukCount,
      p_note: note.trim() || null,
    });

    if (error) {
      setSaving(false);
      toast.error("Gagal menyimpan cek: " + error.message);
      return;
    }

    await onSaved();
    setSaving(false);
    toast.success(`${CHECK_LABELS[type]} tersimpan. Lihat hasil selisihnya di kotak status di atas.`);
    setAqua("");
    setPucuk("");
    setNote("");
    setType("closing");
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4 rounded-xl border border-slate-200 bg-white p-4">
      <div>
        <h2 className="text-sm font-semibold text-slate-700">Hitung Fisik Stok</h2>
        <p className="mt-0.5 text-xs text-slate-400">
          Hitung langsung barang yang ada di toko/kulkas, lalu isi angkanya. Sistem otomatis bandingin dengan stok
          yang seharusnya ada dan nyatat selisihnya.
        </p>
      </div>

      <div>
        <Label>Jenis Cek</Label>
        <div className="grid grid-cols-2 gap-2">
          {(["opening", "closing"] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setType(t)}
              className={clsx(
                "rounded-lg border px-3 py-2 text-sm font-medium",
                type === t ? "border-blue-600 bg-blue-50 text-blue-700" : "border-slate-200 text-slate-600 hover:bg-slate-50"
              )}
            >
              {CHECK_LABELS[t]}
              {alreadyDone[t] && <span className="ml-1 text-xs text-emerald-600">✓</span>}
            </button>
          ))}
        </div>
        <p className="mt-1 text-xs text-slate-400">
          {type === "opening" ? "Dicek pas buka toko, sebelum mulai jualan." : "Dicek pas tutup toko, setelah jualan selesai."}
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div>
          <Label>Aqua (pcs)</Label>
          <Input
            type="number"
            inputMode="numeric"
            min={0}
            step={1}
            required
            value={aqua}
            onChange={(e) => setAqua(e.target.value)}
            placeholder="0"
          />
        </div>
        <div>
          <Label>Pucuk (pcs)</Label>
          <Input
            type="number"
            inputMode="numeric"
            min={0}
            step={1}
            required
            value={pucuk}
            onChange={(e) => setPucuk(e.target.value)}
            placeholder="0"
          />
        </div>
      </div>

      <div>
        <Label>Catatan (opsional)</Label>
        <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Contoh: 1 Aqua pecah" />
      </div>

      <Button type="submit" className="w-full" disabled={saving}>
        {saving ? "Menyimpan..." : `Simpan ${CHECK_LABELS[type]}`}
      </Button>
    </form>
  );
}

function RestockForm({ onSaved }: { onSaved: () => Promise<void> }) {
  const [item, setItem] = useState<StokMinumanItem>("aqua");
  const [dus, setDus] = useState("");
  const [pcs, setPcs] = useState("");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);

  const dusCount = dus.trim() === "" ? 0 : parseCount(dus);
  const pcsCount = pcs.trim() === "" ? 0 : parseCount(pcs);
  const total = dusCount != null && pcsCount != null ? dusCount * PCS_PER_DUS + pcsCount : null;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (dusCount == null || pcsCount == null || !total) {
      toast.error("Isi jumlah dus atau pcs yang benar");
      return;
    }

    const parts = [
      dusCount > 0 ? `${dusCount} dus` : null,
      pcsCount > 0 ? `${pcsCount} pcs` : null,
    ].filter(Boolean);
    const autoNote = parts.join(" + ");

    setSaving(true);
    const supabase = createClient();
    const { error } = await supabase.rpc("stok_minuman_restock", {
      p_item: item,
      p_qty: total,
      p_note: [autoNote, note.trim()].filter(Boolean).join(" · "),
    });

    if (error) {
      setSaving(false);
      toast.error("Gagal menambah stok: " + error.message);
      return;
    }

    await onSaved();
    setSaving(false);
    toast.success(`Stok ${ITEM_LABELS[item]} bertambah ${autoNote} (${total} pcs)`);
    setDus("");
    setPcs("");
    setNote("");
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
      <div>
        <h2 className="text-sm font-semibold text-slate-700">Tambah Stok (Barang Datang)</h2>
        <p className="mt-0.5 text-xs text-slate-400">Isi tiap kali ada Aqua/Pucuk baru masuk.</p>
      </div>

      <div>
        <Label>Barang</Label>
        <ItemToggle value={item} onChange={setItem} />
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div>
          <Label>Jumlah Dus</Label>
          <Input
            type="number"
            inputMode="numeric"
            min={0}
            step={1}
            value={dus}
            onChange={(e) => setDus(e.target.value)}
            placeholder="Contoh: 2"
          />
        </div>
        <div>
          <Label>Tambahan Ecer (pcs)</Label>
          <Input
            type="number"
            inputMode="numeric"
            min={0}
            step={1}
            value={pcs}
            onChange={(e) => setPcs(e.target.value)}
            placeholder="Opsional"
          />
        </div>
      </div>
      <p className="-mt-1 text-xs text-slate-500">
        1 dus = {PCS_PER_DUS} pcs.{" "}
        {total ? (
          <span className="font-semibold text-blue-600">Total masuk: {total} pcs</span>
        ) : (
          "Isi jumlah dus, atau pcs kalau masuknya ecer."
        )}
      </p>

      <div>
        <Label>Catatan (opsional)</Label>
        <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Contoh: dari agen" />
      </div>

      <Button type="submit" className="w-full" disabled={saving}>
        {saving ? "Menyimpan..." : "Tambah Stok"}
      </Button>
    </form>
  );
}

function KoreksiForm({
  stockOf,
  onSaved,
}: {
  stockOf: (item: StokMinumanItem) => number;
  onSaved: () => Promise<void>;
}) {
  const [item, setItem] = useState<StokMinumanItem>("aqua");
  const [stock, setStock] = useState("");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const value = parseCount(stock);
    if (value == null) {
      toast.error("Masukkan stok yang benar (minimal 0)");
      return;
    }
    if (!note.trim()) {
      toast.error("Isi alasan koreksi");
      return;
    }

    setSaving(true);
    const supabase = createClient();
    const { error } = await supabase.rpc("stok_minuman_koreksi", {
      p_item: item,
      p_stock: value,
      p_note: note.trim(),
    });

    if (error) {
      setSaving(false);
      toast.error("Gagal koreksi stok: " + error.message);
      return;
    }

    await onSaved();
    setSaving(false);
    toast.success(`Stok ${ITEM_LABELS[item]} diubah jadi ${value} pcs`);
    setStock("");
    setNote("");
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
      <div>
        <h2 className="text-sm font-semibold text-slate-700">Koreksi Stok (Owner/Admin)</h2>
        <p className="mt-0.5 text-xs text-slate-400">
          Buat set stok awal pertama kali, atau benerin salah input. Tercatat di Riwayat Stok.
        </p>
      </div>

      <div>
        <Label>Barang</Label>
        <ItemToggle value={item} onChange={setItem} />
        <p className="mt-1 text-xs text-slate-400">Stok sistem sekarang: {stockOf(item)} pcs</p>
      </div>

      <div>
        <Label>Stok Seharusnya (pcs)</Label>
        <Input
          type="number"
          inputMode="numeric"
          min={0}
          step={1}
          required
          value={stock}
          onChange={(e) => setStock(e.target.value)}
          placeholder="0"
        />
      </div>

      <div>
        <Label>Alasan</Label>
        <Input required value={note} onChange={(e) => setNote(e.target.value)} placeholder="Contoh: stok awal" />
      </div>

      <Button type="submit" variant="outline" className="w-full" disabled={saving}>
        {saving ? "Menyimpan..." : "Simpan Koreksi"}
      </Button>
    </form>
  );
}

function RiwayatCek({ sessions }: { sessions: CheckSession[] }) {
  if (sessions.length === 0) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-4">
        <p className="py-10 text-center text-sm text-slate-400">Belum ada cek Opening/Closing.</p>
      </div>
    );
  }
  return (
    <div className="space-y-3">
      {sessions.map((s) => (
        <div key={s.key} className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="mb-2 flex items-start justify-between gap-2">
            <div>
              <p className="text-sm font-semibold text-slate-800">
                {CHECK_LABELS[s.check_type]} · {formatDate(s.check_date)}
              </p>
              <p className="text-xs text-slate-400">
                {formatTime(s.created_at)}
                {s.employeeName ? ` · ${s.employeeName}` : ""}
                {s.note ? ` · ${s.note}` : ""}
              </p>
            </div>
          </div>
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-slate-400">
                <th className="py-1 font-medium">Barang</th>
                <th className="py-1 text-right font-medium">Sistem</th>
                <th className="py-1 text-right font-medium">Fisik</th>
                <th className="py-1 text-right font-medium">Selisih</th>
              </tr>
            </thead>
            <tbody>
              {s.rows.map((r) => (
                <tr key={r.id} className="border-t border-slate-100">
                  <td className="py-1.5 font-medium text-slate-700">{ITEM_LABELS[r.item]}</td>
                  <td className="py-1.5 text-right text-slate-600">{r.system_stock}</td>
                  <td className="py-1.5 text-right text-slate-600">{r.physical_stock}</td>
                  <td className="py-1.5 text-right">
                    <DiffBadge diff={r.difference} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
    </div>
  );
}

function RiwayatStok({ mutasi, showStockAfter }: { mutasi: StokMinumanMutasi[]; showStockAfter: boolean }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4">
      {mutasi.length === 0 ? (
        <p className="py-10 text-center text-sm text-slate-400">Belum ada pergerakan stok.</p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {mutasi.map((m) => (
            <li key={m.id} className="flex items-center justify-between gap-3 py-3 text-sm">
              <div className="min-w-0">
                <p className="truncate font-medium text-slate-800">
                  {ITEM_LABELS[m.item]} · {REASON_LABELS[m.reason]}
                </p>
                <p className="truncate text-xs text-slate-400">
                  {formatDateTime(m.created_at)}
                  {m.employee?.full_name ? ` · ${m.employee.full_name}` : ""}
                  {m.note ? ` · ${m.note}` : ""}
                </p>
              </div>
              <div className="shrink-0 text-right">
                <p className={clsx("font-semibold", m.change >= 0 ? "text-emerald-600" : "text-red-600")}>
                  {m.change >= 0 ? "+" : ""}
                  {m.change}
                </p>
                {showStockAfter && <p className="text-xs text-slate-400">sisa {m.stock_after}</p>}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
