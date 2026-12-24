"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import clsx from "clsx";
import { toast } from "sonner";
import { CheckCircle2, Circle, AlertTriangle, ChevronLeft, ChevronRight, Lock, XCircle } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/Button";
import { Input, Label } from "@/components/ui/Input";
import { TZ, getKasirStatusRange, wibDateStr, wibDayRangeIso } from "@/components/stok-minuman/dates";
import type {
  Employee,
  StokMinuman,
  StokMinumanCek,
  StokMinumanCheckType,
  StokMinumanItem,
  StokMinumanMutasi,
  StokMinumanReason,
  StokMinumanStatus,
} from "@/lib/types";

const ITEMS: StokMinumanItem[] = ["aqua", "pucuk"];

/** Aqua & Pucuk sama-sama datang per dus isi 24. */
const PCS_PER_DUS = 24;

const ITEM_LABELS: Record<StokMinumanItem, string> = {
  aqua: "Aqua",
  pucuk: "Pucuk",
};

const CHECK_LABELS: Record<StokMinumanCheckType, string> = {
  opening: "Opening",
  closing: "Closing",
};

const CHECK_TYPES: StokMinumanCheckType[] = ["opening", "closing"];

const REASON_LABELS: Record<StokMinumanReason, string> = {
  penjualan: "Terjual",
  pembatalan: "Transaksi Dibatalkan",
  restock: "Stok Masuk",
  opening: "Selisih Opening",
  closing: "Selisih Closing",
  koreksi: "Koreksi Owner/Admin",
};

const WEEKDAYS = ["Sen", "Sel", "Rab", "Kam", "Jum", "Sab", "Min"];

/** 53 -> "2 dus + 5 pcs" */
function formatDus(qty: number) {
  const dus = Math.floor(qty / PCS_PER_DUS);
  const sisa = qty % PCS_PER_DUS;
  if (dus === 0) return `${sisa} pcs`;
  return sisa === 0 ? `${dus} dus` : `${dus} dus + ${sisa} pcs`;
}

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

function formatDate(dateStr: string, weekday: "short" | "long" = "short") {
  return new Date(`${dateStr}T12:00:00+07:00`).toLocaleDateString("id-ID", {
    timeZone: TZ,
    weekday,
    day: "2-digit",
    month: weekday === "long" ? "long" : "short",
    year: "numeric",
  });
}

function parseCount(value: string): number | null {
  if (value.trim() === "") return null;
  const n = Number(value);
  return Number.isInteger(n) && n >= 0 ? n : null;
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

function SesuaiBadge({ sesuai }: { sesuai: boolean }) {
  return sesuai ? (
    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700">
      <CheckCircle2 size={12} /> Sesuai
    </span>
  ) : (
    <span className="inline-flex items-center gap-1 rounded-full bg-red-50 px-2 py-0.5 text-xs font-semibold text-red-700">
      <XCircle size={12} /> Tidak sesuai
    </span>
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
  sesuai: boolean;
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
        sesuai: true,
        rows: [],
      };
      map.set(key, session);
    }
    session.rows.push(c);
    if (c.difference !== 0) session.sesuai = false;
  }
  for (const s of map.values()) {
    s.rows.sort((a, b) => ITEMS.indexOf(a.item) - ITEMS.indexOf(b.item));
  }
  return [...map.values()].sort((a, b) => b.created_at.localeCompare(a.created_at));
}

/** Status 1 cek yang dipakai bareng tampilan Kasir & Owner. */
interface TodayCheck {
  created_at: string;
  employeeName: string | null;
  sesuai: boolean;
  rows?: StokMinumanCek[];
}

const CHECK_SELECT = "*, employee:employees(full_name)";

export function StokMinumanScreen({
  employee,
  isAdmin,
  initialStocks,
  initialMutasi,
  initialChecks,
  initialStatuses,
  setupMissing,
}: {
  employee: Employee;
  isAdmin: boolean;
  initialStocks: StokMinuman[];
  initialMutasi: StokMinumanMutasi[];
  initialChecks: StokMinumanCek[];
  initialStatuses: StokMinumanStatus[];
  /** Nama file migration yang belum dijalankan, kalau ada. */
  setupMissing: string | null;
}) {
  const [stocks, setStocks] = useState(initialStocks);
  const [mutasi, setMutasi] = useState(initialMutasi);
  const [checks, setChecks] = useState(initialChecks);
  const [statuses, setStatuses] = useState(initialStatuses);
  const [tab, setTab] = useState<string>("cek");

  async function refresh() {
    const supabase = createClient();
    if (!isAdmin) {
      const { from, to } = getKasirStatusRange();
      const { data } = await supabase.rpc("stok_minuman_status_cek", { p_from: from, p_to: to });
      if (data) setStatuses(data);
      return;
    }
    const [s, m, c] = await Promise.all([
      supabase.from("stok_minuman").select("*").order("item"),
      supabase.from("stok_minuman_mutasi").select(CHECK_SELECT).order("created_at", { ascending: false }).limit(300),
      supabase.from("stok_minuman_cek").select(CHECK_SELECT).order("created_at", { ascending: false }).limit(120),
    ]);
    if (s.data) setStocks(s.data);
    if (m.data) setMutasi(m.data);
    if (c.data) setChecks(c.data);
  }

  const today = wibDateStr();
  const sessions = useMemo(() => groupChecks(checks), [checks]);

  // Cek pertama hari ini per jenis (Opening/Closing).
  const todayChecks = useMemo(() => {
    const result: Record<StokMinumanCheckType, TodayCheck | null> = { opening: null, closing: null };
    if (isAdmin) {
      for (const s of sessions) {
        if (s.check_date !== today) continue;
        result[s.check_type] = { created_at: s.created_at, employeeName: s.employeeName, sesuai: s.sesuai, rows: s.rows };
      }
    } else {
      for (const s of statuses) {
        if (s.check_date !== today) continue;
        result[s.check_type] = { created_at: s.created_at, employeeName: s.employee_name, sesuai: s.sesuai };
      }
    }
    return result;
  }, [isAdmin, sessions, statuses, today]);

  if (setupMissing) {
    return (
      <div className="mx-auto max-w-4xl p-4 md:p-6">
        <h1 className="mb-4 text-xl font-semibold text-slate-900">Stok Minuman</h1>
        <div className="flex gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
          <AlertTriangle size={18} className="mt-0.5 shrink-0" />
          <p>
            Database stok minuman belum disiapkan. Jalankan file{" "}
            <code className="font-mono">supabase/{setupMissing}</code> di Supabase SQL Editor dulu.
          </p>
        </div>
      </div>
    );
  }

  const tabs: { key: string; label: string }[] = isAdmin
    ? [
        { key: "cek", label: "Cek Harian" },
        { key: "tambah", label: "Tambah / Koreksi Stok" },
        { key: "kalender", label: "Kalender & Riwayat" },
        { key: "riwayat_stok", label: "Riwayat Stok" },
      ]
    : [
        { key: "cek", label: "Cek Harian" },
        { key: "tambah", label: "Tambah Stok" },
        { key: "riwayat", label: "Riwayat" },
      ];

  return (
    <div className="mx-auto max-w-4xl p-4 md:p-6">
      <h1 className="text-xl font-semibold text-slate-900">Stok Minuman</h1>
      <p className="mb-5 text-sm text-slate-500">
        {isAdmin
          ? "Khusus Aqua & Pucuk. Otomatis berkurang tiap terjual di Kasir (termasuk gratisan Full Paket)."
          : "Hitung Aqua & Pucuk yang ada, lalu setor angkanya pas Opening & Closing."}
      </p>

      {isAdmin && <StockCards stocks={stocks} mutasi={mutasi} checks={checks} />}

      {/* Status cek hari ini */}
      <div className="mb-5 grid grid-cols-2 gap-3">
        {CHECK_TYPES.map((type) => {
          const c = todayChecks[type];
          return (
            <div
              key={type}
              className={clsx(
                "rounded-xl border p-3",
                !c ? "border-slate-200 bg-white" : c.sesuai ? "border-emerald-200 bg-emerald-50" : "border-red-200 bg-red-50"
              )}
            >
              <p className="flex items-center gap-1.5 text-sm font-semibold text-slate-800">
                {c ? (
                  <CheckCircle2 size={16} className={c.sesuai ? "text-emerald-600" : "text-red-600"} />
                ) : (
                  <Circle size={16} className="text-slate-300" />
                )}
                {CHECK_LABELS[type]} hari ini
              </p>
              {c ? (
                <>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {formatTime(c.created_at)}
                    {c.employeeName ? ` · ${c.employeeName}` : ""}
                  </p>
                  <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1">
                    {c.rows ? (
                      c.rows.map((r) => (
                        <span key={r.id} className="flex items-center gap-1 text-xs text-slate-600">
                          {ITEM_LABELS[r.item]} <DiffBadge diff={r.difference} />
                        </span>
                      ))
                    ) : (
                      <SesuaiBadge sesuai={c.sesuai} />
                    )}
                  </div>
                </>
              ) : (
                <p className="mt-0.5 text-xs text-slate-400">Belum dicek</p>
              )}
            </div>
          );
        })}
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
          isAdmin={isAdmin}
          alreadyDone={{ opening: Boolean(todayChecks.opening), closing: Boolean(todayChecks.closing) }}
          onSaved={refresh}
        />
      )}
      {tab === "tambah" && (
        <div className="space-y-4">
          <RestockForm onSaved={refresh} />
          {isAdmin && (
            <KoreksiForm stockOf={(item) => stocks.find((s) => s.item === item)?.stock ?? 0} onSaved={refresh} />
          )}
        </div>
      )}
      {tab === "riwayat" && !isAdmin && <RiwayatKasir statuses={statuses} />}
      {tab === "kalender" && isAdmin && <KalenderCek refreshKey={checks} />}
      {tab === "riwayat_stok" && isAdmin && <RiwayatStok mutasi={mutasi} />}

      {!isAdmin && (
        <p className="mt-6 text-center text-xs text-slate-400">Login sebagai {employee.full_name}</p>
      )}
    </div>
  );
}

/* ---------------------------------- Owner/Admin: kotak stok ---------------------------------- */

function StockCards({
  stocks,
  mutasi,
  checks,
}: {
  stocks: StokMinuman[];
  mutasi: StokMinumanMutasi[];
  checks: StokMinumanCek[];
}) {
  const stockOf = (item: StokMinumanItem) => stocks.find((s) => s.item === item)?.stock ?? 0;

  const todayStats = useMemo(() => {
    const from = new Date(wibDayRangeIso(wibDateStr()).from).getTime();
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

  // Setoran karyawan gak ngubah stok sistem, jadi selisih di cek TERAKHIR = total
  // yang belum cocok sampai titik itu (gak dijumlah lagi biar gak dobel).
  const lastCheck = useMemo(() => {
    const result: Record<StokMinumanItem, StokMinumanCek | null> = { aqua: null, pucuk: null };
    for (const c of checks) {
      if (!result[c.item]) result[c.item] = c; // checks udah urut terbaru duluan
    }
    return result;
  }, [checks]);

  return (
    <div className="mb-4 grid grid-cols-2 gap-3">
      {ITEMS.map((item) => {
        const stock = stockOf(item);
        return (
          <div key={item} className="rounded-xl border border-slate-200 bg-white p-4">
            <p className="text-sm font-medium text-slate-500">{ITEM_LABELS[item]}</p>
            <p className={clsx("mt-1 text-3xl font-bold", stock < 0 ? "text-red-600" : "text-blue-600")}>
              {stock}
              <span className="ml-1 text-sm font-medium text-slate-400">pcs</span>
            </p>
            {stock >= PCS_PER_DUS && <p className="text-xs font-medium text-slate-500">= {formatDus(stock)}</p>}
            <p className="mt-1 text-xs text-slate-500">
              Hari ini: terjual {todayStats[item].sold} · masuk {todayStats[item].masuk}
            </p>
            {lastCheck[item] && (
              <div className="mt-2 border-t border-slate-100 pt-2 text-xs text-slate-500">
                <p>
                  Cek terakhir: {CHECK_LABELS[lastCheck[item].check_type]} {formatDate(lastCheck[item].check_date)},{" "}
                  {formatTime(lastCheck[item].created_at)}
                  {lastCheck[item].employee?.full_name ? ` · ${lastCheck[item].employee?.full_name}` : ""}
                </p>
                <p className="mt-1 flex items-center gap-1.5">
                  Disetor {lastCheck[item].physical_stock} vs sistem {lastCheck[item].system_stock}
                  <DiffBadge diff={lastCheck[item].difference} />
                </p>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

/* ---------------------------------- Form ---------------------------------- */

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

function CekHarianForm({
  isAdmin,
  alreadyDone,
  onSaved,
}: {
  isAdmin: boolean;
  alreadyDone: Record<StokMinumanCheckType, boolean>;
  onSaved: () => Promise<void>;
}) {
  const [chosenType, setChosenType] = useState<StokMinumanCheckType | null>(null);
  const [aqua, setAqua] = useState("");
  const [pucuk, setPucuk] = useState("");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);

  // Kasir cuma boleh isi sekali per jenis cek per hari.
  const isLocked = (t: StokMinumanCheckType) => !isAdmin && alreadyDone[t];
  const fallbackType: StokMinumanCheckType = alreadyDone.opening ? "closing" : "opening";
  const type = chosenType && !isLocked(chosenType) ? chosenType : fallbackType;
  const allLocked = isLocked("opening") && isLocked("closing");

  if (allLocked) {
    return (
      <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">
        <p className="flex items-center gap-2 font-semibold">
          <CheckCircle2 size={16} /> Opening &amp; Closing hari ini sudah diisi
        </p>
        <p className="mt-1 text-xs text-emerald-700">Angka yang sudah disetor tidak bisa diganti.</p>
      </div>
    );
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const aquaCount = parseCount(aqua);
    const pucukCount = parseCount(pucuk);
    if (aquaCount == null || pucukCount == null) {
      toast.error("Isi jumlah Aqua & Pucuk (angka bulat, minimal 0)");
      return;
    }

    const label = CHECK_LABELS[type];
    const confirmText = isAdmin
      ? alreadyDone[type]
        ? `${label} hari ini sudah pernah diisi. Simpan cek ulang?`
        : null
      : `Setor ${label}: Aqua ${aquaCount} pcs, Pucuk ${pucukCount} pcs?\n\nSetelah disimpan, angka TIDAK BISA diganti.`;
    if (confirmText && !confirm(confirmText)) return;

    setSaving(true);
    const supabase = createClient();
    const { data, error } = await supabase.rpc("stok_minuman_cek_harian", {
      p_type: type,
      p_aqua: aquaCount,
      p_pucuk: pucukCount,
      p_note: note.trim() || null,
    });

    if (error) {
      setSaving(false);
      toast.error("Gagal menyimpan: " + error.message);
      return;
    }

    await onSaved();
    setSaving(false);
    if (data === false) {
      toast.error(
        isAdmin
          ? `${label} tersimpan - ada selisih. Cek detailnya di kotak status.`
          : `${label} tersimpan. Angka TIDAK SESUAI dengan stok - Owner akan mengecek.`,
        { duration: 8000 }
      );
    } else if (data === true) {
      toast.success(`${label} tersimpan. Angka sesuai.`);
    } else {
      toast.success(`${label} tersimpan.`);
    }
    setAqua("");
    setPucuk("");
    setNote("");
    setChosenType(null);
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4 rounded-xl border border-slate-200 bg-white p-4">
      <div>
        <h2 className="text-sm font-semibold text-slate-700">Hitung Stok</h2>
        <p className="mt-0.5 text-xs text-slate-400">
          Hitung langsung Aqua &amp; Pucuk yang ada di toko/kulkas, lalu isi angkanya.
          {isAdmin && " Cek ini cuma dicocokkan, stok sistem tidak berubah (pakai Koreksi Stok untuk menyamakan)."}
          {!isAdmin && " Opening & Closing cuma bisa diisi sekali per hari dan tidak bisa diganti."}
        </p>
      </div>

      <div>
        <Label>Jenis Cek</Label>
        <div className="grid grid-cols-2 gap-2">
          {CHECK_TYPES.map((t) => (
            <button
              key={t}
              type="button"
              disabled={isLocked(t)}
              onClick={() => setChosenType(t)}
              className={clsx(
                "flex items-center justify-center gap-1 rounded-lg border px-3 py-2 text-sm font-medium",
                isLocked(t)
                  ? "cursor-not-allowed border-slate-200 bg-slate-50 text-slate-400"
                  : type === t
                    ? "border-blue-600 bg-blue-50 text-blue-700"
                    : "border-slate-200 text-slate-600 hover:bg-slate-50"
              )}
            >
              {isLocked(t) && <Lock size={13} />}
              {CHECK_LABELS[t]}
              {alreadyDone[t] && <span className="text-xs text-emerald-600">✓</span>}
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
        {saving ? "Menyimpan..." : `Setor ${CHECK_LABELS[type]}`}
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

    const autoNote = [dusCount > 0 ? `${dusCount} dus` : null, pcsCount > 0 ? `${pcsCount} pcs` : null]
      .filter(Boolean)
      .join(" + ");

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
          Setoran Opening/Closing karyawan gak ngubah stok sistem. Kalau lo udah cek dan mau menyamakan stok
          sistem dengan barang yang ada, isi di sini. Tercatat di Riwayat Stok.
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

/* ---------------------------------- Riwayat ---------------------------------- */

function RiwayatKasir({ statuses }: { statuses: StokMinumanStatus[] }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4">
      <h2 className="mb-1 text-sm font-semibold text-slate-700">Riwayat Setor 30 Hari Terakhir</h2>
      {statuses.length === 0 ? (
        <p className="py-10 text-center text-sm text-slate-400">Belum ada Opening/Closing.</p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {statuses.map((s) => (
            <li key={`${s.check_type}-${s.created_at}`} className="flex items-center justify-between gap-3 py-3 text-sm">
              <div className="min-w-0">
                <p className="truncate font-medium text-slate-800">
                  {CHECK_LABELS[s.check_type]} · {formatDate(s.check_date)}
                </p>
                <p className="truncate text-xs text-slate-400">
                  {formatTime(s.created_at)}
                  {s.employee_name ? ` · ${s.employee_name}` : ""}
                </p>
              </div>
              <SesuaiBadge sesuai={s.sesuai} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function CheckDetail({ session }: { session: CheckSession }) {
  return (
    <div className="rounded-lg border border-slate-200 p-3">
      <div className="mb-2 flex items-start justify-between gap-2">
        <div>
          <p className="text-sm font-semibold text-slate-800">{CHECK_LABELS[session.check_type]}</p>
          <p className="text-xs text-slate-400">
            {formatTime(session.created_at)}
            {session.employeeName ? ` · ${session.employeeName}` : ""}
            {session.note ? ` · ${session.note}` : ""}
          </p>
        </div>
        <SesuaiBadge sesuai={session.sesuai} />
      </div>
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-xs text-slate-400">
            <th className="py-1 font-medium">Barang</th>
            <th className="py-1 text-right font-medium">Sistem</th>
            <th className="py-1 text-right font-medium">Disetor</th>
            <th className="py-1 text-right font-medium">Selisih</th>
          </tr>
        </thead>
        <tbody>
          {session.rows.map((r) => (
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
  );
}

/** Kalender bulanan buat Owner: tiap tanggal ada tanda Opening (O) & Closing (C). */
function KalenderCek({ refreshKey }: { refreshKey: unknown }) {
  const today = wibDateStr();
  const [month, setMonth] = useState(today.slice(0, 7)); // "YYYY-MM"
  const [selected, setSelected] = useState(today);
  const [monthChecks, setMonthChecks] = useState<{ month: string; checks: StokMinumanCek[] } | null>(null);
  const [dayMutasi, setDayMutasi] = useState<{ date: string; rows: StokMinumanMutasi[] } | null>(null);

  const [year, monthNum] = month.split("-").map(Number);
  const daysInMonth = new Date(Date.UTC(year, monthNum, 0)).getUTCDate();
  const firstWeekday = (new Date(Date.UTC(year, monthNum - 1, 1)).getUTCDay() + 6) % 7; // Senin = 0
  const monthStart = `${month}-01`;
  const monthEnd = `${month}-${String(daysInMonth).padStart(2, "0")}`;

  useEffect(() => {
    let cancelled = false;
    createClient()
      .from("stok_minuman_cek")
      .select(CHECK_SELECT)
      .gte("check_date", monthStart)
      .lte("check_date", monthEnd)
      .order("created_at", { ascending: false })
      .then(({ data }) => {
        if (!cancelled) setMonthChecks({ month, checks: data ?? [] });
      });
    return () => {
      cancelled = true;
    };
  }, [month, monthStart, monthEnd, refreshKey]);

  useEffect(() => {
    let cancelled = false;
    const { from, to } = wibDayRangeIso(selected);
    createClient()
      .from("stok_minuman_mutasi")
      .select(CHECK_SELECT)
      .gte("created_at", from)
      .lte("created_at", to)
      .order("created_at", { ascending: false })
      .then(({ data }) => {
        if (!cancelled) setDayMutasi({ date: selected, rows: data ?? [] });
      });
    return () => {
      cancelled = true;
    };
  }, [selected, refreshKey]);

  const loading = monthChecks?.month !== month;
  const sessionsByDate = useMemo(() => {
    const map = new Map<string, CheckSession[]>();
    for (const s of groupChecks(monthChecks?.checks ?? [])) {
      const list = map.get(s.check_date) ?? [];
      list.push(s);
      map.set(s.check_date, list);
    }
    return map;
  }, [monthChecks]);

  function shiftMonth(delta: number) {
    const d = new Date(Date.UTC(year, monthNum - 1 + delta, 1));
    setMonth(d.toISOString().slice(0, 7));
  }

  const selectedSessions = [...(sessionsByDate.get(selected) ?? [])].sort((a, b) =>
    a.created_at.localeCompare(b.created_at)
  );
  const mutasiLoading = dayMutasi?.date !== selected;
  const dayRows = dayMutasi && !mutasiLoading ? dayMutasi.rows : [];
  const daySummary = ITEMS.map((item) => {
    let sold = 0;
    let masuk = 0;
    for (const m of dayRows) {
      if (m.item !== item) continue;
      if (m.reason === "penjualan" || m.reason === "pembatalan") sold -= m.change;
      if (m.reason === "restock") masuk += m.change;
    }
    return { item, sold, masuk };
  });

  function dotClass(s: CheckSession | undefined) {
    if (!s) return "bg-slate-100 text-slate-300";
    return s.sesuai ? "bg-emerald-500 text-white" : "bg-red-500 text-white";
  }

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-slate-200 bg-white p-4">
        <div className="mb-3 flex items-center justify-between">
          <button onClick={() => shiftMonth(-1)} className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100">
            <ChevronLeft size={18} />
          </button>
          <p className="text-sm font-semibold text-slate-800">
            {new Date(`${monthStart}T12:00:00+07:00`).toLocaleDateString("id-ID", {
              timeZone: TZ,
              month: "long",
              year: "numeric",
            })}
            {loading && <span className="ml-2 text-xs font-normal text-slate-400">memuat...</span>}
          </p>
          <button onClick={() => shiftMonth(1)} className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100">
            <ChevronRight size={18} />
          </button>
        </div>

        <div className="grid grid-cols-7 gap-1 text-center">
          {WEEKDAYS.map((w) => (
            <p key={w} className="py-1 text-[11px] font-medium text-slate-400">
              {w}
            </p>
          ))}
          {Array.from({ length: firstWeekday }).map((_, i) => (
            <div key={`empty-${i}`} />
          ))}
          {Array.from({ length: daysInMonth }).map((_, i) => {
            const date = `${month}-${String(i + 1).padStart(2, "0")}`;
            const daySessions = sessionsByDate.get(date) ?? [];
            // Ambil cek terakhir per jenis (kalau Owner sempat cek ulang).
            const opening = daySessions.find((s) => s.check_type === "opening");
            const closing = daySessions.find((s) => s.check_type === "closing");
            const isFuture = date > today;
            return (
              <button
                key={date}
                onClick={() => setSelected(date)}
                disabled={isFuture}
                className={clsx(
                  "flex flex-col items-center gap-1 rounded-lg border py-1.5 text-sm",
                  selected === date ? "border-blue-600 bg-blue-50" : "border-transparent hover:bg-slate-50",
                  isFuture && "opacity-40",
                  date === today && "font-bold text-blue-600"
                )}
              >
                {i + 1}
                <span className="flex gap-0.5">
                  <span className={clsx("flex h-4 w-4 items-center justify-center rounded text-[9px] font-bold", dotClass(opening))}>
                    O
                  </span>
                  <span className={clsx("flex h-4 w-4 items-center justify-center rounded text-[9px] font-bold", dotClass(closing))}>
                    C
                  </span>
                </span>
              </button>
            );
          })}
        </div>

        <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-500">
          <span>O = Opening · C = Closing</span>
          <span className="flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded bg-emerald-500" /> Sesuai
          </span>
          <span className="flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded bg-red-500" /> Tidak sesuai
          </span>
          <span className="flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded bg-slate-200" /> Belum dicek
          </span>
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-4">
        <h2 className="mb-3 text-sm font-semibold text-slate-800">{formatDate(selected, "long")}</h2>

        <div className="mb-4 grid grid-cols-2 gap-3">
          {daySummary.map((d) => (
            <div key={d.item} className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
              <p className="mb-0.5 text-sm font-semibold text-slate-800">{ITEM_LABELS[d.item]}</p>
              {mutasiLoading ? "memuat..." : `Terjual ${d.sold} · Masuk ${d.masuk}`}
            </div>
          ))}
        </div>

        {selectedSessions.length === 0 ? (
          <p className="py-6 text-center text-sm text-slate-400">
            {loading ? "Memuat..." : "Tidak ada Opening/Closing di tanggal ini."}
          </p>
        ) : (
          <div className="space-y-3">
            {selectedSessions.map((s) => (
              <CheckDetail key={s.key} session={s} />
            ))}
          </div>
        )}

        {!mutasiLoading && dayRows.length > 0 && (
          <div className="mt-4">
            <p className="mb-1 text-xs font-semibold text-slate-500">Pergerakan stok hari itu</p>
            <MutasiList mutasi={dayRows} />
          </div>
        )}
      </div>
    </div>
  );
}

function MutasiList({ mutasi }: { mutasi: StokMinumanMutasi[] }) {
  return (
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
            <p className="text-xs text-slate-400">sisa {m.stock_after}</p>
          </div>
        </li>
      ))}
    </ul>
  );
}

function RiwayatStok({ mutasi }: { mutasi: StokMinumanMutasi[] }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4">
      {mutasi.length === 0 ? (
        <p className="py-10 text-center text-sm text-slate-400">Belum ada pergerakan stok.</p>
      ) : (
        <MutasiList mutasi={mutasi} />
      )}
    </div>
  );
}
