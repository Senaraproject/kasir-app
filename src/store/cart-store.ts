import { create } from "zustand";
import type { Product } from "@/lib/types";

export type RiceOption = "putih" | "daun_jeruk";
export type DrinkOption = "aqua" | "pucuk";

/** Tambahan harga kalau pilih nasi daun jeruk di produk yang punya opsi nasi (mis. Naslur). */
export const RICE_SURCHARGE = 2000;

/** Diskon otomatis kalau transaksi pakai member - cuma buat barang yang belum punya diskon sendiri. */
export const MEMBER_DISCOUNT_PERCENT = 10;

/** Barang yang sudah punya diskon otomatis (mis. Full Paket) gak dapat diskon member lagi. */
export function isMemberDiscountEligible(item: Pick<CartItem, "autoDiscountPercent">) {
  return !item.autoDiscountPercent;
}

/** Promo Moyu: beli 5 gratis 1 donat. Rasa bebas campur, yang gratis yang termurah. */
export const PROMO_DONAT = {
  start: "2027-01-01",
  end: "2027-01-31",
  /** Tiap kelipatan ini di keranjang, 1 donat gratis. */
  every: 6,
  label: "Promo Beli 5 Gratis 1",
} as const;

/** Nama kategori produk yang ikut promo donat. */
export const PROMO_DONAT_CATEGORY = "donat";

export function isPromoDonatActive(now = new Date()) {
  const d = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta" }).format(now);
  return d >= PROMO_DONAT.start && d <= PROMO_DONAT.end;
}

export interface CartItem {
  productId: string;
  name: string;
  price: number;
  /** Harga asli produk sebelum ditambah surcharge nasi daun jeruk / dikurangi diskon otomatis. */
  basePrice?: number;
  /** Diskon otomatis produk ini (persen), mis. diskon spesial Full Paket. */
  autoDiscountPercent?: number;
  qty: number;
  hasRiceOption?: boolean;
  riceOption?: RiceOption;
  hasDrinkOption?: boolean;
  drinkOption?: DrinkOption;
  /** Diisi "donat" kalau produk ini ikut promo beli 5 gratis 1. */
  promoGroup?: "donat";
}

function computeEffectivePrice(
  basePrice: number,
  autoDiscountPercent: number | undefined,
  riceOption: RiceOption | undefined
) {
  const discounted = basePrice * (1 - (autoDiscountPercent ?? 0) / 100);
  return riceOption === "daun_jeruk" ? discounted + RICE_SURCHARGE : discounted;
}

export type DiscountType = "amount" | "percent";

interface CartState {
  items: CartItem[];
  /** Nilai input mentah - Rupiah kalau discountType "amount", angka persen kalau "percent". */
  discount: number;
  discountType: DiscountType;
  /** true kalau transaksi ini pakai member -> diskon member berlaku. */
  memberDiscount: boolean;
  setMemberDiscount: (on: boolean) => void;
  /** Harga per item setelah diskon member (kalau berlaku). */
  itemPrice: (item: CartItem) => number;
  /** Total potongan dari diskon member di keranjang ini. */
  memberDiscountAmount: () => number;
  /** Jumlah donat gratis per productId (promo beli 5 gratis 1). */
  promoFreeQty: () => Record<string, number>;
  /** Total potongan dari promo donat. */
  promoDiscountAmount: () => number;
  /** Total bayar satu baris keranjang (sudah dikurangi promo & diskon member). */
  lineTotal: (item: CartItem) => number;
  addItem: (product: Product) => void;
  incrementItem: (productId: string) => void;
  decrementItem: (productId: string) => void;
  removeItem: (productId: string) => void;
  setQty: (productId: string, qty: number) => void;
  setRiceOption: (productId: string, option: RiceOption) => void;
  setDrinkOption: (productId: string, option: DrinkOption) => void;
  setDiscount: (discount: number) => void;
  setDiscountType: (type: DiscountType) => void;
  loadItems: (items: CartItem[], discountAmount: number) => void;
  clear: () => void;
  subtotal: () => number;
  discountAmount: () => number;
  total: () => number;
}

export const useCartStore = create<CartState>((set, get) => ({
  items: [],
  discount: 0,
  discountType: "amount",
  memberDiscount: false,

  setMemberDiscount: (memberDiscount) => set({ memberDiscount }),

  itemPrice: (item) => {
    if (!get().memberDiscount || !isMemberDiscountEligible(item)) return item.price;
    return Math.round(item.price * (1 - MEMBER_DISCOUNT_PERCENT / 100));
  },

  memberDiscountAmount: () => {
    const free = get().promoFreeQty();
    return get().items.reduce(
      (sum, i) => sum + (i.price - get().itemPrice(i)) * (i.qty - (free[i.productId] ?? 0)),
      0
    );
  },

  promoFreeQty: () => {
    const result: Record<string, number> = {};
    if (!isPromoDonatActive()) return result;
    const donat = get().items.filter((i) => i.promoGroup === "donat" && i.qty > 0);
    const totalQty = donat.reduce((sum, i) => sum + i.qty, 0);
    let remaining = Math.floor(totalQty / PROMO_DONAT.every);
    // Yang gratis donat termurah dulu.
    const sorted = [...donat].sort((a, b) => a.price - b.price);
    for (const item of sorted) {
      if (remaining <= 0) break;
      const take = Math.min(item.qty, remaining);
      result[item.productId] = take;
      remaining -= take;
    }
    return result;
  },

  promoDiscountAmount: () => {
    const free = get().promoFreeQty();
    return get().items.reduce((sum, i) => sum + i.price * (free[i.productId] ?? 0), 0);
  },

  lineTotal: (item) => {
    const free = get().promoFreeQty()[item.productId] ?? 0;
    return get().itemPrice(item) * (item.qty - free);
  },

  addItem: (product) =>
    set((state) => {
      const existing = state.items.find((i) => i.productId === product.id);
      if (existing) {
        return {
          items: state.items.map((i) =>
            i.productId === product.id ? { ...i, qty: i.qty + 1 } : i
          ),
        };
      }
      const riceOption = product.has_rice_option ? ("putih" as const) : undefined;
      return {
        items: [
          ...state.items,
          {
            productId: product.id,
            name: product.name,
            price: computeEffectivePrice(product.price, product.auto_discount_percent, riceOption),
            basePrice: product.price,
            autoDiscountPercent: product.auto_discount_percent,
            qty: 1,
            hasRiceOption: product.has_rice_option,
            riceOption,
            hasDrinkOption: product.has_drink_option,
            drinkOption: product.has_drink_option ? ("aqua" as const) : undefined,
            promoGroup:
              product.category?.name?.trim().toLowerCase() === PROMO_DONAT_CATEGORY
                ? ("donat" as const)
                : undefined,
          },
        ],
      };
    }),

  incrementItem: (productId) =>
    set((state) => ({
      items: state.items.map((i) =>
        i.productId === productId ? { ...i, qty: i.qty + 1 } : i
      ),
    })),

  decrementItem: (productId) =>
    set((state) => ({
      items: state.items
        .map((i) =>
          i.productId === productId ? { ...i, qty: i.qty - 1 } : i
        )
        .filter((i) => i.qty > 0),
    })),

  removeItem: (productId) =>
    set((state) => ({
      items: state.items.filter((i) => i.productId !== productId),
    })),

  setQty: (productId, qty) =>
    set((state) => ({
      items: state.items
        .map((i) => (i.productId === productId ? { ...i, qty: Math.max(qty, 0) } : i))
        .filter((i) => i.qty > 0),
    })),

  setRiceOption: (productId, option) =>
    set((state) => ({
      items: state.items.map((i) => {
        if (i.productId !== productId) return i;
        const base = i.basePrice ?? i.price;
        return {
          ...i,
          basePrice: base,
          riceOption: option,
          price: computeEffectivePrice(base, i.autoDiscountPercent, option),
        };
      }),
    })),

  setDrinkOption: (productId, option) =>
    set((state) => ({
      items: state.items.map((i) => (i.productId === productId ? { ...i, drinkOption: option } : i)),
    })),

  setDiscount: (discount) => set({ discount: Math.max(0, discount) }),

  setDiscountType: (discountType) => set({ discountType }),

  loadItems: (items, discountAmount) => set({ items, discount: discountAmount, discountType: "amount" }),

  clear: () => set({ items: [], discount: 0, discountType: "amount" }),

  subtotal: () => get().items.reduce((sum, i) => sum + get().lineTotal(i), 0),

  discountAmount: () => {
    const { discount, discountType } = get();
    const subtotal = get().subtotal();
    const amount = discountType === "percent" ? (subtotal * discount) / 100 : discount;
    return Math.min(Math.max(0, amount), subtotal);
  },

  total: () => Math.max(0, get().subtotal() - get().discountAmount()),
}));
