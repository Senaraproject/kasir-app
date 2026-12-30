export type Role = "owner" | "admin" | "kasir";
export type PaymentMethod =
  | "tunai"
  | "qris"
  | "gopay"
  | "ovo"
  | "dana"
  | "shopeepay"
  | "debit"
  | "kredit"
  | "transfer"
  | "ewallet"
  | "ceo";
export type TransactionStatus = "selesai" | "dibatalkan";
export type ItemType = "default" | "addon" | "paket";

export interface Branch {
  id: string;
  name: string;
  address: string | null;
  phone: string | null;
  created_at: string;
}

export interface Employee {
  id: string;
  branch_id: string | null;
  full_name: string;
  email: string;
  role: Role;
  is_active: boolean;
  created_at: string;
}

export interface Category {
  id: string;
  name: string;
  /** Grup menu: Naslur atau Moyu (kosong = Naslur, sebelum migration 020). */
  brand?: "naslur" | "moyu";
  created_at: string;
}

export interface Product {
  id: string;
  branch_id: string | null;
  category_id: string | null;
  name: string;
  sku: string | null;
  barcode: string | null;
  price: number;
  cost_price: number;
  stock: number;
  low_stock_threshold: number;
  track_stock: boolean;
  has_rice_option: boolean;
  has_drink_option: boolean;
  auto_discount_percent: number;
  description: string | null;
  item_type: ItemType;
  image_url: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
  category?: Category | null;
}

export interface StockMovement {
  id: string;
  product_id: string;
  change: number;
  reason: "penjualan" | "restock" | "penyesuaian" | "pembatalan";
  employee_id: string | null;
  note: string | null;
  created_at: string;
}

export interface Transaction {
  id: string;
  branch_id: string | null;
  employee_id: string | null;
  customer_id: string | null;
  transaction_number: string;
  subtotal: number;
  discount: number;
  tax: number;
  total: number;
  payment_method: PaymentMethod;
  cash_received: number | null;
  change_amount: number | null;
  note: string | null;
  status: TransactionStatus;
  created_at: string;
  employee?: Employee | null;
  customer?: Customer | null;
  items?: TransactionItem[];
}

export interface Customer {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  note: string | null;
  created_at: string;
}

export interface HeldOrder {
  id: string;
  branch_id: string | null;
  employee_id: string | null;
  label: string | null;
  items: {
    productId: string;
    name: string;
    price: number;
    basePrice?: number;
    autoDiscountPercent?: number;
    qty: number;
    hasRiceOption?: boolean;
    riceOption?: "putih" | "daun_jeruk";
    hasDrinkOption?: boolean;
    drinkOption?: "aqua" | "pucuk";
  }[];
  discount: number;
  note: string | null;
  created_at: string;
}

export interface TransactionItem {
  id: string;
  transaction_id: string;
  product_id: string | null;
  product_name: string;
  item_description: string | null;
  price: number;
  qty: number;
  subtotal: number;
}

export type CashflowPot = "cash" | "belanja";
export type CashflowSource =
  | "penjualan_tunai"
  | "pembatalan_penjualan"
  | "pindah_ke_belanja"
  | "dari_cash"
  | "suntik_modal"
  | "pembelian"
  | "diambil_owner";

export interface CashflowEntry {
  id: string;
  pot: CashflowPot;
  amount: number;
  source: CashflowSource;
  note: string | null;
  transaction_id: string | null;
  employee_id: string | null;
  created_at: string;
  employee?: Employee | null;
}

export type StokMinumanItem = "aqua" | "pucuk";
export type StokMinumanReason = "penjualan" | "pembatalan" | "restock" | "opening" | "closing" | "koreksi";
export type StokMinumanCheckType = "opening" | "closing";

export interface StokMinuman {
  item: StokMinumanItem;
  name: string;
  stock: number;
  updated_at: string;
}

export interface StokMinumanMutasi {
  id: string;
  item: StokMinumanItem;
  change: number;
  stock_after: number;
  reason: StokMinumanReason;
  transaction_id: string | null;
  employee_id: string | null;
  note: string | null;
  created_at: string;
  employee?: { full_name: string } | null;
}

export interface StokMinumanCek {
  id: string;
  check_date: string;
  check_type: StokMinumanCheckType;
  item: StokMinumanItem;
  system_stock: number;
  physical_stock: number;
  difference: number;
  employee_id: string | null;
  note: string | null;
  created_at: string;
  employee?: { full_name: string } | null;
}

/** Ringkasan 1x cek buat Kasir: cuma sesuai/tidak, tanpa angka. */
export interface StokMinumanStatus {
  check_date: string;
  check_type: StokMinumanCheckType;
  created_at: string;
  employee_name: string | null;
  sesuai: boolean;
}

export interface StoreSettings {
  id: number;
  store_name: string;
  address: string | null;
  phone: string | null;
  receipt_footer: string | null;
  tax_percent: number;
}

// Minimal placeholder so @supabase/ssr generics compile without
// generating the full Supabase CLI type definitions.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Database = any;
