import {
  assignMenuItemSection,
  deleteMenuItem,
  moveMenuSection,
  renameMenuSection,
  saveMenuItem,
} from "@/app/actions/admin";
import { AdminForm, AdminSubmit } from "@/components/admin/admin-form";
import { MaintenanceOverride } from "@/components/maintenance-opt-out-fields";
import { MenuSectionFields } from "@/components/menu-section-fields";
import { CaretDownMark, CaretUpMark } from "@/components/marks";
import { Input } from "@/components/ui/input";
import { menuCategoryLabel, menuInProductSearch } from "@/lib/data/product-search";
import { menuSectionsFromItems, type MenuSectionRef } from "@/lib/menu-sections";
import type { MenuItem } from "@/types/database";

type AdminMenu = MenuItem & { product_category: string | null };

export function AdminVendorMenu({
  vendorId,
  menus,
  menuLeftAlone,
}: {
  vendorId: string;
  menus: AdminMenu[];
  menuLeftAlone: boolean;
}) {
  const sections = menuSectionsFromItems(menus);
  return (
    <section>
      <h2>Menu items</h2>
      {menuLeftAlone ? (
        <p className="mt-2 text-base text-muted-foreground">Menu stays with this vendor.</p>
      ) : null}
      <AdminMenuSections
        vendorId={vendorId}
        sections={sections}
        menuLeftAlone={menuLeftAlone}
      />
      <ul className="mt-3 divide-y divide-border">
        {menus.map((item) => {
          const inSearch = menuInProductSearch(item.product_category);
          return (
            <li key={item.id} className="grid gap-3 py-3">
              <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 text-sm">
                <div>
                  <p>
                    {item.name}
                    {item.price_cents != null ? ` · $${(item.price_cents / 100).toFixed(2)}` : ""}
                  </p>
                  {item.menu_section ? (
                    <p className="text-sm text-muted-foreground">{item.menu_section}</p>
                  ) : null}
                  {item.product_category ? (
                    <p className="text-sm text-muted-foreground">{menuCategoryLabel(item.product_category)}</p>
                  ) : null}
                  {inSearch ? null : (
                    <p className="text-sm text-muted-foreground">On the vendor page. Not in product search.</p>
                  )}
                </div>
                <AdminForm action={deleteMenuItem} className="flex flex-wrap items-center gap-3">
                  <input type="hidden" name="vendor_id" value={vendorId} />
                  <input type="hidden" name="item_id" value={item.id} />
                  <MaintenanceOverride show={menuLeftAlone} />
                  <AdminSubmit variant="ghost" size="sm" pendingLabel="Removing…">
                    Remove
                  </AdminSubmit>
                </AdminForm>
              </div>
              <AdminForm action={assignMenuItemSection} className="grid gap-2 sm:grid-cols-2">
                <input type="hidden" name="vendor_id" value={vendorId} />
                <input type="hidden" name="item_id" value={item.id} />
                <MenuSectionFields
                  id={`${item.id}-section`}
                  sections={sections}
                  defaultSection={item.menu_section}
                />
                <MaintenanceOverride show={menuLeftAlone} className="sm:col-span-2" />
                <AdminSubmit variant="outline" className="w-fit" pendingLabel="Saving…">
                  Save section
                </AdminSubmit>
              </AdminForm>
            </li>
          );
        })}
      </ul>
      <AdminForm action={saveMenuItem} resetOnSuccess className="mt-4 grid gap-2 sm:grid-cols-2">
        <input type="hidden" name="vendor_id" value={vendorId} />
        <Input name="name" placeholder="Item name" required maxLength={160} aria-label="Item name" />
        <Input name="price_cents" placeholder="Price CAD (e.g. 8.50)" aria-label="Price" inputMode="decimal" />
        <Input name="description" placeholder="Description" aria-label="Description" maxLength={2000} className="sm:col-span-2" />
        <Input name="season" placeholder="Season" aria-label="Season" maxLength={120} />
        <Input name="dietary" placeholder="Dietary tags, comma sep" aria-label="Dietary tags" />
        <MenuSectionFields id={`${vendorId}-new-item`} sections={sections} />
        <MaintenanceOverride show={menuLeftAlone} className="sm:col-span-2" />
        <AdminSubmit className="w-fit" pendingLabel="Saving…">
          Add item
        </AdminSubmit>
      </AdminForm>
    </section>
  );
}

function AdminMenuSections({
  vendorId,
  sections,
  menuLeftAlone,
}: {
  vendorId: string;
  sections: MenuSectionRef[];
  menuLeftAlone: boolean;
}) {
  if (!sections.length) return null;
  return (
    <div className="mt-4 grid gap-3">
      <h3>Sections</h3>
      <p className="text-sm text-muted-foreground">
        Up to 5 named groups on the vendor page. Rename or reorder them here.
      </p>
      <ul className="grid gap-3">
        {sections.map((section, index) => (
          <li
            key={section.name}
            className="grid gap-2 border-b border-border py-3 last:border-b-0 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end"
          >
            <AdminForm action={renameMenuSection} className="grid gap-1.5 min-w-0">
              <input type="hidden" name="vendor_id" value={vendorId} />
              <input type="hidden" name="from" value={section.name} />
              <label htmlFor={`${vendorId}-admin-section-${index}`} className="text-sm font-medium">
                Name
              </label>
              <div className="flex flex-wrap items-end gap-2">
                <Input
                  id={`${vendorId}-admin-section-${index}`}
                  name="name"
                  required
                  maxLength={40}
                  defaultValue={section.name}
                  className="min-w-0 flex-1"
                />
                <MaintenanceOverride show={menuLeftAlone} />
                <AdminSubmit pendingLabel="Saving…">Rename</AdminSubmit>
              </div>
            </AdminForm>
            <div className="flex items-center gap-1">
              <AdminForm action={moveMenuSection}>
                <input type="hidden" name="vendor_id" value={vendorId} />
                <input type="hidden" name="section" value={section.name} />
                <input type="hidden" name="direction" value="up" />
                <MaintenanceOverride show={menuLeftAlone} />
                <AdminSubmit
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Move up"
                  disabled={index === 0}
                >
                  <CaretUpMark size="control" />
                </AdminSubmit>
              </AdminForm>
              <AdminForm action={moveMenuSection}>
                <input type="hidden" name="vendor_id" value={vendorId} />
                <input type="hidden" name="section" value={section.name} />
                <input type="hidden" name="direction" value="down" />
                <MaintenanceOverride show={menuLeftAlone} />
                <AdminSubmit
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Move down"
                  disabled={index === sections.length - 1}
                >
                  <CaretDownMark size="control" />
                </AdminSubmit>
              </AdminForm>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
