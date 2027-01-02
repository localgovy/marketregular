export async function admitImportActor(input: {
  ownsVendor: boolean;
  published: boolean;
  takeProbe: () => Promise<boolean>;
}): Promise<{ ok: true } | { ok: false; status: 404 | 429; error: string }> {
  if (input.ownsVendor && input.published) return { ok: true };
  if (input.ownsVendor) return { ok: false, status: 404, error: "Not found." };
  const allowed = await input.takeProbe();
  if (!allowed) return { ok: false, status: 429, error: "Wait a bit, then try again." };
  return { ok: false, status: 404, error: "Not found." };
}
