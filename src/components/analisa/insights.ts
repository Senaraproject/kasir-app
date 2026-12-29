import { PAYMENT_LABELS } from "@/lib/printer/receipt";
import type { AnalisaData, Insight } from "@/components/analisa/types";
import { HARI, addDays, daysBetween, formatPct, isoWeekday, jamLabel, pctChange, rupiahRingkas } from "@/components/analisa/format";

/** Perubahan kecil (di bawah ini) dianggap stabil, bukan naik/turun. */
const STABIL_PCT = 5;

/**
 * Bikin daftar analisa otomatis dari data. Aturannya sederhana & bisa dijelasin:
 * tiap kesimpulan nyebut angkanya, plus saran yang bisa langsung dikerjain.
 */
export function buatInsight(data: AnalisaData): Insight[] {
  const out: Insight[] = [];
  const cur = data.ringkasan;
  const prev = data.ringkasan_prev;
  const days = daysBetween(data.periode.from, data.periode.to);

  if (cur.transaksi === 0) {
    return [
      {
        tone: "info",
        title: "Belum ada penjualan di periode ini",
        detail: "Pilih rentang waktu lain untuk melihat analisa.",
      },
    ];
  }

  // 1) Omzet vs periode sebelumnya + penyebabnya (jumlah pembeli vs nilai belanja)
  const omzetPct = pctChange(cur.omzet, prev.omzet);
  const aovCur = cur.omzet / cur.transaksi;
  const aovPrev = prev.transaksi ? prev.omzet / prev.transaksi : 0;
  const trxPct = pctChange(cur.transaksi, prev.transaksi);
  const aovPct = pctChange(aovCur, aovPrev);

  if (omzetPct == null) {
    out.push({
      tone: "info",
      title: `Omzet ${rupiahRingkas(cur.omzet)} dari ${cur.transaksi} transaksi`,
      detail: "Belum ada data di periode sebelumnya, jadi belum bisa dibandingkan.",
    });
  } else {
    const parts: string[] = [];
    if (trxPct != null) parts.push(`jumlah transaksi ${trxPct >= 0 ? "naik" : "turun"} ${formatPct(trxPct)}`);
    if (aovPct != null) parts.push(`rata-rata belanja per transaksi ${aovPct >= 0 ? "naik" : "turun"} ${formatPct(aovPct)}`);
    const detail = `${rupiahRingkas(cur.omzet)} vs ${rupiahRingkas(prev.omzet)} di periode sebelumnya. Penyebabnya: ${parts.join(", ")}.`;

    let saran: string | undefined;
    if (trxPct != null && trxPct <= -STABIL_PCT) {
      saran = "Pembeli yang datang berkurang. Coba promo jam sepi, ajak pelanggan daftar member, atau posting menu di sosmed.";
    } else if (aovPct != null && aovPct <= -STABIL_PCT) {
      saran = "Pembeli tetap datang tapi belanjanya lebih sedikit. Tawarkan add-on atau paket di kasir.";
    } else if (omzetPct >= STABIL_PCT) {
      saran = "Lagi bagus - cek menu & jam yang paling ramai di bawah, lalu pastikan stoknya gak kehabisan.";
    }

    out.push({
      tone: omzetPct >= STABIL_PCT ? "good" : omzetPct <= -STABIL_PCT ? "bad" : "info",
      title:
        omzetPct >= STABIL_PCT
          ? `Omzet naik ${formatPct(omzetPct)}`
          : omzetPct <= -STABIL_PCT
            ? `Omzet turun ${formatPct(omzetPct)}`
            : `Omzet stabil (${omzetPct >= 0 ? "+" : "-"}${formatPct(omzetPct)})`,
      detail,
      saran,
    });
  }

  // 2) Hari paling ramai & paling sepi (rata-rata per hari, biar adil)
  if (days >= 7) {
    const occ = new Array(8).fill(0);
    for (let i = 0; i < days; i++) occ[isoWeekday(addDays(data.periode.from, i))]++;
    const perHari = new Array(8).fill(0);
    for (const j of data.jam) perHari[j.hari] += j.omzet;
    const rata = [1, 2, 3, 4, 5, 6, 7].map((h) => ({ h, avg: occ[h] ? perHari[h] / occ[h] : 0 }));
    const sorted = [...rata].sort((a, b) => b.avg - a.avg);
    const best = sorted[0];
    const worst = sorted[sorted.length - 1];
    if (best.avg > 0) {
      const gap = worst.avg > 0 ? best.avg / worst.avg : null;
      out.push({
        tone: "info",
        title: `${HARI[best.h]} paling ramai, ${HARI[worst.h]} paling sepi`,
        detail: `Rata-rata omzet ${HARI[best.h]} ${rupiahRingkas(best.avg)}/hari, ${HARI[worst.h]} ${rupiahRingkas(worst.avg)}/hari${
          gap && gap >= 1.5 ? ` (beda ${gap.toLocaleString("id-ID", { maximumFractionDigits: 1 })}x lipat)` : ""
        }.`,
        saran: `Bikin promo khusus ${HARI[worst.h]} buat ngangkat hari sepi, dan siapkan stok lebih banyak tiap ${HARI[best.h]}.`,
      });
    }
  }

  // 3) Jam tersibuk
  const perJam = new Map<number, number>();
  for (const j of data.jam) perJam.set(j.jam, (perJam.get(j.jam) ?? 0) + j.transaksi);
  const jamSorted = [...perJam.entries()].sort((a, b) => b[1] - a[1]);
  if (jamSorted.length > 0) {
    const [h1, n1] = jamSorted[0];
    const share = (n1 / cur.transaksi) * 100;
    const second = jamSorted[1];
    out.push({
      tone: "info",
      title: `Jam tersibuk ${jamLabel(h1)}–${jamLabel(h1 + 1)}`,
      detail: `${formatPct(share)} transaksi terjadi di jam ini${
        second ? `, disusul ${jamLabel(second[0])}–${jamLabel(second[0] + 1)}` : ""
      }.`,
      saran: "Pastikan bahan, minuman & karyawan sudah siap sebelum jam ini biar antrean gak lama.",
    });
  }

  // 4) Menu andalan & ketergantungan
  const produk = data.produk.filter((p) => p.qty > 0);
  const totalOmzetProduk = produk.reduce((s, p) => s + p.omzet, 0);
  if (produk.length > 0 && totalOmzetProduk > 0) {
    const top = produk[0];
    const top3 = produk.slice(0, 3);
    const share3 = (top3.reduce((s, p) => s + p.omzet, 0) / totalOmzetProduk) * 100;
    const heavy = produk.length > 3 && share3 >= 60;
    out.push({
      tone: heavy ? "warning" : "good",
      title: `${top.nama} menu andalan`,
      detail: `Terjual ${top.qty.toLocaleString("id-ID")} porsi, ${rupiahRingkas(top.omzet)} (${formatPct(
        (top.omzet / totalOmzetProduk) * 100
      )} omzet menu). 3 menu teratas menyumbang ${formatPct(share3)} omzet menu.`,
      saran: heavy
        ? "Omzet terlalu bergantung ke beberapa menu. Bikin paket kombinasi menu andalan + menu lain biar menu lain ikut kebawa."
        : `Jaga stok bahan ${top.nama} jangan sampai habis, dan jadikan menu ini wajah promo.`,
    });
  }

  // 5) Menu naik daun & menu turun
  const banding = produk.filter((p) => p.qty_prev >= 3);
  const naik = banding
    .map((p) => ({ p, pct: pctChange(p.qty, p.qty_prev) ?? 0 }))
    .filter((x) => x.pct >= 30)
    .sort((a, b) => b.pct - a.pct)[0];
  if (naik) {
    out.push({
      tone: "good",
      title: `${naik.p.nama} lagi naik daun`,
      detail: `Terjual ${naik.p.qty} porsi, naik ${formatPct(naik.pct)} dari ${naik.p.qty_prev} porsi di periode sebelumnya.`,
      saran: "Tonjolkan menu ini di kasir & sosmed selagi lagi diminati.",
    });
  }
  const turun = data.produk
    .filter((p) => p.qty_prev >= 5)
    .map((p) => ({ p, pct: pctChange(p.qty, p.qty_prev) ?? 0 }))
    .filter((x) => x.pct <= -30)
    .sort((a, b) => a.pct - b.pct)[0];
  if (turun) {
    out.push({
      tone: "warning",
      title: `${turun.p.nama} mulai sepi peminat`,
      detail: `Terjual ${turun.p.qty} porsi, turun ${formatPct(turun.pct)} dari ${turun.p.qty_prev} porsi di periode sebelumnya.`,
      saran: "Cek rasa/porsi/harganya, atau tawarkan sebagai paket hemat.",
    });
  }

  // 6) Menu yang sama sekali gak laku
  if (data.tidak_terjual.length > 0 && days >= 7) {
    const names = data.tidak_terjual.slice(0, 5).map((p) => p.nama);
    const sisa = data.tidak_terjual.length - names.length;
    out.push({
      tone: "warning",
      title: `${data.tidak_terjual.length} menu tidak terjual sama sekali`,
      detail: `${names.join(", ")}${sisa > 0 ? `, dan ${sisa} lainnya` : ""}.`,
      saran: "Kasih promo atau foto yang lebih menarik. Kalau tetap gak laku, pertimbangkan dihapus biar menu lebih ringkas.",
    });
  }

  // 7) Member
  const memberShare = (cur.transaksi_member / cur.transaksi) * 100;
  out.push({
    tone: memberShare >= 20 ? "good" : "info",
    title: `${formatPct(memberShare)} transaksi pakai member`,
    detail: `${cur.transaksi_member} dari ${cur.transaksi} transaksi.`,
    saran:
      memberShare < 20
        ? "Masih sedikit. Minta kasir menawarkan daftar member di tiap transaksi - diskon 10% bikin pelanggan balik lagi."
        : "Pelanggan setia sudah lumayan banyak. Pertahankan dengan promo khusus member.",
  });

  // 8) Metode bayar
  const topBayar = data.pembayaran[0];
  if (topBayar) {
    const share = (topBayar.transaksi / cur.transaksi) * 100;
    out.push({
      tone: "info",
      title: `Paling banyak bayar pakai ${PAYMENT_LABELS[topBayar.metode] ?? topBayar.metode}`,
      detail: `${formatPct(share)} transaksi (${topBayar.transaksi} dari ${cur.transaksi}).`,
      saran:
        topBayar.metode === "tunai"
          ? "Siapkan uang kembalian cukup, terutama sebelum jam ramai."
          : undefined,
    });
  }

  return out;
}
