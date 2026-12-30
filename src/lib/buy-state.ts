import type { LiveOffer } from "@/lib/offer-types";
import { lineKey, type CartLine } from "@/lib/cart";

export type BuyState =
  | { kind: "link" }
  | { kind: "missing" }
  | { kind: "paused" }
  | { kind: "stepper"; line: CartLine }
  | { kind: "add"; optionIndex: number }
  | { kind: "choose" };

export function buyState(input: {
  mounted: boolean;
  offerState: "loading" | "ready" | "missing" | "error";
  offer: LiveOffer | null;
  lines: CartLine[];
  marketSlug?: string;
}): BuyState {
  if (input.mounted && input.offerState === "missing") return { kind: "missing" };
  if (input.mounted && input.offerState === "ready" && input.offer && !input.offer.cart) {
    return { kind: "paused" };
  }
  if (!input.mounted || input.offerState === "loading" || input.offerState === "error" || !input.offer?.cart) {
    return { kind: "link" };
  }
  if (!input.offer.options.length) return { kind: "missing" };
  const existing = input.lines.find((line) =>
    line.itemId === input.offer!.itemId
    && input.offer!.options.some((option) => option.marketSlug === line.marketSlug && option.date === line.date && option.kind === line.kind),
  );
  if (existing) return { kind: "stepper", line: existing };
  const vendorDate = input.lines.find((line) => line.vendorSlug === input.offer!.vendorSlug);
  const matching = input.offer.options.findIndex((option) =>
    vendorDate
    && option.marketSlug === vendorDate.marketSlug
    && option.date === vendorDate.date
    && option.kind === vendorDate.kind,
  );
  if (matching >= 0 && !input.offer.reserve) return { kind: "add", optionIndex: matching };
  if (input.offer.options.length === 1 && !input.offer.reserve) return { kind: "add", optionIndex: 0 };
  return { kind: "choose" };
}

export function buyLabel(state: BuyState, name: string, reserve: boolean) {
  if (state.kind === "choose") return reserve ? `Reserve ${name}, choose pickup` : `Add ${name}, choose pickup`;
  if (reserve) return `Reserve ${name}`;
  return `Add ${name}`;
}

export { lineKey };
