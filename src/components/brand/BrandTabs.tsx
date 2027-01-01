"use client";

import clsx from "clsx";
import { BRAND_LABELS, type BrandFilter } from "@/lib/utils/brand";

/** Pilihan Semua / Naslur / Moyu - warnanya sama dengan di Kasir. */
export function BrandTabs({
  value,
  onChange,
  className,
}: {
  value: BrandFilter;
  onChange: (b: BrandFilter) => void;
  className?: string;
}) {
  return (
    <div className={clsx("inline-flex rounded-xl bg-slate-100 p-1", className)}>
      {(["all", "naslur", "moyu"] as const).map((b) => (
        <button
          key={b}
          onClick={() => onChange(b)}
          className={clsx(
            "rounded-lg px-4 py-1.5 text-sm font-bold transition",
            value === b
              ? b === "naslur"
                ? "bg-orange-500 text-white shadow-sm"
                : b === "moyu"
                  ? "bg-pink-500 text-white shadow-sm"
                  : "bg-white text-slate-900 shadow-sm"
              : "text-slate-500 hover:text-slate-800"
          )}
        >
          {b === "all" ? "Semua" : BRAND_LABELS[b]}
        </button>
      ))}
    </div>
  );
}

/** Label kecil N / M di daftar transaksi. */
export function BrandBadge({ brand }: { brand: "naslur" | "moyu" }) {
  return (
    <span
      className={clsx(
        "inline-flex rounded-md px-1.5 py-0.5 text-[10px] font-bold uppercase",
        brand === "naslur" ? "bg-orange-100 text-orange-700" : "bg-pink-100 text-pink-700"
      )}
    >
      {BRAND_LABELS[brand]}
    </span>
  );
}
