"use client";

import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from "recharts";
import { formatRupiah } from "@/lib/utils/currency";
import type { AnalisaData, Grain } from "@/components/analisa/types";
import { labelPeriode, labelPeriodePanjang } from "@/components/analisa/format";

/** Satu seri (omzet) -> satu warna, tanpa legenda. Slot 1 palet tervalidasi. */
const SERIES_1 = "#257de0";
const GRID = "#e2e8f0";
const AXIS_TEXT = "#64748b";

function axisRupiah(v: number) {
  if (v >= 1_000_000) return `${(v / 1_000_000).toLocaleString("id-ID", { maximumFractionDigits: 1 })}jt`;
  if (v >= 1_000) return `${Math.round(v / 1_000)}rb`;
  return String(v);
}

interface TooltipProps {
  active?: boolean;
  payload?: { payload: { periode: string; omzet: number; transaksi: number } }[];
  grain: Grain;
}

function TrendTooltip({ active, payload, grain }: TooltipProps) {
  if (!active || !payload?.length) return null;
  const d = payload[0].payload;
  return (
    <div className="rounded-xl bg-white px-3 py-2 text-xs shadow-lg ring-1 ring-slate-200">
      <p className="mb-1 font-semibold text-slate-800">{labelPeriodePanjang(d.periode, grain)}</p>
      <p className="text-slate-600">
        Omzet <span className="font-semibold text-slate-900">{formatRupiah(d.omzet)}</span>
      </p>
      <p className="text-slate-600">
        Transaksi <span className="font-semibold text-slate-900">{d.transaksi.toLocaleString("id-ID")}</span>
      </p>
    </div>
  );
}

export function TrendChart({ seri, grain }: { seri: AnalisaData["seri"]; grain: Grain }) {
  return (
    <ResponsiveContainer width="100%" height={280}>
      <BarChart data={seri} margin={{ top: 8, right: 8, left: 0, bottom: 0 }} barCategoryGap="20%">
        <CartesianGrid vertical={false} stroke={GRID} />
        <XAxis
          dataKey="periode"
          tickFormatter={(v: string) => labelPeriode(v, grain)}
          tick={{ fontSize: 11, fill: AXIS_TEXT }}
          axisLine={false}
          tickLine={false}
          minTickGap={12}
        />
        <YAxis
          tickFormatter={axisRupiah}
          tick={{ fontSize: 11, fill: AXIS_TEXT }}
          axisLine={false}
          tickLine={false}
          width={48}
        />
        <Tooltip cursor={{ fill: "rgba(37,125,224,0.08)" }} content={<TrendTooltip grain={grain} />} />
        <Bar dataKey="omzet" fill={SERIES_1} radius={[4, 4, 0, 0]} maxBarSize={36} />
      </BarChart>
    </ResponsiveContainer>
  );
}
