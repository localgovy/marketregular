export type BuyEvent =
  | "item_added"
  | "cart_opened"
  | "checkout_started"
  | "payment_opened"
  | "checkout_problem";

export function noteBuyEvent(name: BuyEvent, problem?: string) {
  if (typeof window === "undefined") return;
  const gtag = (window as Window & { gtag?: (...args: unknown[]) => void }).gtag;
  if (typeof gtag !== "function") return;
  if (name === "checkout_problem") {
    gtag("event", name, { problem_type: problem ?? "unknown" });
    return;
  }
  gtag("event", name);
}
