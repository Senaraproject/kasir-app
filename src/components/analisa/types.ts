export type Grain = "day" | "week" | "month";

export interface Ringkasan {
  omzet: number;
  transaksi: number;
  diskon: number;
  transaksi_member: number;
  item: number;
}

export interface AnalisaData {
  periode: { from: string; to: string; prev_from: string; prev_to: string; grain: Grain };
  ringkasan: Ringkasan;
  ringkasan_prev: Ringkasan;
  seri: { periode: string; omzet: number; transaksi: number }[];
  /** hari: 1 = Senin ... 7 = Minggu (ISO) */
  jam: { hari: number; jam: number; omzet: number; transaksi: number }[];
  pembayaran: { metode: string; omzet: number; transaksi: number }[];
  produk: { nama: string; kategori: string | null; qty: number; omzet: number; qty_prev: number; omzet_prev: number }[];
  tidak_terjual: { nama: string; kategori: string | null; harga: number }[];
}

export type InsightTone = "good" | "bad" | "warning" | "info";

export interface Insight {
  tone: InsightTone;
  title: string;
  detail: string;
  saran?: string;
}
