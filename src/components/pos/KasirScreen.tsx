"use client";

import { useEffect, useMemo, useState } from "react";
import { Search, Plus, Minus, Trash2, ShoppingCart, User, X, PackageOpen, ShoppingBag, ChevronRight } from "lucide-react";
import clsx from "clsx";
import { toast } from "sonner";
import { createClient } from "@/lib/supabase/client";
import {
  useCartStore,
  RICE_SURCHARGE,
  MEMBER_DISCOUNT_PERCENT,
  PROMO_DONAT,
  isMemberDiscountEligible,
  isPromoDonatActive,
} from "@/store/cart-store";
import { usePrinterStore } from "@/store/printer-store";
import { formatRupiah } from "@/lib/utils/currency";
import { generateTransactionNumber } from "@/lib/utils/transaction-number";
import { printReceipt } from "@/lib/printer/print";
import type { Category, Customer, Employee, HeldOrder, ItemType, Product, StoreSettings, Transaction } from "@/lib/types";
import { Input } from "@/components/ui/Input";
import { PaymentModal } from "@/components/pos/PaymentModal";
import { CustomerPickerModal } from "@/components/pos/CustomerPickerModal";
import { HeldOrdersModal } from "@/components/pos/HeldOrdersModal";
import { KitchenPrintPromptModal } from "@/components/pos/KitchenPrintPromptModal";

const ITEM_TYPE_LABELS: Record<ItemType, string> = {
  default: "Menu Utama",
  addon: "Add On",
  paket: "Paket",
};

type Brand = "naslur" | "moyu";

const BRAND_LABELS: Record<Brand, string> = { naslur: "Naslur", moyu: "Moyu" };

/** Urutan kategori di Kasir - yang gak ada di daftar ini ditaruh belakang (urut abjad). */
const CATEGORY_ORDER = [
  "main menu",
  "add on",
  "cemilan",
  "minuman",
  "promo",
  "grab",
  "donat",
  "dessert",
  "kopi",
  "non kopi",
];

function brandOf(category: Pick<Category, "brand"> | null | undefined): Brand {
  return category?.brand === "moyu" ? "moyu" : "naslur";
}

function categoryRank(category: Pick<Category, "name" | "brand"> | null | undefined) {
  const brandRank = brandOf(category) === "naslur" ? 0 : 1000;
  const idx = CATEGORY_ORDER.indexOf((category?.name ?? "").trim().toLowerCase());
  return brandRank + (idx === -1 ? 500 : idx);
}

const RICE_OPTION_LABELS: Record<"putih" | "daun_jeruk", string> = {
  putih: "Nasi Putih",
  daun_jeruk: "Nasi Daun Jeruk",
};

const DRINK_OPTION_LABELS: Record<"aqua" | "pucuk", string> = {
  aqua: "Aqua (Air Mineral)",
  pucuk: "Pucuk (Teh Pucuk)",
};

function cartItemDisplayName(item: { name: string; hasRiceOption?: boolean; riceOption?: "putih" | "daun_jeruk" }) {
  if (!item.hasRiceOption) return item.name;
  const riceLabel = RICE_OPTION_LABELS[item.riceOption ?? "putih"];
  return `${item.name} (${riceLabel})`;
}

/** Warna ikon inisial per kategori - ditulis lengkap biar kebaca Tailwind. */
const TILE_COLORS = [
  "bg-blue-100 text-blue-700",
  "bg-amber-100 text-amber-700",
  "bg-emerald-100 text-emerald-700",
  "bg-rose-100 text-rose-700",
  "bg-violet-100 text-violet-700",
  "bg-cyan-100 text-cyan-700",
  "bg-orange-100 text-orange-700",
  "bg-lime-100 text-lime-700",
];

function tileColor(key: string) {
  let hash = 0;
  for (let i = 0; i < key.length; i++) hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  return TILE_COLORS[hash % TILE_COLORS.length];
}

function initials(name: string) {
  const words = name.replace(/[^a-zA-Z0-9 ]/g, " ").trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "?";
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[1][0]).toUpperCase();
}

interface Props {
  initialProducts: Product[];
  categories: Category[];
  storeSettings: StoreSettings | null;
  employee: Employee;
}

export function KasirScreen({ initialProducts, categories, storeSettings, employee }: Props) {
  const [products, setProducts] = useState(initialProducts);
  const [search, setSearch] = useState("");
  const [categoryId, setCategoryId] = useState<string | "all">("all");
  const [brand, setBrand] = useState<Brand | "all">("all");
  const [typeFilter, setTypeFilter] = useState<ItemType | "all">("all");
  const [paymentOpen, setPaymentOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [cartOpenMobile, setCartOpenMobile] = useState(false);
  const [customerPickerOpen, setCustomerPickerOpen] = useState(false);
  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(null);
  const [heldOrdersOpen, setHeldOrdersOpen] = useState(false);
  const [holding, setHolding] = useState(false);
  const [kitchenPromptTransaction, setKitchenPromptTransaction] = useState<Transaction | null>(null);
  const [heldOrdersCount, setHeldOrdersCount] = useState(0);

  const cart = useCartStore();
  const printer = usePrinterStore();

  /** Pilih/lepas member - sekalian nyalain/matiin diskon member di keranjang. */
  function selectCustomer(customer: Customer | null) {
    setSelectedCustomer(customer);
    cart.setMemberDiscount(Boolean(customer));
  }

  async function refreshHeldOrdersCount() {
    const supabase = createClient();
    const { count } = await supabase.from("held_orders").select("id", { count: "exact", head: true });
    setHeldOrdersCount(count ?? 0);
  }

  // Keranjang (zustand) tetap ada walau pindah menu, tapi pilihan member enggak -
  // jadi diskon member dimatiin tiap halaman Kasir dibuka biar gak nyangkut.
  useEffect(() => {
    useCartStore.getState().setMemberDiscount(false);
  }, []);

  useEffect(() => {
    const supabase = createClient();
    supabase
      .from("held_orders")
      .select("id", { count: "exact", head: true })
      .then(({ count }) => setHeldOrdersCount(count ?? 0));
  }, []);


  const filteredProducts = useMemo(() => {
    const list = products.filter((p) => {
      const matchSearch =
        p.name.toLowerCase().includes(search.toLowerCase()) ||
        (p.barcode ?? "").includes(search) ||
        (p.sku ?? "").toLowerCase().includes(search.toLowerCase());
      const matchCategory = categoryId === "all" || p.category_id === categoryId;
      const matchType = typeFilter === "all" || p.item_type === typeFilter;
      const matchBrand = brand === "all" || brandOf(p.category) === brand;
      return matchSearch && matchCategory && matchType && matchBrand;
    });
    // Naslur dulu, baru Moyu; di dalamnya urut kategori lalu nama.
    return list.sort(
      (a, b) => categoryRank(a.category) - categoryRank(b.category) || a.name.localeCompare(b.name)
    );
  }, [products, search, categoryId, typeFilter, brand]);

  /** Jumlah menu per kategori (buat angka kecil di tombol kategori) - ikut filter grup. */
  const categoryCounts = useMemo(() => {
    const inBrand = products.filter((p) => brand === "all" || brandOf(p.category) === brand);
    const counts = new Map<string, number>([["all", inBrand.length]]);
    for (const p of inBrand) {
      if (p.category_id) counts.set(p.category_id, (counts.get(p.category_id) ?? 0) + 1);
    }
    return counts;
  }, [products, brand]);

  /** Kategori yang ditampilkan: sesuai grup, yang ada menunya aja, urut Naslur lalu Moyu. */
  const visibleCategories = useMemo(
    () =>
      categories
        .filter((c) => (brand === "all" || brandOf(c) === brand) && (categoryCounts.get(c.id) ?? 0) > 0)
        .sort((a, b) => categoryRank(a) - categoryRank(b) || a.name.localeCompare(b.name)),
    [categories, brand, categoryCounts]
  );

  function chooseBrand(next: Brand | "all") {
    setBrand(next);
    setCategoryId("all");
  }

  async function refreshProducts() {
    const supabase = createClient();
    const { data } = await supabase
      .from("products")
      .select("*, category:categories(*)")
      .eq("is_active", true)
      .order("name");
    if (data) setProducts(data as Product[]);
  }

  async function handleHoldOrder() {
    if (cart.items.length === 0) return;
    setHolding(true);
    const supabase = createClient();
    const { error } = await supabase.from("held_orders").insert({
      branch_id: employee.branch_id,
      employee_id: employee.id,
      label: cart.items[0] ? `${cartItemDisplayName(cart.items[0])} dkk` : null,
      items: cart.items,
      discount: cart.discountAmount(),
    });
    setHolding(false);

    if (error) {
      toast.error("Gagal menyimpan pesanan: " + error.message);
      return;
    }

    toast.success("Pesanan disimpan");
    cart.clear();
    selectCustomer(null);
    setCartOpenMobile(false);
    refreshHeldOrdersCount();
  }

  async function handleResumeOrder(order: HeldOrder) {
    cart.loadItems(order.items, order.discount);
    setHeldOrdersOpen(false);

    const supabase = createClient();
    await supabase.from("held_orders").delete().eq("id", order.id);
    refreshHeldOrdersCount();
  }

  async function handleConfirmPayment(payment: {
    method: Transaction["payment_method"];
    cashReceived: number | null;
    note: string | null;
  }) {
    if (cart.items.length === 0) return;
    setSubmitting(true);

    try {
      const supabase = createClient();
      const subtotal = cart.subtotal();
      const total = cart.total();
      const changeAmount =
        payment.method === "tunai" && payment.cashReceived != null
          ? Math.max(0, payment.cashReceived - total)
          : null;

      const { data: transaction, error: trxError } = await supabase
        .from("transactions")
        .insert({
          transaction_number: generateTransactionNumber(),
          employee_id: employee.id,
          branch_id: employee.branch_id,
          customer_id: selectedCustomer?.id ?? null,
          subtotal,
          discount: cart.discountAmount(),
          tax: 0,
          total,
          payment_method: payment.method,
          cash_received: payment.cashReceived,
          change_amount: changeAmount,
          note: payment.note,
        })
        .select()
        .single();

      if (trxError || !transaction) {
        throw new Error(trxError?.message ?? "Gagal membuat transaksi");
      }

      const items: {
        transaction_id: string;
        product_id: string | null;
        product_name: string;
        item_description: string | null;
        price: number;
        qty: number;
        subtotal: number;
      }[] = [];
      const promoFree = cart.promoFreeQty();
      for (const item of cart.items) {
        const baseDescription = products.find((p) => p.id === item.productId)?.description ?? null;
        const finalPrice = cart.itemPrice(item);
        const discountNote = item.autoDiscountPercent
          ? `Diskon spesial ${item.autoDiscountPercent}%`
          : finalPrice < item.price
            ? `Diskon member ${MEMBER_DISCOUNT_PERCENT}%`
            : null;
        const freeQty = promoFree[item.productId] ?? 0;
        const paidQty = item.qty - freeQty;
        if (paidQty > 0) {
          items.push({
            transaction_id: transaction.id,
            product_id: item.productId,
            product_name: cartItemDisplayName(item),
            item_description: [baseDescription, discountNote].filter(Boolean).join(" - ") || null,
            price: finalPrice,
            qty: paidQty,
            subtotal: finalPrice * paidQty,
          });
        }
        // Donat gratis dari promo beli 5 gratis 1 - baris sendiri harga 0 biar jelas di struk.
        if (freeQty > 0) {
          items.push({
            transaction_id: transaction.id,
            product_id: item.productId,
            product_name: cartItemDisplayName(item),
            item_description: `Gratis ${PROMO_DONAT.label}`,
            price: 0,
            qty: freeQty,
            subtotal: 0,
          });
        }
      }

      // Full Paket (Naslur Komplit) termasuk 1 minuman gratis + kerupuk gratis - dicatat
      // sebagai baris struk tersendiri (harga 0) biar tetap kecetak & ikut potong stok kalau
      // suatu saat Aqua/Pucuk/Kerupuk dipindah ke mode lacak stok otomatis.
      for (const item of cart.items) {
        if (!item.hasDrinkOption) continue;
        const drinkName = item.drinkOption === "pucuk" ? "Pucuk" : "Aqua";
        const drinkProduct = products.find((p) => p.name.toLowerCase() === drinkName.toLowerCase());
        const kerupukProduct = products.find((p) => p.name.toLowerCase() === "kerupuk");

        // Minuman gratis tetap dicatat walau produk Aqua/Pucuk gak ada di daftar produk,
        // biar stok di menu Stok Minuman tetap kepotong otomatis.
        items.push({
          transaction_id: transaction.id,
          product_id: drinkProduct?.id ?? null,
          product_name: drinkProduct?.name ?? drinkName,
          item_description: "Gratis bonus Full Paket",
          price: 0,
          qty: item.qty,
          subtotal: 0,
        });
        if (kerupukProduct) {
          items.push({
            transaction_id: transaction.id,
            product_id: kerupukProduct.id,
            product_name: kerupukProduct.name,
            item_description: "Gratis bonus Full Paket",
            price: 0,
            qty: item.qty,
            subtotal: 0,
          });
        }
      }

      const { error: itemsError } = await supabase.from("transaction_items").insert(items);
      if (itemsError) throw new Error(itemsError.message);

      if (storeSettings) {
        const transactionWithEmployee = {
          ...transaction,
          items,
          employee: { full_name: employee.full_name } as Transaction["employee"],
        } as Transaction;

        try {
          await printReceipt(printer.mode, printer.columns, transactionWithEmployee, storeSettings);
          toast.success("Transaksi berhasil! Struk tercetak.");
        } catch (printErr) {
          toast.error(
            "Transaksi tersimpan, tapi cetak struk gagal: " +
              (printErr instanceof Error ? printErr.message : String(printErr))
          );
        }

        setKitchenPromptTransaction(transactionWithEmployee);
      } else {
        toast.success("Transaksi berhasil!");
      }

      cart.clear();
      selectCustomer(null);
      setPaymentOpen(false);
      setCartOpenMobile(false);
      await refreshProducts();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Terjadi kesalahan");
    } finally {
      setSubmitting(false);
    }
  }

  const promoActive = isPromoDonatActive();
  const promoFree = cart.promoFreeQty();
  const donatQty = cart.items.reduce((n, i) => n + (i.promoGroup === "donat" ? i.qty : 0), 0);

  const cartQty = (productId: string) => cart.items.find((i) => i.productId === productId)?.qty ?? 0;
  const cartCount = cart.items.reduce((n, i) => n + i.qty, 0);

  return (
    <div className="flex h-screen flex-col bg-slate-100/70 md:flex-row">
      {/* Produk */}
      <div className="flex flex-1 flex-col overflow-hidden">
        <div className="border-b border-slate-200/80 bg-white/90 px-4 pb-3 pt-4 backdrop-blur md:px-6">
          <div className="mb-4 flex items-center gap-3">
            <div className="relative flex-1">
              <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
              <Input
                className="h-12 rounded-2xl border-slate-200 bg-slate-50 pl-11 text-[15px] focus:bg-white"
                placeholder="Cari menu, SKU, atau scan barcode..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                autoFocus
              />
              {search && (
                <button
                  onClick={() => setSearch("")}
                  className="absolute right-3 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full text-slate-400 hover:bg-slate-200 hover:text-slate-600"
                >
                  <X size={15} />
                </button>
              )}
            </div>
            <button
              onClick={() => setHeldOrdersOpen(true)}
              className="relative flex h-12 shrink-0 items-center gap-2 rounded-2xl border border-slate-200 bg-white px-4 text-sm font-medium text-slate-700 transition hover:border-slate-300 hover:bg-slate-50"
            >
              <PackageOpen size={18} />
              <span className="hidden sm:inline">Pesanan Tersimpan</span>
              {heldOrdersCount > 0 && (
                <span className="absolute -right-1.5 -top-1.5 flex h-5 min-w-[20px] items-center justify-center rounded-full bg-blue-600 px-1 text-[11px] font-bold text-white ring-2 ring-white">
                  {heldOrdersCount}
                </span>
              )}
            </button>
          </div>

          <div className="mb-3 grid grid-cols-3 gap-1 rounded-2xl bg-slate-100 p-1 sm:inline-grid sm:w-auto sm:min-w-[360px]">
            {(["all", "naslur", "moyu"] as const).map((b) => (
              <button
                key={b}
                onClick={() => chooseBrand(b)}
                className={clsx(
                  "rounded-xl px-4 py-2 text-sm font-bold transition",
                  brand === b
                    ? b === "naslur"
                      ? "bg-orange-500 text-white shadow-md shadow-orange-500/30"
                      : b === "moyu"
                        ? "bg-pink-500 text-white shadow-md shadow-pink-500/30"
                        : "bg-white text-slate-900 shadow-sm"
                    : "text-slate-500 hover:text-slate-800"
                )}
              >
                {b === "all" ? "Semua" : BRAND_LABELS[b]}
              </button>
            ))}
          </div>

          <div className="no-scrollbar -mx-1 flex items-center gap-2 overflow-x-auto px-1 pb-1">
            {[{ id: "all", name: "Semua", brand: undefined } as Pick<Category, "id" | "name" | "brand">, ...visibleCategories].map((c, idx, arr) => {
              const active = categoryId === c.id;
              const count = categoryCounts.get(c.id) ?? 0;
              const prev = arr[idx - 1];
              const brandStart =
                brand === "all" && c.id !== "all" && (!prev || prev.id === "all" || brandOf(prev) !== brandOf(c));
              return (
                <div key={c.id} className="flex shrink-0 items-center gap-2">
                {brandStart && (
                  <span
                    className={clsx(
                      "ml-1 shrink-0 text-[11px] font-bold uppercase tracking-wider",
                      brandOf(c) === "moyu" ? "text-pink-500" : "text-orange-500"
                    )}
                  >
                    {BRAND_LABELS[brandOf(c)]}
                  </span>
                )}
                <button
                  onClick={() => setCategoryId(c.id)}
                  className={clsx(
                    "flex shrink-0 items-center gap-2 rounded-xl px-3.5 py-2 text-sm font-semibold transition",
                    active
                      ? "bg-slate-900 text-white shadow-md shadow-slate-900/20"
                      : "bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50 hover:text-slate-900"
                  )}
                >
                  {c.name}
                  <span
                    className={clsx(
                      "rounded-md px-1.5 text-[11px] font-bold",
                      active ? "bg-white/15 text-white" : "bg-slate-100 text-slate-500"
                    )}
                  >
                    {count}
                  </span>
                </button>
                </div>
              );
            })}
          </div>

          <div className="mt-3 inline-flex rounded-xl bg-slate-100 p-1">
            {(["all", ...(Object.keys(ITEM_TYPE_LABELS) as ItemType[])] as const).map((t) => (
              <button
                key={t}
                onClick={() => setTypeFilter(t)}
                className={clsx(
                  "rounded-lg px-3 py-1.5 text-xs font-semibold transition",
                  typeFilter === t ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-800"
                )}
              >
                {t === "all" ? "Semua Tipe" : ITEM_TYPE_LABELS[t]}
              </button>
            ))}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-4 pb-28 md:p-6 md:pb-6">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
            {filteredProducts.map((product) => {
              const qty = cartQty(product.id);
              const hasDiscount = product.auto_discount_percent > 0;
              return (
                <button
                  key={product.id}
                  onClick={() => cart.addItem(product)}
                  className={clsx(
                    "group relative flex flex-col rounded-2xl bg-white p-3 text-left shadow-sm ring-1 transition-all hover:-translate-y-0.5 hover:shadow-lg active:scale-[0.97]",
                    qty > 0 ? "ring-2 ring-blue-500 shadow-blue-500/10" : "ring-slate-200/80 hover:ring-slate-300"
                  )}
                >
                  {qty > 0 && (
                    <span className="absolute -right-2 -top-2 z-10 flex h-7 min-w-[28px] items-center justify-center rounded-full bg-blue-600 px-1.5 text-xs font-bold text-white shadow-lg ring-2 ring-white">
                      {qty}
                    </span>
                  )}

                  <div className="relative mb-3 aspect-[4/3] w-full overflow-hidden rounded-xl">
                    {product.image_url ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={product.image_url}
                        alt={product.name}
                        className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
                      />
                    ) : (
                      <div
                        className={clsx(
                          "flex h-full w-full items-center justify-center text-2xl font-black tracking-tight",
                          tileColor(product.category?.name ?? product.category_id ?? "x")
                        )}
                      >
                        {initials(product.name)}
                      </div>
                    )}
                    {hasDiscount && (
                      <span className="absolute left-2 top-2 rounded-lg bg-red-600 px-1.5 py-0.5 text-[10px] font-bold text-white shadow">
                        -{product.auto_discount_percent}%
                      </span>
                    )}
                    <span className="absolute bottom-2 right-2 flex h-8 w-8 translate-y-1 items-center justify-center rounded-full bg-slate-900 text-white opacity-0 shadow-lg transition group-hover:translate-y-0 group-hover:opacity-100">
                      <Plus size={16} />
                    </span>
                  </div>

                  <span className="line-clamp-2 text-sm font-semibold leading-snug text-slate-900">{product.name}</span>

                  {(product.item_type !== "default" || product.has_rice_option || product.has_drink_option) && (
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      {product.item_type !== "default" && (
                        <span className="rounded-md bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">
                          {ITEM_TYPE_LABELS[product.item_type]}
                        </span>
                      )}
                      {product.has_rice_option && (
                        <span className="rounded-md bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700">
                          Pilih Nasi
                        </span>
                      )}
                      {product.has_drink_option && (
                        <span className="rounded-md bg-sky-50 px-1.5 py-0.5 text-[10px] font-semibold text-sky-700">
                          +Minum &amp; Kerupuk
                        </span>
                      )}
                    </div>
                  )}

                  {product.description && (
                    <span className="mt-1.5 line-clamp-2 text-xs leading-snug text-slate-500">{product.description}</span>
                  )}

                  <div className="mt-auto pt-2.5">
                    {hasDiscount ? (
                      <span className="flex flex-wrap items-baseline gap-x-1.5">
                        <span className="text-[15px] font-bold text-slate-900">
                          {formatRupiah(product.price * (1 - product.auto_discount_percent / 100))}
                        </span>
                        <span className="text-xs text-slate-400 line-through">{formatRupiah(product.price)}</span>
                      </span>
                    ) : (
                      <span className="text-[15px] font-bold text-slate-900">{formatRupiah(product.price)}</span>
                    )}
                  </div>
                </button>
              );
            })}
            {filteredProducts.length === 0 && (
              <div className="col-span-full flex flex-col items-center py-16 text-center">
                <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-white ring-1 ring-slate-200">
                  <Search size={22} className="text-slate-300" />
                </div>
                <p className="text-sm font-semibold text-slate-600">Menu tidak ditemukan</p>
                <p className="mt-0.5 text-xs text-slate-400">Coba kata kunci atau kategori lain</p>
              </div>
            )}
          </div>
        </div>

        <div className="hidden shrink-0 items-center justify-between border-t border-slate-200/80 bg-white/90 px-6 py-2 text-xs text-slate-400 md:flex">
          <span>{filteredProducts.length} menu ditampilkan</span>
          <span>Ketuk menu untuk menambah ke keranjang</span>
        </div>
      </div>

      {/* Cart mobile trigger */}
      {cart.items.length > 0 && (
        <button
          onClick={() => setCartOpenMobile(true)}
          className="fixed inset-x-4 bottom-20 z-30 flex items-center justify-between rounded-2xl bg-slate-900 px-4 py-3.5 text-white shadow-2xl shadow-slate-900/30 md:hidden"
        >
          <span className="flex items-center gap-2.5 font-semibold">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-blue-600">
              <ShoppingCart size={17} />
            </span>
            {cartCount} item
          </span>
          <span className="flex items-center gap-1 text-lg font-bold">
            {formatRupiah(cart.total())}
            <ChevronRight size={18} className="text-slate-400" />
          </span>
        </button>
      )}

      {/* Cart panel */}
      <div
        className={clsx(
          "w-full shrink-0 flex-col bg-white md:flex md:w-[400px] md:border-l md:border-slate-200/80",
          cartOpenMobile ? "fixed inset-0 z-40 flex" : "hidden"
        )}
      >
        <div className="flex items-center justify-between px-5 pb-3 pt-5">
          <div>
            <h2 className="text-lg font-bold text-slate-900">Pesanan</h2>
            <p className="text-xs text-slate-400">
              {cartCount > 0 ? `${cartCount} item di keranjang` : "Belum ada item"}
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            {cart.items.length > 0 && (
              <>
                <button
                  onClick={handleHoldOrder}
                  disabled={holding}
                  className="rounded-lg px-2.5 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-50"
                >
                  {holding ? "Menyimpan..." : "Simpan"}
                </button>
                <button
                  onClick={() => cart.clear()}
                  className="rounded-lg px-2.5 py-1.5 text-xs font-semibold text-red-600 hover:bg-red-50"
                >
                  Kosongkan
                </button>
              </>
            )}
            <button
              onClick={() => setCartOpenMobile(false)}
              className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-100 text-slate-500 md:hidden"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-5">
          {cart.items.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center pb-10 text-center">
              <div className="mb-4 flex h-20 w-20 items-center justify-center rounded-3xl bg-gradient-to-br from-blue-50 to-slate-100">
                <ShoppingBag size={32} className="text-blue-400" />
              </div>
              <p className="text-sm font-semibold text-slate-700">Keranjang masih kosong</p>
              <p className="mt-1 max-w-[200px] text-xs text-slate-400">Ketuk menu di sebelah kiri untuk mulai transaksi</p>
            </div>
          ) : (
            <ul className="space-y-2.5 pb-3">
              {promoActive && donatQty > 0 && (
                <li className="rounded-2xl bg-pink-50 px-3 py-2 text-xs font-medium text-pink-700 ring-1 ring-pink-100">
                  {PROMO_DONAT.label} donat aktif - tiap {PROMO_DONAT.every} donat, 1 termurah gratis.
                  {donatQty % PROMO_DONAT.every !== 0 && donatQty > 0 && (
                    <span className="font-bold"> Tambah {PROMO_DONAT.every - (donatQty % PROMO_DONAT.every)} donat lagi buat dapat gratis.</span>
                  )}
                </li>
              )}
              {cart.items.map((item) => {
                const finalPrice = cart.itemPrice(item);
                const freeQty = promoFree[item.productId] ?? 0;
                const memberApplied = cart.memberDiscount && isMemberDiscountEligible(item) && finalPrice < item.price;
                return (
                  <li key={item.productId} className="rounded-2xl bg-slate-50 p-3 ring-1 ring-slate-100">
                    <div className="flex items-start gap-3">
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold leading-snug text-slate-900">{item.name}</p>
                        <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs text-slate-500">
                          {item.autoDiscountPercent ? (
                            <>
                              <span className="line-through">{formatRupiah(item.basePrice ?? item.price)}</span>
                              <span className="font-semibold text-red-600">
                                {formatRupiah(item.price)} (-{item.autoDiscountPercent}%)
                              </span>
                            </>
                          ) : memberApplied ? (
                            <>
                              <span className="line-through">{formatRupiah(item.price)}</span>
                              <span className="font-semibold text-violet-600">
                                {formatRupiah(finalPrice)} (Member -{MEMBER_DISCOUNT_PERCENT}%)
                              </span>
                            </>
                          ) : (
                            formatRupiah(item.price)
                          )}
                        </p>
                      </div>
                      <div className="shrink-0 text-right">
                        <p className="text-sm font-bold text-slate-900">{formatRupiah(cart.lineTotal(item))}</p>
                        {freeQty > 0 && (
                          <span className="mt-0.5 inline-block rounded-md bg-pink-500 px-1.5 py-0.5 text-[10px] font-bold text-white">
                            {freeQty} GRATIS
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="mt-2.5 flex items-center justify-between">
                      <div className="flex items-center rounded-xl bg-white p-0.5 ring-1 ring-slate-200">
                        <button
                          onClick={() => cart.decrementItem(item.productId)}
                          className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100"
                        >
                          <Minus size={15} />
                        </button>
                        <span className="w-8 text-center text-sm font-bold text-slate-900">{item.qty}</span>
                        <button
                          onClick={() => cart.incrementItem(item.productId)}
                          className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-900 text-white hover:bg-slate-700"
                        >
                          <Plus size={15} />
                        </button>
                      </div>
                      <button
                        onClick={() => cart.removeItem(item.productId)}
                        className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-red-50 hover:text-red-600"
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>

                    {item.hasRiceOption && (
                      <div className="mt-2.5 flex flex-wrap gap-1.5">
                        {(Object.keys(RICE_OPTION_LABELS) as (keyof typeof RICE_OPTION_LABELS)[]).map((opt) => (
                          <button
                            key={opt}
                            onClick={() => cart.setRiceOption(item.productId, opt)}
                            className={clsx(
                              "rounded-lg px-2.5 py-1 text-xs font-semibold ring-1 transition",
                              (item.riceOption ?? "putih") === opt
                                ? "bg-amber-500 text-white ring-amber-500"
                                : "bg-white text-slate-500 ring-slate-200 hover:bg-slate-50"
                            )}
                          >
                            {RICE_OPTION_LABELS[opt]}
                            {opt === "daun_jeruk" && <span className="ml-1 opacity-80">+{formatRupiah(RICE_SURCHARGE)}</span>}
                          </button>
                        ))}
                      </div>
                    )}

                    {item.hasDrinkOption && (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {(Object.keys(DRINK_OPTION_LABELS) as (keyof typeof DRINK_OPTION_LABELS)[]).map((opt) => (
                          <button
                            key={opt}
                            onClick={() => cart.setDrinkOption(item.productId, opt)}
                            className={clsx(
                              "rounded-lg px-2.5 py-1 text-xs font-semibold ring-1 transition",
                              (item.drinkOption ?? "aqua") === opt
                                ? "bg-sky-500 text-white ring-sky-500"
                                : "bg-white text-slate-500 ring-slate-200 hover:bg-slate-50"
                            )}
                          >
                            {DRINK_OPTION_LABELS[opt]} (Gratis)
                          </button>
                        ))}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="space-y-3 border-t border-slate-100 p-5">
          <button
            onClick={() => setCustomerPickerOpen(true)}
            className={clsx(
              "flex w-full items-center justify-between rounded-2xl px-3.5 py-3 text-sm transition",
              selectedCustomer
                ? "bg-violet-50 ring-1 ring-violet-200"
                : "border border-dashed border-slate-300 hover:border-slate-400 hover:bg-slate-50"
            )}
          >
            <span className="flex items-center gap-2.5">
              <span
                className={clsx(
                  "flex h-8 w-8 items-center justify-center rounded-xl",
                  selectedCustomer ? "bg-violet-600 text-white" : "bg-slate-100 text-slate-500"
                )}
              >
                <User size={16} />
              </span>
              <span className="text-left">
                <span className={clsx("block font-semibold", selectedCustomer ? "text-violet-900" : "text-slate-600")}>
                  {selectedCustomer ? selectedCustomer.name : "Pilih Member"}
                </span>
                <span className={clsx("block text-[11px]", selectedCustomer ? "text-violet-600" : "text-slate-400")}>
                  {selectedCustomer ? `Diskon member ${MEMBER_DISCOUNT_PERCENT}% aktif` : `Opsional · diskon ${MEMBER_DISCOUNT_PERCENT}%`}
                </span>
              </span>
            </span>
            {selectedCustomer && (
              <X
                size={16}
                className="text-violet-400 hover:text-red-600"
                onClick={(e) => {
                  e.stopPropagation();
                  selectCustomer(null);
                }}
              />
            )}
          </button>

          <div className="flex items-center justify-between gap-2 text-sm">
            <span className="text-slate-500">Diskon tambahan</span>
            <div className="flex overflow-hidden rounded-xl ring-1 ring-slate-200">
              <Input
                type="number"
                min={0}
                className="h-9 w-24 rounded-none border-none text-right shadow-none focus:ring-0"
                value={cart.discount || ""}
                onChange={(e) => cart.setDiscount(Number(e.target.value) || 0)}
                placeholder="0"
              />
              <button
                type="button"
                onClick={() => cart.setDiscountType(cart.discountType === "amount" ? "percent" : "amount")}
                className="shrink-0 bg-slate-100 px-3 text-xs font-bold text-slate-600 hover:bg-slate-200"
              >
                {cart.discountType === "percent" ? "%" : "Rp"}
              </button>
            </div>
          </div>

          <div className="rounded-2xl bg-slate-900 p-4 text-white shadow-xl shadow-slate-900/20">
            <div className="space-y-1.5 text-sm">
              <div className="flex items-center justify-between text-slate-300">
                <span>Subtotal</span>
                <span className="font-medium text-white">{formatRupiah(cart.subtotal())}</span>
              </div>
              {cart.promoDiscountAmount() > 0 && (
                <div className="flex items-center justify-between text-xs text-pink-300">
                  <span>Termasuk {PROMO_DONAT.label} donat</span>
                  <span>-{formatRupiah(cart.promoDiscountAmount())}</span>
                </div>
              )}
              {cart.memberDiscountAmount() > 0 && (
                <div className="flex items-center justify-between text-xs text-violet-300">
                  <span>Termasuk diskon member {MEMBER_DISCOUNT_PERCENT}%</span>
                  <span>-{formatRupiah(cart.memberDiscountAmount())}</span>
                </div>
              )}
              {cart.discountAmount() > 0 && (
                <div className="flex items-center justify-between text-slate-300">
                  <span>Diskon{cart.discountType === "percent" ? ` ${cart.discount}%` : ""}</span>
                  <span className="text-red-300">-{formatRupiah(cart.discountAmount())}</span>
                </div>
              )}
            </div>
            <div className="mt-3 flex items-end justify-between border-t border-white/10 pt-3">
              <span className="text-sm text-slate-300">Total</span>
              <span className="text-3xl font-black tracking-tight">{formatRupiah(cart.total())}</span>
            </div>
            <button
              disabled={cart.items.length === 0}
              onClick={() => setPaymentOpen(true)}
              className="mt-4 flex h-14 w-full items-center justify-center gap-2 rounded-xl bg-blue-600 text-base font-bold text-white shadow-lg shadow-blue-600/30 transition hover:bg-blue-500 active:scale-[0.98] disabled:cursor-not-allowed disabled:bg-slate-700 disabled:text-slate-400 disabled:shadow-none"
            >
              Bayar
              {cart.items.length > 0 && <ChevronRight size={20} />}
            </button>
          </div>
        </div>
      </div>

      <PaymentModal
        open={paymentOpen}
        onClose={() => setPaymentOpen(false)}
        total={cart.total()}
        submitting={submitting}
        onConfirm={handleConfirmPayment}
      />

      <CustomerPickerModal
        open={customerPickerOpen}
        onClose={() => setCustomerPickerOpen(false)}
        onSelect={selectCustomer}
      />

      <HeldOrdersModal
        open={heldOrdersOpen}
        onClose={() => {
          setHeldOrdersOpen(false);
          refreshHeldOrdersCount();
        }}
        onResume={handleResumeOrder}
      />

      <KitchenPrintPromptModal
        transaction={kitchenPromptTransaction}
        storeSettings={storeSettings}
        printerMode={printer.mode}
        printerColumns={printer.columns}
        onClose={() => setKitchenPromptTransaction(null)}
      />
    </div>
  );
}
