export function menuFormOrigin(entries: Iterable<[string, FormDataEntryValue]>) {
  return JSON.stringify([...entries]
    .filter(([key]) => key !== "expected_revision")
    .map(([key, value]) => [key, typeof value === "string" ? value.replace(/\r\n/g, "\n") : ""])
    .sort(([a], [b]) => a.localeCompare(b)));
}

/** One in-flight apply. A second click does not start another request. */
export function claimApply(pending: { current: boolean }) {
  if (pending.current) return false;
  pending.current = true;
  return true;
}

type PersistedMenuItem = { id: string; price_cents: number | null; revision: string | null };
export type ImportedMenuPrice = { id: string; priceCents: number; revision: string; baseRevision: string };
export type ImportedMenuPrices = Readonly<Record<string, Omit<ImportedMenuPrice, "baseRevision"> & { previousRevisions: string[] }>>;

export function overlayImportedMenu<T extends PersistedMenuItem>(
  items: readonly T[],
  imported: ImportedMenuPrices,
) {
  return items.map((item) => {
    const next = imported[item.id];
    if (!item.revision || !next?.previousRevisions.includes(item.revision)) return item;
    return { ...item, price_cents: next.priceCents, revision: next.revision };
  });
}

/** Retire an overlay even if the server later returns to its former revision. */
export function retainMenuOverlays(items: readonly PersistedMenuItem[], imported: ImportedMenuPrices) {
  const overlays = Object.keys(imported).length;
  if (!overlays) return imported;
  let advanced = false;
  const kept = Object.fromEntries(items.flatMap((item) => {
    const next = imported[item.id];
    const revisionIndex = item.revision ? next?.previousRevisions.indexOf(item.revision) ?? -1 : -1;
    if (!next || revisionIndex < 0 || next.revision === item.revision) return [];
    if (revisionIndex === 0) return [[item.id, next]];
    advanced = true;
    return [[item.id, { ...next, previousRevisions: next.previousRevisions.slice(revisionIndex) }]];
  }));
  return !advanced && Object.keys(kept).length === overlays ? imported : kept;
}

/** Multiple imports can finish before a refresh catches up to the first one. */
export function mergeMenuOverlays(
  persisted: readonly PersistedMenuItem[],
  imported: ImportedMenuPrices,
  applied: readonly ImportedMenuPrice[],
): ImportedMenuPrices {
  const live = new Map(overlayImportedMenu(persisted, imported).map((item) => [item.id, item.revision]));
  const raw = new Map(persisted.map((item) => [item.id, item.revision]));
  const next = { ...imported };
  for (const item of applied) {
    const baseRevision = raw.get(item.id);
    if (!baseRevision || live.get(item.id) !== item.baseRevision) continue;
    if (item.revision === baseRevision) delete next[item.id];
    else {
      const { id, priceCents, revision } = item;
      const previous = imported[id]?.previousRevisions ?? [];
      const index = previous.indexOf(revision);
      next[id] = {
        id,
        priceCents,
        revision,
        previousRevisions: index >= 0 ? previous.slice(0, index) : [...previous, item.baseRevision],
      };
    }
  }
  return next;
}

/** Fields that stay when a save loses a race. The price and revision are replaced. */
export function retainedMenuFields(entries: Iterable<[string, FormDataEntryValue]>) {
  const kept = new Map<string, string>();
  for (const [key, value] of entries) {
    if (key === "price" || key === "expected_revision") continue;
    if (typeof value === "string") kept.set(key, value);
  }
  return kept;
}

export function menuFormsDirty(root: ParentNode) {
  const forms = root.querySelectorAll("form[data-mr-menu='1'], form[data-mr-section='1']");
  for (const node of forms) {
    if (!(node instanceof HTMLFormElement)) continue;
    if (node.getAttribute("aria-busy") === "true") return true;
    const current = menuFormOrigin(new FormData(node).entries());
    if (current !== (node.dataset.mrOrigin ?? "")) return true;
  }
  return false;
}
