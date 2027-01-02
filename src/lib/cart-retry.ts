export function reuseWebCartPurchase(input: {
  existing: {
    id: string;
    buyer_id: string | null;
    guest_email: string | null;
  };
  buyerId: string | null;
  guestEmail: string;
}): { purchaseId: string } | { error: string } {
  const sameBuyer = (input.existing.buyer_id ?? null) === (input.buyerId ?? null);
  const sameEmail = (input.existing.guest_email ?? "").trim().toLowerCase() === input.guestEmail.trim().toLowerCase();
  if (!sameBuyer || !sameEmail) {
    return { error: "This checkout changed. Refresh and try again." };
  }
  return { purchaseId: input.existing.id };
}
