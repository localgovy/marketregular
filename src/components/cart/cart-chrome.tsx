"use client";

import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { useCart } from "@/components/cart/cart-provider";
import { useCartOfferOpen } from "@/components/offer-store";
import { isImportDeskPath } from "@/lib/imports/paths";

const CartBar = dynamic(() => import("@/components/cart/cart-shell").then((mod) => mod.CartBar));
const CartDrawer = dynamic(() => import("@/components/cart/cart-shell").then((mod) => mod.CartDrawer));
const AddedNotice = dynamic(() => import("@/components/cart/cart-shell").then((mod) => mod.AddedNotice));

export function CartChrome() {
  const cart = useCart();
  const cartOpen = useCartOfferOpen();
  const pathname = usePathname() || "/";
  if (isImportDeskPath(pathname)) return null;
  if (!cart.count && !cart.open && !cart.notice && !cartOpen) return null;
  return (
    <>
      <CartBar />
      <CartDrawer />
      <AddedNotice />
    </>
  );
}
