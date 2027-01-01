import type { Transaction, TransactionItem } from "@/lib/types";

/** Grup menu: Naslur atau Moyu (diatur di kategori produk, lihat migration 020). */
export type Brand = "naslur" | "moyu";
export type BrandFilter = Brand | "all";
/** productId -> grup */
export type BrandMap = Record<string, Brand>;

export const BRANDS: Brand[] = ["naslur", "moyu"];
export const BRAND_LABELS: Record<Brand, string> = { naslur: "Naslur", moyu: "Moyu" };

type ProductBrandRow = {
  id: string;
  category: { brand?: string | null } | { brand?: string | null }[] | null;
};

export function buildBrandMap(rows: ProductBrandRow[] | null | undefined): BrandMap {
  const map: BrandMap = {};
  for (const r of rows ?? []) {
    const cat = Array.isArray(r.category) ? r.category[0] : r.category;
    map[r.id] = cat?.brand === "moyu" ? "moyu" : "naslur";
  }
  return map;
}

/** Item tanpa produk (mis. bonus minuman Full Paket) dianggap Naslur. */
export function itemBrand(item: Pick<TransactionItem, "product_id">, map: BrandMap): Brand {
  return (item.product_id && map[item.product_id]) || "naslur";
}

export function transactionBrands(t: Transaction, map: BrandMap): Set<Brand> {
  const set = new Set<Brand>();
  for (const item of t.items ?? []) set.add(itemBrand(item, map));
  if (set.size === 0) set.add("naslur");
  return set;
}

export function hasBrand(t: Transaction, map: BrandMap, brand: BrandFilter) {
  return brand === "all" || transactionBrands(t, map).has(brand);
}

/**
 * Bagian omzet (t.total) per grup. Transaksi campuran dibagi sesuai porsi subtotal item
 * masing-masing grup, jadi diskon transaksi ikut kebagi rata.
 */
export function brandSplit(t: Transaction, map: BrandMap): Record<Brand, number> {
  const sub: Record<Brand, number> = { naslur: 0, moyu: 0 };
  for (const item of t.items ?? []) sub[itemBrand(item, map)] += item.subtotal;
  const all = sub.naslur + sub.moyu;
  if (all <= 0) {
    const only = transactionBrands(t, map).has("moyu") && !transactionBrands(t, map).has("naslur") ? "moyu" : "naslur";
    return { naslur: only === "naslur" ? t.total : 0, moyu: only === "moyu" ? t.total : 0 };
  }
  const moyu = Math.round((t.total * sub.moyu) / all);
  return { naslur: t.total - moyu, moyu };
}

/** Omzet transaksi buat filter grup yang dipilih. */
export function brandValue(t: Transaction, map: BrandMap, brand: BrandFilter) {
  return brand === "all" ? t.total : brandSplit(t, map)[brand];
}
