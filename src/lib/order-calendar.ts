const OPEN = new Set(["paid", "reserved", "partially_refunded"]);

function utcStamp(iso: string) {
  const date = new Date(iso);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}T${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`;
}

function escapeText(value: string) {
  return value.replaceAll("\\", "\\\\").replaceAll(";", "\\;").replaceAll(",", "\\,").replaceAll("\n", "\\n");
}

export function orderCalendar(loaded: {
  charges: Array<Record<string, unknown>>;
  vendors: Array<Record<string, unknown>>;
  markets: Array<Record<string, unknown>>;
}) {
  const seen = new Set<string>();
  const events = loaded.charges.flatMap((charge) => {
    if (!OPEN.has(String(charge.status ?? ""))) return [];
    if (!charge.pickup_starts_at || !charge.pickup_ends_at) return [];
    const group = typeof charge.pickup_group_id === "string" ? charge.pickup_group_id : String(charge.id);
    if (seen.has(group)) return [];
    seen.add(group);
    const vendor = loaded.vendors.find((item) => item.id === charge.vendor_id);
    const market = loaded.markets.find((item) => item.id === charge.market_id);
    const title = `Pickup at ${typeof vendor?.name === "string" ? vendor.name : "vendor"}`;
    const place = [market?.name, market?.address, market?.city].filter(Boolean).join(", ");
    return [[
      "BEGIN:VEVENT",
      `UID:${group}@marketregular.com`,
      `DTSTAMP:${utcStamp(new Date().toISOString())}`,
      `DTSTART:${utcStamp(String(charge.pickup_starts_at))}`,
      `DTEND:${utcStamp(String(charge.pickup_ends_at))}`,
      `SUMMARY:${escapeText(title)}`,
      place ? `LOCATION:${escapeText(place)}` : null,
      "END:VEVENT",
    ].filter(Boolean).join("\r\n")];
  });
  return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//MarketRegular//Order//EN", ...events, "END:VCALENDAR"].join("\r\n");
}
