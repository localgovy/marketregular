import Link from "next/link";
import { fetchAllRows, requireAdmin } from "@/lib/admin";
import { manualListings, sectionListings, type MaintenanceListing } from "@/lib/maintenance-sections";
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
    {
      label: "Vendors",
      href: "/admin/vendors",
      manual: manualListings("vendor", vendors),
      picked: sectionListings("vendor", vendors),
    },
    {
      label: "Markets",
      href: "/admin/markets",
      manual: manualListings("market", markets),
      picked: sectionListings("market", markets),
    },
  ];

  return (
    <div className="grid gap-10">
      <p className="text-base text-muted-foreground">
        These owners keep the whole listing, or the sections named beside them. {SITE_NAME} keeps every other
        part current.
      </p>
      {groups.map((group) => (
        <section key={group.href} className="grid gap-6">
          <h2>{group.label}</h2>
          <div>
            <h3>Updated manually</h3>
            {group.manual.length ? (
              <ul className="mt-2 divide-y divide-border">
                {group.manual.map((row) => (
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
          </div>
          <div>
            <h3>Picked sections</h3>
            {group.picked.length ? (
              <ul className="mt-2 divide-y divide-border">
                {group.picked.map((row) => (
                  <li key={row.id} className="py-2">
                    <Link href={`${group.href}/${row.id}`} className="text-base font-medium hover:underline">
                      {row.name}
                    </Link>
                    <span className="text-base text-muted-foreground"> — {row.labels.join(", ")}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-base text-muted-foreground">
                No {group.label.toLowerCase()} have picked sections.
              </p>
            )}
          </div>
        </section>
      ))}
    </div>
  );
}
