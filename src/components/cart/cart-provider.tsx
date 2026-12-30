"use client";

import { createContext, useCallback, useContext, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import {
  CART_STORAGE_KEY,
  addCartLine,
  cartCount,
  emptyCart,
  readStoredCart,
  removeCartLine,
  replaceCartLine,
  restoreCartLine,
  setCartQuantity,
  writeStoredCart,
  type CartAddResult,
  type CartLine,
  type CartState,
} from "@/lib/cart";

type CartContextValue = {
  cart: CartState;
  count: number;
  open: boolean;
  setOpen: (open: boolean) => void;
  notice: { line: CartLine; suggestions: CartLine[] } | null;
  undo: CartLine | null;
  add: (line: CartLine, suggestions?: CartLine[]) => CartAddResult;
  setQuantity: (key: string, quantity: number) => void;
  remove: (key: string) => void;
  undoRemove: () => void;
  clearNotice: () => void;
  update: (fn: (state: CartState) => CartState) => void;
  replaceLine: (key: string, line: CartLine) => ReturnType<typeof replaceCartLine>["result"];
};

const CartContext = createContext<CartContextValue | null>(null);
const listeners = new Set<() => void>();
const SERVER_CART = emptyCart();
let memory = SERVER_CART;
let loaded = false;

function storage() {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function emit() {
  for (const listener of listeners) listener();
}

function readStored() {
  if (typeof window === "undefined") return emptyCart();
  if (!loaded) {
    memory = readStoredCart(storage());
    loaded = true;
  }
  return memory;
}

function latest() {
  const stored = readStoredCart(storage());
  memory = stored.revision >= memory.revision ? stored : memory;
  loaded = true;
  return memory;
}

function writeStored(next: CartState) {
  memory = next;
  loaded = true;
  writeStoredCart(storage(), next);
  emit();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key !== CART_STORAGE_KEY) return;
    memory = readStoredCart({ getItem: () => event.newValue });
    loaded = true;
    emit();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

export function CartProvider({ children }: { children: ReactNode }) {
  const cart = useSyncExternalStore(subscribe, readStored, () => SERVER_CART);
  const [open, setOpen] = useState(false);
  const [notice, setNotice] = useState<CartContextValue["notice"]>(null);
  const [undo, setUndo] = useState<CartLine | null>(null);

  const commit = useCallback((next: CartState) => {
    writeStored(next);
  }, []);

  const value = useMemo<CartContextValue>(() => ({
    cart,
    count: cartCount(cart),
    open,
    setOpen,
    notice,
    undo,
    add(line, suggestions = []) {
      const added = addCartLine(latest(), line);
      commit(added.state);
      if (added.result === "added") {
        setNotice({ line, suggestions: suggestions.slice(0, 2) });
        setUndo(null);
      } else if (added.result === "invalid") {
        setNotice(null);
      }
      return added.result;
    },
    setQuantity(key, quantity) {
      commit(setCartQuantity(latest(), key, quantity));
    },
    remove(key) {
      const removed = removeCartLine(latest(), key);
      commit(removed.state);
      setUndo(removed.removed);
    },
    undoRemove() {
      if (!undo) return;
      commit(restoreCartLine(latest(), undo));
      setUndo(null);
    },
    clearNotice() {
      setNotice(null);
    },
    update(fn) {
      commit(fn(latest()));
    },
    replaceLine(key, line) {
      const replaced = replaceCartLine(latest(), key, line);
      if (replaced.result === "added") commit(replaced.state);
      return replaced.result;
    },
  }), [cart, commit, notice, open, undo]);

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart() {
  const value = useContext(CartContext);
  if (!value) throw new Error("Cart is missing.");
  return value;
}

export function useCartOptional() {
  return useContext(CartContext);
}
