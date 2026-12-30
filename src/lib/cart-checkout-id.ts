/** Same Checkout Session label on every retry of one vendor payment. */
export function cartCheckoutIdentifier(chargeId: string) {
  return `marketregular_stall_checkout_${chargeId.slice(0, 8).replace(/\d/g, (digit: string) => String.fromCharCode(103 + Number(digit)))}`;
}
