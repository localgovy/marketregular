import Link from "next/link";
import { fetchAllRows, requireAdmin } from "@/lib/admin";
import { manualListings, type MaintenanceListing } from "@/lib/maintenance-sections";
import { isSupabaseConfigured, SITE_NAME } from "@/lib/constants";

export default async function AdminUpdatesPage() {
  if (!isSupabaseConfigured()) return null;
  const { supabase } = await requireAdmin();
  if (!supabase) return null;
  const [vendors, markets] = await Promise.all([
    fetchAllRows<MaintenanceListing>((from, to) =>
      supabase.from("vendors").select("id, name, maintenance_opt_outs").order("name").range(from, to),
    ),
    fetchAllRows<MaintenanceListing>((from, to) =>
      supabase.from("markets").select("id, name, maintenance_opt_outs").order("name").range(from, to),
    ),
  ]);
  const groups = [
    { label: "Vendors", href: "/admin/vendors", rows: manualListings("vendor", vendors) },
    { label: "Markets", href: "/admin/markets", rows: manualListings("market", markets) },
  ];

  return (
    <div className="grid gap-10">
      <p className="text-base text-muted-foreground">
        These are updated manually, so upkeep from public sources skips them. {SITE_NAME} keeps every other
        listing current.
      </p>
      {groups.map((group) => (
        <section key={group.href}>
          <h2>{group.label}</h2>
          {group.rows.length ? (
            <ul className="mt-2 divide-y divide-border">
              {group.rows.map((row) => (
                <li key={row.id} className="py-2">
                  <Link href={`${group.href}/${row.id}`} className="text-base font-medium hover:underline">
                    {row.name}
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 text-base text-muted-foreground">
              No {group.label.toLowerCase()} are updated manually.
            </p>
          )}
        </section>
      ))}
    </div>
  );
}
