/** Semua tanggal Stok Minuman pakai kalender WIB (toko di Asia/Jakarta). */
export const TZ = "Asia/Jakarta";

/** "YYYY-MM-DD" versi WIB. */
export function wibDateStr(date: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

/** Geser tanggal "YYYY-MM-DD" sebanyak n hari (kalender polos, tanpa zona waktu). */
export function addDays(dateStr: string, n: number): string {
  const d = new Date(`${dateStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Rentang status yang ditampilin ke Kasir: 30 hari terakhir. */
export function getKasirStatusRange(): { from: string; to: string } {
  const to = wibDateStr();
  return { from: addDays(to, -30), to };
}

/** Rentang UTC buat 1 tanggal WIB - dipakai filter created_at. */
export function wibDayRangeIso(dateStr: string): { from: string; to: string } {
  return {
    from: new Date(`${dateStr}T00:00:00+07:00`).toISOString(),
    to: new Date(`${dateStr}T23:59:59.999+07:00`).toISOString(),
  };
}
