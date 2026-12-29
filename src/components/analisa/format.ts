import type { Grain } from "@/components/analisa/types";

export const TZ = "Asia/Jakarta";

export const HARI = ["", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu", "Minggu"];
export const HARI_PENDEK = ["", "Sen", "Sel", "Rab", "Kam", "Jum", "Sab", "Min"];

/** "YYYY-MM-DD" hari ini versi WIB. */
export function todayWib(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(
    new Date()
  );
}

export function addDays(dateStr: string, n: number): string {
  const d = new Date(`${dateStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000) + 1;
}

/** Hari dalam seminggu (1 = Senin ... 7 = Minggu) buat tanggal polos. */
export function isoWeekday(dateStr: string): number {
  const d = new Date(`${dateStr}T00:00:00Z`).getUTCDay();
  return d === 0 ? 7 : d;
}

/** Rentang panjang dibikin per minggu/bulan biar grafiknya gak kepadetan. */
export function autoGrain(from: string, to: string): Grain {
  const days = daysBetween(from, to);
  if (days <= 45) return "day";
  if (days <= 180) return "week";
  return "month";
}

function fmt(dateStr: string, opts: Intl.DateTimeFormatOptions) {
  return new Date(`${dateStr}T12:00:00Z`).toLocaleDateString("id-ID", { timeZone: "UTC", ...opts });
}

export function formatTanggal(dateStr: string) {
  return fmt(dateStr, { day: "numeric", month: "short", year: "numeric" });
}

/** Label sumbu X grafik tren. */
export function labelPeriode(dateStr: string, grain: Grain) {
  if (grain === "month") return fmt(dateStr, { month: "short", year: "2-digit" });
  return fmt(dateStr, { day: "numeric", month: "short" });
}

/** Label lengkap di tooltip. */
export function labelPeriodePanjang(dateStr: string, grain: Grain) {
  if (grain === "month") return fmt(dateStr, { month: "long", year: "numeric" });
  if (grain === "week") return `Minggu ${fmt(dateStr, { day: "numeric", month: "short" })} – ${fmt(addDays(dateStr, 6), { day: "numeric", month: "short", year: "numeric" })}`;
  return fmt(dateStr, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
}

/** Rp 1,2 jt / Rp 350 rb - buat angka yang sempit tempatnya. */
export function rupiahRingkas(n: number) {
  const abs = Math.abs(n);
  const sign = n < 0 ? "-" : "";
  if (abs >= 1_000_000_000) return `${sign}Rp ${(abs / 1_000_000_000).toLocaleString("id-ID", { maximumFractionDigits: 1 })} M`;
  if (abs >= 1_000_000) return `${sign}Rp ${(abs / 1_000_000).toLocaleString("id-ID", { maximumFractionDigits: 1 })} jt`;
  if (abs >= 1_000) return `${sign}Rp ${(abs / 1_000).toLocaleString("id-ID", { maximumFractionDigits: 0 })} rb`;
  return `${sign}Rp ${abs.toLocaleString("id-ID")}`;
}

/** Persen perubahan; null kalau periode sebelumnya kosong. */
export function pctChange(cur: number, prev: number): number | null {
  if (!prev) return null;
  return ((cur - prev) / prev) * 100;
}

export function formatPct(p: number) {
  const r = Math.abs(p) >= 10 ? Math.round(Math.abs(p)) : Math.round(Math.abs(p) * 10) / 10;
  return `${r.toLocaleString("id-ID")}%`;
}

export function jamLabel(h: number) {
  return `${String(h).padStart(2, "0")}.00`;
}

export type PresetKey = "7d" | "30d" | "bulan" | "90d" | "tahun" | "12b" | "custom";

/** Rentang tanggal (WIB) tiap tombol periode. */
export function presetRange(key: Exclude<PresetKey, "custom">): { from: string; to: string } {
  const today = todayWib();
  switch (key) {
    case "7d":
      return { from: addDays(today, -6), to: today };
    case "30d":
      return { from: addDays(today, -29), to: today };
    case "bulan":
      return { from: `${today.slice(0, 7)}-01`, to: today };
    case "90d":
      return { from: addDays(today, -89), to: today };
    case "tahun":
      return { from: `${today.slice(0, 4)}-01-01`, to: today };
    case "12b": {
      const [y, m] = today.split("-").map(Number);
      const d = new Date(Date.UTC(y, m - 1 - 11, 1));
      return { from: d.toISOString().slice(0, 10), to: today };
    }
  }
}
