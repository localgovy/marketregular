"use client";

import { BasketMark } from "@/components/marks";
import { useCart } from "@/components/cart/cart-provider";
import { useCartOfferOpen } from "@/components/offer-store";
import { noteBuyEvent } from "@/lib/buy-events";

export function CartButton() {
  const cart = useCart();
  const cartOpen = useCartOfferOpen();
  if (!cart.count && !cartOpen) return null;
  return (
    <button
      type="button"
      onClick={() => {
        cart.setOpen(true);
        noteBuyEvent("cart_opened");
      }}
      className="inline-flex h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 px-2.5 text-sm font-medium whitespace-nowrap text-chalk transition-colors hover:bg-chalk/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-chalk sm:h-10"
      aria-label={cart.count ? `Cart, ${cart.count} items` : "Cart"}
    >
      <BasketMark size="chip" className="shrink-0" />
      <span className="hidden sm:inline">Cart</span>
      {cart.count ? <span className="type-nums">{cart.count}</span> : null}
    </button>
  );
}
