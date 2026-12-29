"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import clsx from "clsx";
import {
  ShoppingCart,
  Package,
  Users,
  BarChart3,
  Settings,
  LogOut,
  Store,
  History,
  Printer,
  Contact,
  MoreHorizontal,
  X,
  Wallet,
  CupSoda,
  TrendingUp,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import type { Role } from "@/lib/types";
import { PrinterConnectModal } from "@/components/layout/PrinterConnectModal";
import { useAutoReconnectPrinter } from "@/hooks/useAutoReconnectPrinter";

interface NavItem {
  href: string;
  label: string;
  icon: React.ComponentType<{ size?: number }>;
  roles: Role[];
}

const NAV_ITEMS: NavItem[] = [
  { href: "/kasir", label: "Kasir", icon: ShoppingCart, roles: ["owner", "admin", "kasir"] },
  { href: "/riwayat", label: "Riwayat", icon: History, roles: ["owner", "admin", "kasir"] },
  { href: "/member", label: "Member", icon: Contact, roles: ["owner", "admin", "kasir"] },
  { href: "/produk", label: "Produk", icon: Package, roles: ["owner", "admin"] },
  { href: "/analisa", label: "Analisa", icon: TrendingUp, roles: ["owner", "admin"] },
  { href: "/laporan", label: "Laporan", icon: BarChart3, roles: ["owner", "admin"] },
  { href: "/cashflow", label: "Cashflow", icon: Wallet, roles: ["owner", "admin", "kasir"] },
  { href: "/stok-minuman", label: "Stok Minuman", icon: CupSoda, roles: ["owner", "admin", "kasir"] },
  { href: "/karyawan", label: "Karyawan", icon: Users, roles: ["owner", "admin"] },
  { href: "/pengaturan", label: "Pengaturan", icon: Settings, roles: ["owner", "admin"] },
];

// Berapa item yang tampil langsung di bottom nav mobile, sisanya masuk "Lainnya".
const MOBILE_PRIMARY_COUNT = 3;

// Owner gak ngasir di HP, jadi urutan bottom nav-nya diganti fokus ke Riwayat/Laporan/Produk.
const OWNER_MOBILE_PRIMARY_HREFS = ["/riwayat", "/laporan", "/produk"];

export function Sidebar({
  role,
  fullName,
  storeName,
}: {
  role: Role;
  fullName: string;
  storeName?: string | null;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [printerModalOpen, setPrinterModalOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  useAutoReconnectPrinter();

  const items = NAV_ITEMS.filter((item) => item.roles.includes(role));

  let mobilePrimary: NavItem[];
  let mobileMore: NavItem[];
  if (role === "owner") {
    // Owner jarang ngasir di HP - bottom nav fokus admin, Kasir tetap ada tapi disembunyiin
    // ke "Lainnya" (bukan dihilangin total) buat sesekali cek/tes.
    mobilePrimary = OWNER_MOBILE_PRIMARY_HREFS
      .map((href) => items.find((item) => item.href === href))
      .filter((item): item is NavItem => Boolean(item));
    mobileMore = items.filter((item) => !OWNER_MOBILE_PRIMARY_HREFS.includes(item.href));
  } else {
    mobilePrimary = items.slice(0, MOBILE_PRIMARY_COUNT);
    mobileMore = items.slice(MOBILE_PRIMARY_COUNT);
  }
  const isMoreActive = mobileMore.some((item) => pathname.startsWith(item.href));

  async function handleLogout() {
    const supabase = createClient();
    await supabase.auth.signOut();
    router.push("/login");
    router.refresh();
  }

  return (
    <>
      {/* Sidebar desktop */}
      <aside className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col overflow-y-auto bg-slate-950 text-slate-300 md:flex">
        <div className="flex items-center gap-3 px-5 py-5">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-blue-500 to-blue-700 text-white shadow-lg shadow-blue-600/30">
            <Store size={20} />
          </div>
          <div className="min-w-0 leading-tight">
            <p className="truncate font-bold text-white">Kasir App</p>
            {storeName && <p className="truncate text-xs text-slate-500">{storeName}</p>}
          </div>
        </div>

        <nav className="flex-1 space-y-1 px-3 py-2">
          <p className="px-3 pb-2 pt-1 text-[10px] font-semibold uppercase tracking-widest text-slate-600">Menu</p>
          {items.map((item) => {
            const active = pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={clsx(
                  "relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors",
                  active ? "bg-white/10 text-white" : "text-slate-400 hover:bg-white/5 hover:text-white"
                )}
              >
                {active && <span className="absolute left-0 top-2 bottom-2 w-1 rounded-r-full bg-blue-500" />}
                <span className={clsx(active ? "text-blue-400" : "")}>
                  <item.icon size={18} />
                </span>
                {item.label}
              </Link>
            );
          })}
          <button
            onClick={() => setPrinterModalOpen(true)}
            className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-slate-400 transition-colors hover:bg-white/5 hover:text-white"
          >
            <Printer size={18} />
            Sambungkan Printer
          </button>
        </nav>

        <div className="m-3 rounded-2xl bg-white/5 p-3">
          <div className="mb-3 flex items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-800 text-sm font-bold text-white">
              {fullName.trim().charAt(0).toUpperCase() || "?"}
            </div>
            <div className="min-w-0 text-xs">
              <p className="truncate font-semibold text-white">{fullName}</p>
              <p className="capitalize text-slate-500">{role}</p>
            </div>
          </div>
          <button
            onClick={handleLogout}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-white/5 px-3 py-2 text-sm font-medium text-red-400 transition-colors hover:bg-red-500/15 hover:text-red-300"
          >
            <LogOut size={16} />
            Keluar
          </button>
        </div>
      </aside>

      {/* Bottom nav mobile - dibatasi biar gak penuh sesak */}
      <nav className="fixed inset-x-0 bottom-0 z-40 flex border-t border-white/10 bg-slate-950 px-1 pb-[env(safe-area-inset-bottom)] md:hidden">
        {mobilePrimary.map((item) => {
          const active = pathname.startsWith(item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              className={clsx(
                "flex flex-1 flex-col items-center gap-0.5 py-2 text-[11px] font-medium",
                active ? "text-white" : "text-slate-500"
              )}
            >
              <span
                className={clsx(
                  "flex h-7 w-12 items-center justify-center rounded-full transition",
                  active ? "bg-blue-600 text-white" : ""
                )}
              >
                <item.icon size={19} />
              </span>
              {item.label}
            </Link>
          );
        })}
        <button
          onClick={() => setMoreOpen(true)}
          className={clsx(
            "flex flex-1 flex-col items-center gap-0.5 py-2 text-[11px] font-medium",
            isMoreActive ? "text-white" : "text-slate-500"
          )}
        >
          <span
            className={clsx(
              "flex h-7 w-12 items-center justify-center rounded-full transition",
              isMoreActive ? "bg-blue-600 text-white" : ""
            )}
          >
            <MoreHorizontal size={19} />
          </span>
          Lainnya
        </button>
      </nav>

      {/* Bottom sheet "Lainnya" - mobile */}
      {moreOpen && (
        <div className="fixed inset-0 z-50 flex items-end md:hidden">
          <div className="absolute inset-0 bg-black/40" onClick={() => setMoreOpen(false)} />
          <div className="relative w-full rounded-t-2xl bg-white p-4 pb-6">
            <div className="mb-3 flex items-center justify-between">
              <p className="text-sm font-semibold text-slate-800">Menu Lainnya</p>
              <button onClick={() => setMoreOpen(false)} className="text-slate-400">
                <X size={20} />
              </button>
            </div>

            <div className="grid grid-cols-4 gap-3">
              {mobileMore.map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => setMoreOpen(false)}
                  className={clsx(
                    "flex flex-col items-center gap-1 rounded-lg py-2 text-[11px] font-medium",
                    pathname.startsWith(item.href) ? "text-blue-600" : "text-slate-600"
                  )}
                >
                  <item.icon size={22} />
                  {item.label}
                </Link>
              ))}
              <button
                onClick={() => {
                  setMoreOpen(false);
                  setPrinterModalOpen(true);
                }}
                className="flex flex-col items-center gap-1 rounded-lg py-2 text-[11px] font-medium text-slate-600"
              >
                <Printer size={22} />
                Printer
              </button>
            </div>

            <div className="mt-4 border-t border-slate-100 pt-4">
              <p className="truncate px-1 text-xs font-medium text-slate-700">{fullName}</p>
              <p className="px-1 text-xs capitalize text-slate-400">{role}</p>
              <button
                onClick={handleLogout}
                className="mt-2 flex w-full items-center gap-2 rounded-lg px-1 py-2 text-sm font-medium text-red-600"
              >
                <LogOut size={18} />
                Keluar
              </button>
            </div>
          </div>
        </div>
      )}

      <PrinterConnectModal open={printerModalOpen} onClose={() => setPrinterModalOpen(false)} />
    </>
  );
}
