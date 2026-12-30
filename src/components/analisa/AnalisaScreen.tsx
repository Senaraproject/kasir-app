"use client";

import { useMemo, useState } from "react";
import clsx from "clsx";
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  CheckCircle2,
  Info,
  Lightbulb,
  Minus,
  TrendingDown,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { formatRupiah } from "@/lib/utils/currency";
import { PAYMENT_LABELS } from "@/lib/printer/receipt";
import { TrendChart } from "@/components/analisa/TrendChart";
import { buatInsight } from "@/components/analisa/insights";
import type { AnalisaData, Insight, InsightTone } from "@/components/analisa/types";
import {
  HARI_PENDEK,
  HARI,
  autoGrain,
  formatPct,
  formatTanggal,
  jamLabel,
  labelPeriodePanjang,
  pctChange,
  rupiahRingkas,
  todayWib,
  presetRange,
  type PresetKey,
} from "@/components/analisa/format";


const PRESETS: { key: Exclude<PresetKey, "custom">; label: string }[] = [
  { key: "7d", label: "7 Hari" },
  { key: "30d", label: "30 Hari" },
  { key: "bulan", label: "Bulan Ini" },
  { key: "90d", label: "3 Bulan" },
  { key: "tahun", label: "Tahun Ini" },
  { key: "12b", label: "12 Bulan" },
];


/* ------------------------------ Kecil-kecil ------------------------------ */

function Delta({ cur, prev, invert = false }: { cur: number; prev: number; invert?: boolean }) {
  const p = pctChange(cur, prev);
  if (p == null) return <span className="text-xs text-slate-400">belum ada pembanding</span>;
  const flat = Math.abs(p) < 0.5;
  const up = p > 0;
  const good = invert ? !up : up;
  return (
    <span
      className={clsx(
        "inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-xs font-semibold",
        flat ? "bg-slate-100 text-slate-600" : good ? "bg-emerald-50 text-emerald-700" : "bg-red-50 text-red-700"
      )}
    >
      {flat ? <Minus size={12} /> : up ? <ArrowUpRight size={13} /> : <ArrowDownRight size={13} />}
      {flat ? "0%" : formatPct(p)}
    </span>
  );
}

function StatTile({
  label,
  value,
  cur,
  prev,
  hint,
}: {
  label: string;
  value: string;
  cur: number;
  prev: number;
  hint?: string;
}) {
  return (
    <div className="rounded-2xl bg-white p-4 ring-1 ring-slate-200/80">
      <p className="text-xs font-medium text-slate-500">{label}</p>
      <p className="mt-1.5 text-2xl font-bold tracking-tight text-slate-900">{value}</p>
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        <Delta cur={cur} prev={prev} />
        {hint && <span className="text-[11px] text-slate-400">{hint}</span>}
      </div>
    </div>
  );
}

const TONE: Record<InsightTone, { icon: typeof Info; label: string; cls: string; iconCls: string }> = {
  good: { icon: CheckCircle2, label: "Bagus", cls: "bg-emerald-50 text-emerald-800", iconCls: "text-emerald-600" },
  bad: { icon: TrendingDown, label: "Perlu perhatian", cls: "bg-red-50 text-red-800", iconCls: "text-red-600" },
  warning: { icon: AlertTriangle, label: "Waspada", cls: "bg-amber-50 text-amber-800", iconCls: "text-amber-600" },
  info: { icon: Info, label: "Info", cls: "bg-slate-100 text-slate-700", iconCls: "text-slate-500" },
};

function InsightCard({ insight }: { insight: Insight }) {
  const t = TONE[insight.tone];
  return (
    <div className="flex flex-col rounded-2xl bg-white p-4 ring-1 ring-slate-200/80">
      <span className={clsx("mb-2 inline-flex w-fit items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-semibold", t.cls)}>
        <t.icon size={12} className={t.iconCls} />
        {t.label}
      </span>
      <p className="font-semibold leading-snug text-slate-900">{insight.title}</p>
      <p className="mt-1 text-sm leading-relaxed text-slate-600">{insight.detail}</p>
      {insight.saran && (
        <p className="mt-3 flex gap-2 rounded-xl bg-blue-50/70 p-2.5 text-sm leading-relaxed text-slate-700">
          <Lightbulb size={16} className="mt-0.5 shrink-0 text-blue-600" />
          <span>{insight.saran}</span>
        </p>
      )}
    </div>
  );
}

function Card({ title, sub, right, children }: { title: string; sub?: string; right?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl bg-white p-4 ring-1 ring-slate-200/80 md:p-5">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="font-semibold text-slate-900">{title}</h2>
          {sub && <p className="text-xs text-slate-500">{sub}</p>}
        </div>
        {right}
      </div>
      {children}
    </section>
  );
}

function Segmented<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: { key: T; label: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <div className="inline-flex rounded-xl bg-slate-100 p-1">
      {options.map((o) => (
        <button
          key={o.key}
          onClick={() => onChange(o.key)}
          className={clsx(
            "rounded-lg px-3 py-1 text-xs font-semibold transition",
            value === o.key ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-800"
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Batang horizontal berurutan, satu warna (bukan warna per item). */
function RankBars({
  rows,
}: {
  rows: { label: string; sub?: string; value: number; display: string; delta?: React.ReactNode }[];
}) {
  const max = Math.max(...rows.map((r) => r.value), 1);
  return (
    <ol className="space-y-3">
      {rows.map((r, i) => (
        <li key={`${r.label}-${i}`} className="grid grid-cols-[1.5rem_1fr] items-start gap-2">
          <span className="pt-0.5 text-xs font-semibold tabular-nums text-slate-400">{i + 1}</span>
          <div className="min-w-0">
            <div className="flex items-baseline justify-between gap-2">
              <p className="truncate text-sm font-medium text-slate-800">
                {r.label}
                {r.sub && <span className="ml-1.5 text-xs font-normal text-slate-400">{r.sub}</span>}
              </p>
              <span className="flex shrink-0 items-center gap-1.5 text-sm font-semibold tabular-nums text-slate-900">
                {r.display}
                {r.delta}
              </span>
            </div>
            <div className="mt-1.5 h-2 w-full rounded-full bg-slate-100">
              <div
                className="h-2 rounded-full bg-[#257de0]"
                style={{ width: `${Math.max((r.value / max) * 100, r.value > 0 ? 2 : 0)}%` }}
              />
            </div>
          </div>
        </li>
      ))}
    </ol>
  );
}

/* --------------------------- Peta jam ramai --------------------------- */

const HEAT_STEPS = ["bg-slate-100", "bg-blue-100", "bg-blue-200", "bg-blue-400", "bg-blue-600", "bg-blue-800"];

function heatClass(v: number, max: number) {
  if (v <= 0 || max <= 0) return HEAT_STEPS[0];
  const r = v / max;
  if (r <= 0.2) return HEAT_STEPS[1];
  if (r <= 0.4) return HEAT_STEPS[2];
  if (r <= 0.6) return HEAT_STEPS[3];
  if (r <= 0.8) return HEAT_STEPS[4];
  return HEAT_STEPS[5];
}

function Heatmap({ jam }: { jam: AnalisaData["jam"] }) {
  const [hover, setHover] = useState<{ hari: number; jam: number; transaksi: number; omzet: number } | null>(null);
  const cell = new Map(jam.map((j) => [`${j.hari}-${j.jam}`, j]));
  const hours = jam.map((j) => j.jam);
  const minH = hours.length ? Math.min(...hours) : 8;
  const maxH = hours.length ? Math.max(...hours) : 22;
  const range = Array.from({ length: maxH - minH + 1 }, (_, i) => minH + i);
  const max = Math.max(...jam.map((j) => j.transaksi), 0);

  return (
    <div>
      <p className="mb-3 h-5 text-sm text-slate-600">
        {hover ? (
          <>
            <span className="font-semibold text-slate-900">
              {HARI[hover.hari]} {jamLabel(hover.jam)}–{jamLabel(hover.jam + 1)}
            </span>
            {" · "}
            {hover.transaksi} transaksi · {rupiahRingkas(hover.omzet)}
          </>
        ) : (
          <span className="text-slate-400">Arahkan / ketuk kotak untuk lihat detail</span>
        )}
      </p>
      <div className="overflow-x-auto">
        <table className="border-separate border-spacing-[3px]">
          <thead>
            <tr>
              <th />
              {range.map((h) => (
                <th key={h} className="w-7 text-center text-[10px] font-medium text-slate-400">
                  {h % 2 === 0 ? String(h).padStart(2, "0") : ""}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {[1, 2, 3, 4, 5, 6, 7].map((d) => (
              <tr key={d}>
                <th className="pr-2 text-left text-xs font-medium text-slate-500">{HARI_PENDEK[d]}</th>
                {range.map((h) => {
                  const c = cell.get(`${d}-${h}`);
                  const n = c?.transaksi ?? 0;
                  const label = `${HARI[d]} ${jamLabel(h)}: ${n} transaksi`;
                  return (
                    <td key={h} className="p-0">
                      <button
                        type="button"
                        aria-label={label}
                        title={label}
                        onMouseEnter={() => setHover({ hari: d, jam: h, transaksi: n, omzet: c?.omzet ?? 0 })}
                        onFocus={() => setHover({ hari: d, jam: h, transaksi: n, omzet: c?.omzet ?? 0 })}
                        onClick={() => setHover({ hari: d, jam: h, transaksi: n, omzet: c?.omzet ?? 0 })}
                        className={clsx(
                          "block h-7 w-7 rounded-[5px] transition hover:ring-2 hover:ring-slate-900",
                          heatClass(n, max),
                          hover?.hari === d && hover?.jam === h && "ring-2 ring-slate-900"
                        )}
                      />
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="mt-3 flex items-center gap-2 text-[11px] text-slate-500">
        Sepi
        {HEAT_STEPS.map((c) => (
          <span key={c} className={clsx("h-3 w-5 rounded-sm", c)} />
        ))}
        Ramai
        <span className="ml-1 text-slate-400">(jumlah transaksi)</span>
      </div>
    </div>
  );
}

/* --------------------------------- Layar --------------------------------- */

export function AnalisaScreen({
  initialData,
  initialPreset,
  initialError,
}: {
  initialData: AnalisaData | null;
  initialPreset: Exclude<PresetKey, "custom">;
  initialError: string | null;
}) {
  const [data, setData] = useState(initialData);
  const [error, setError] = useState(initialError);
  const [preset, setPreset] = useState<PresetKey>(initialPreset);
  const [loading, setLoading] = useState(false);
  const [custom, setCustom] = useState(() => presetRange(initialPreset));
  const [produkBy, setProdukBy] = useState<"omzet" | "qty">("omzet");
  const [showAllProduk, setShowAllProduk] = useState(false);
  const [trendView, setTrendView] = useState<"grafik" | "tabel">("grafik");
  const [brand, setBrand] = useState<"all" | "naslur" | "moyu">("all");

  async function load(from: string, to: string, brandKey = brand) {
    setLoading(true);
    const { data: res, error: err } = await createClient().rpc("analisa_bisnis", {
      p_from: from,
      p_to: to,
      p_grain: autoGrain(from, to),
      // p_brand baru ada setelah migration 020 - dikirim cuma kalau difilter.
      ...(brandKey === "all" ? {} : { p_brand: brandKey }),
    });
    setLoading(false);
    if (err) {
      setError(err.message);
      return;
    }
    setError(null);
    setData(res as AnalisaData);
    setShowAllProduk(false);
  }

  function pickBrand(next: "all" | "naslur" | "moyu") {
    setBrand(next);
    load(data?.periode.from ?? custom.from, data?.periode.to ?? custom.to, next);
  }

  function pickPreset(key: Exclude<PresetKey, "custom">) {
    setPreset(key);
    const r = presetRange(key);
    setCustom(r);
    load(r.from, r.to);
  }

  const insights = useMemo(() => (data ? buatInsight(data) : []), [data]);

  const produkRows = useMemo(() => {
    if (!data) return [];
    const list = data.produk.filter((p) => p.qty > 0);
    return [...list].sort((a, b) => (produkBy === "omzet" ? b.omzet - a.omzet : b.qty - a.qty));
  }, [data, produkBy]);

  const header = (
    <div className="mb-6 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">Analisa Bisnis</h1>
        <p className="text-sm text-slate-500">
          {data
            ? `${formatTanggal(data.periode.from)} – ${formatTanggal(data.periode.to)} · dibandingkan dengan ${formatTanggal(
                data.periode.prev_from
              )} – ${formatTanggal(data.periode.prev_to)}`
            : "Perkembangan penjualan & menu"}
        </p>
      </div>
      <div className="flex flex-col gap-2">
        <div className="inline-flex self-start rounded-xl bg-slate-100 p-1 lg:self-end">
          {(["all", "naslur", "moyu"] as const).map((b) => (
            <button
              key={b}
              onClick={() => pickBrand(b)}
              disabled={loading}
              className={clsx(
                "rounded-lg px-4 py-1.5 text-sm font-semibold transition",
                brand === b ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-800"
              )}
            >
              {b === "all" ? "Semua" : b === "naslur" ? "Naslur" : "Moyu"}
            </button>
          ))}
        </div>
        <div className="no-scrollbar flex gap-1.5 overflow-x-auto">
          {PRESETS.map((p) => (
            <button
              key={p.key}
              onClick={() => pickPreset(p.key)}
              disabled={loading}
              className={clsx(
                "shrink-0 rounded-xl px-3 py-1.5 text-sm font-semibold transition",
                preset === p.key ? "bg-slate-900 text-white" : "bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50"
              )}
            >
              {p.label}
            </button>
          ))}
        </div>
        <form
          className="flex items-center gap-1.5 text-sm"
          onSubmit={(e) => {
            e.preventDefault();
            if (custom.from > custom.to) return;
            setPreset("custom");
            load(custom.from, custom.to);
          }}
        >
          <input
            type="date"
            value={custom.from}
            max={custom.to}
            onChange={(e) => setCustom((c) => ({ ...c, from: e.target.value }))}
            className="rounded-lg bg-white px-2 py-1 text-slate-700 ring-1 ring-slate-200"
          />
          <span className="text-slate-400">–</span>
          <input
            type="date"
            value={custom.to}
            min={custom.from}
            max={todayWib()}
            onChange={(e) => setCustom((c) => ({ ...c, to: e.target.value }))}
            className="rounded-lg bg-white px-2 py-1 text-slate-700 ring-1 ring-slate-200"
          />
          <button
            type="submit"
            disabled={loading}
            className={clsx(
              "rounded-lg px-3 py-1 font-semibold transition",
              preset === "custom" ? "bg-slate-900 text-white" : "bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50"
            )}
          >
            Terapkan
          </button>
        </form>
      </div>
    </div>
  );

  if (error && !data) {
    const missing = /analisa_bisnis/.test(error) && /(find|exist|schema cache)/i.test(error);
    return (
      <div className="mx-auto max-w-6xl p-4 md:p-6">
        {header}
        <div className="flex gap-3 rounded-2xl bg-amber-50 p-4 text-sm text-amber-800 ring-1 ring-amber-200">
          <AlertTriangle size={18} className="mt-0.5 shrink-0" />
          <p>
            {missing ? (
              <>
                Database analisa belum disiapkan. Jalankan file{" "}
                <code className="font-mono">supabase/migration_019_analisa_bisnis.sql</code> di Supabase SQL Editor dulu.
              </>
            ) : (
              <>Gagal memuat analisa: {error}</>
            )}
          </p>
        </div>
      </div>
    );
  }

  if (!data) return null;

  const cur = data.ringkasan;
  const prev = data.ringkasan_prev;
  const aov = cur.transaksi ? cur.omzet / cur.transaksi : 0;
  const aovPrev = prev.transaksi ? prev.omzet / prev.transaksi : 0;
  const totalProdukOmzet = produkRows.reduce((s, p) => s + p.omzet, 0);
  const shownProduk = showAllProduk ? produkRows : produkRows.slice(0, 10);

  return (
    <div className={clsx("mx-auto max-w-6xl p-4 transition-opacity md:p-6", loading && "pointer-events-none opacity-60")}>
      {header}
      {error && (
        <p className="mb-4 rounded-xl bg-red-50 p-3 text-sm text-red-700 ring-1 ring-red-200">Gagal memuat: {error}</p>
      )}

      {/* Angka utama */}
      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="Omzet" value={rupiahRingkas(cur.omzet)} cur={cur.omzet} prev={prev.omzet} hint={formatRupiah(cur.omzet)} />
        <StatTile label="Transaksi" value={cur.transaksi.toLocaleString("id-ID")} cur={cur.transaksi} prev={prev.transaksi} />
        <StatTile label="Rata-rata per transaksi" value={rupiahRingkas(aov)} cur={aov} prev={aovPrev} />
        <StatTile label="Porsi / item terjual" value={cur.item.toLocaleString("id-ID")} cur={cur.item} prev={prev.item} />
      </div>

      {/* Analisa otomatis */}
      <div className="mb-6">
        <div className="mb-3 flex items-center gap-2">
          <Lightbulb size={18} className="text-blue-600" />
          <h2 className="font-semibold text-slate-900">Analisa & Saran</h2>
          <span className="text-xs text-slate-400">dibuat otomatis dari data penjualan</span>
        </div>
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {insights.map((ins, i) => (
            <InsightCard key={i} insight={ins} />
          ))}
        </div>
      </div>

      <div className="mb-6">
        <Card
          title="Perkembangan Omzet"
          sub={data.periode.grain === "day" ? "Per hari" : data.periode.grain === "week" ? "Per minggu" : "Per bulan"}
          right={
            <Segmented
              value={trendView}
              onChange={setTrendView}
              options={[
                { key: "grafik", label: "Grafik" },
                { key: "tabel", label: "Tabel" },
              ]}
            />
          }
        >
          {trendView === "grafik" ? (
            <TrendChart seri={data.seri} grain={data.periode.grain} />
          ) : (
            <div className="max-h-[280px] overflow-y-auto">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-white">
                  <tr className="text-left text-xs text-slate-400">
                    <th className="py-1.5 font-medium">Periode</th>
                    <th className="py-1.5 text-right font-medium">Transaksi</th>
                    <th className="py-1.5 text-right font-medium">Omzet</th>
                  </tr>
                </thead>
                <tbody>
                  {[...data.seri].reverse().map((s) => (
                    <tr key={s.periode} className="border-t border-slate-100">
                      <td className="py-1.5 text-slate-700">{labelPeriodePanjang(s.periode, data.periode.grain)}</td>
                      <td className="py-1.5 text-right tabular-nums text-slate-600">{s.transaksi.toLocaleString("id-ID")}</td>
                      <td className="py-1.5 text-right font-medium tabular-nums text-slate-900">{formatRupiah(s.omzet)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>

      <div className="mb-6 grid gap-6 lg:grid-cols-5">
        <div className="lg:col-span-3">
          <Card
            title="Menu Paling Diminati"
            sub="Dibandingkan dengan periode sebelumnya · menu gratis/bonus tidak dihitung"
            right={
              <Segmented
                value={produkBy}
                onChange={setProdukBy}
                options={[
                  { key: "omzet", label: "Omzet" },
                  { key: "qty", label: "Porsi" },
                ]}
              />
            }
          >
            {produkRows.length === 0 ? (
              <p className="py-8 text-center text-sm text-slate-400">Belum ada menu terjual.</p>
            ) : (
              <>
                <RankBars
                  rows={shownProduk.map((p) => ({
                    label: p.nama,
                    sub:
                      produkBy === "omzet"
                        ? `${p.qty.toLocaleString("id-ID")} porsi · ${formatPct(totalProdukOmzet ? (p.omzet / totalProdukOmzet) * 100 : 0)}`
                        : rupiahRingkas(p.omzet),
                    value: produkBy === "omzet" ? p.omzet : p.qty,
                    display: produkBy === "omzet" ? rupiahRingkas(p.omzet) : `${p.qty.toLocaleString("id-ID")}`,
                    delta:
                      produkBy === "omzet" ? (
                        <Delta cur={p.omzet} prev={p.omzet_prev} />
                      ) : (
                        <Delta cur={p.qty} prev={p.qty_prev} />
                      ),
                  }))}
                />
                {produkRows.length > 10 && (
                  <button
                    onClick={() => setShowAllProduk((v) => !v)}
                    className="mt-4 w-full rounded-xl bg-slate-50 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-100"
                  >
                    {showAllProduk ? "Tampilkan 10 teratas" : `Lihat semua (${produkRows.length} menu)`}
                  </button>
                )}
              </>
            )}
          </Card>
        </div>

        <div className="space-y-6 lg:col-span-2">
          <Card title="Metode Pembayaran" sub="Berdasarkan omzet">
            {data.pembayaran.length === 0 ? (
              <p className="py-6 text-center text-sm text-slate-400">Belum ada data.</p>
            ) : (
              <RankBars
                rows={data.pembayaran.map((p) => ({
                  label: PAYMENT_LABELS[p.metode] ?? p.metode,
                  sub: `${p.transaksi} trx`,
                  value: p.omzet,
                  display: rupiahRingkas(p.omzet),
                }))}
              />
            )}
          </Card>

          <Card title="Menu Tidak Terjual" sub="Menu aktif yang sama sekali belum laku di periode ini">
            {data.tidak_terjual.length === 0 ? (
              <p className="flex items-center gap-2 py-2 text-sm text-emerald-700">
                <CheckCircle2 size={16} /> Semua menu terjual minimal sekali.
              </p>
            ) : (
              <ul className="max-h-60 divide-y divide-slate-100 overflow-y-auto">
                {data.tidak_terjual.map((p) => (
                  <li key={p.nama} className="flex items-center justify-between gap-2 py-2 text-sm">
                    <span className="min-w-0 truncate text-slate-800">
                      {p.nama}
                      {p.kategori && <span className="ml-1.5 text-xs text-slate-400">{p.kategori}</span>}
                    </span>
                    <span className="shrink-0 tabular-nums text-slate-500">{formatRupiah(p.harga)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>

      <Card title="Jam & Hari Paling Ramai" sub="Jumlah transaksi per jam, per hari dalam seminggu">
        <Heatmap jam={data.jam} />
      </Card>
    </div>
  );
}
