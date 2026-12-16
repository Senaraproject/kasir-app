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

  memberDiscountAmount: () =>
    get().items.reduce((sum, i) => sum + (i.price - get().itemPrice(i)) * i.qty, 0),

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

  subtotal: () => get().items.reduce((sum, i) => sum + get().itemPrice(i) * i.qty, 0),

  discountAmount: () => {
    const { discount, discountType } = get();
    const subtotal = get().subtotal();
    const amount = discountType === "percent" ? (subtotal * discount) / 100 : discount;
    return Math.min(Math.max(0, amount), subtotal);
  },

  total: () => Math.max(0, get().subtotal() - get().discountAmount()),
}));
