export function importAccess(input: {
  userId: string | null;
  mustSetPassword: boolean;
  preview: boolean;
  writes: boolean;
  ownsVendor: boolean;
  intent: "preview" | "commit" | "receipt";
}) {
  if (!input.userId) return { ok: false as const, status: 401, error: "Sign in first." };
  if (input.mustSetPassword) return { ok: false as const, status: 403, error: "Set a password first." };
  if (!input.preview) return { ok: false as const, status: 404, error: "Not found." };
  if (input.intent === "commit" && !input.writes) return { ok: false as const, status: 404, error: "Not found." };
  if (!input.ownsVendor) return { ok: false as const, status: 403, error: "That vendor is not yours." };
  return { ok: true as const };
}
