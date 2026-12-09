import { AdminForm, AdminSubmit } from "@/components/admin/admin-form";
import { MaintenanceOptOutFields } from "@/components/maintenance-opt-out-fields";
import { AMENITY_TAGS, PRODUCT_TAGS, PROVINCES, RECORD_TAGS } from "@/lib/constants";
import { storedListingStats } from "@/lib/listing-score";
import { readOptOuts } from "@/lib/maintenance-sections";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { saveMarket } from "@/app/actions/admin";
import type { Market } from "@/types/database";

export function MarketForm({ market }: { market?: Market }) {
  const tags = [...PRODUCT_TAGS, ...AMENITY_TAGS, ...RECORD_TAGS];
  return (
    <AdminForm action={saveMarket} className="grid gap-4 sm:grid-cols-2">
      {market ? <input type="hidden" name="id" value={market.id} /> : null}
      <div className="grid gap-1.5 sm:col-span-2">
        <Label htmlFor="name">Name</Label>
        <Input id="name" name="name" required defaultValue={market?.name} />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="slug">Slug</Label>
        <Input id="slug" name="slug" defaultValue={market?.slug} placeholder="auto from name" />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="status">Status</Label>
        <select
          id="status"
          name="status"
          defaultValue={market?.status ?? "draft"}
          className="h-8 rounded-lg border border-input bg-card px-2.5 text-sm"
        >
          <option value="draft">draft</option>
          <option value="published">published</option>
        </select>
      </div>
      <div className="grid gap-1.5 sm:col-span-2">
        <Label htmlFor="about">About</Label>
        <Textarea id="about" name="about" rows={5} defaultValue={market?.about ?? ""} />
      </div>
      <div className="grid gap-1.5 sm:col-span-2">
        <Label htmlFor="address">Address</Label>
        <Input id="address" name="address" required defaultValue={market?.address} />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="city">City</Label>
        <Input id="city" name="city" required defaultValue={market?.city ?? "Toronto"} />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="province">Province</Label>
        <select
          id="province"
          name="province"
          defaultValue={market?.province ?? "ON"}
          className="h-8 rounded-lg border border-input bg-card px-2.5 text-sm"
        >
          {PROVINCES.map((p) => (
            <option key={p.code} value={p.code}>
              {p.code} — {p.name}
            </option>
          ))}
        </select>
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="postal_code">Postal code</Label>
        <Input id="postal_code" name="postal_code" defaultValue={market?.postal_code ?? ""} />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="geofence_radius_m">Geofence (metres)</Label>
        <Input
          id="geofence_radius_m"
          name="geofence_radius_m"
          type="number"
          defaultValue={market?.geofence_radius_m ?? 250}
        />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="lat">Latitude</Label>
        <Input id="lat" name="lat" type="number" step="any" required defaultValue={market?.lat ?? ""} />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="lng">Longitude</Label>
        <Input id="lng" name="lng" type="number" step="any" required defaultValue={market?.lng ?? ""} />
      </div>
      <div className="grid gap-1.5 sm:col-span-2">
        <Label htmlFor="logo_url">Logo URL</Label>
        <Input
          id="logo_url"
          name="logo_url"
          defaultValue={market?.logo_url ?? ""}
          placeholder="Storage public URL"
        />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="rating_avg">Public score</Label>
        <Input
          id="rating_avg"
          name="rating_avg"
          type="number"
          min="1"
          max="5"
          step="0.01"
          defaultValue={storedListingStats(market?.rating_avg, market?.review_count).rating}
          placeholder="4.55"
        />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="review_count">Public reviews</Label>
        <Input
          id="review_count"
          name="review_count"
          type="number"
          min="0"
          step="1"
          defaultValue={storedListingStats(market?.rating_avg, market?.review_count).reviews}
        />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="website">Website</Label>
        <Input id="website" name="website" defaultValue={market?.website ?? ""} />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="instagram">Instagram</Label>
        <Input id="instagram" name="instagram" defaultValue={market?.instagram ?? ""} />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="tiktok">TikTok</Label>
        <Input id="tiktok" name="tiktok" defaultValue={market?.tiktok ?? ""} />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="facebook">Facebook</Label>
        <Input id="facebook" name="facebook" defaultValue={market?.facebook ?? ""} />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="phone">Phone</Label>
        <Input id="phone" name="phone" defaultValue={market?.phone ?? ""} />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="email">Email</Label>
        <Input id="email" name="email" type="email" defaultValue={market?.email ?? ""} />
      </div>
      <div className="grid gap-1.5 sm:col-span-2">
        <Label htmlFor="tags">Tags (comma separated)</Label>
        <Input
          id="tags"
          name="tags"
          defaultValue={market?.tags.join(", ")}
          placeholder={tags.slice(0, 6).join(", ")}
        />
      </div>
      {market ? (
        <>
          <input type="hidden" name="rating_avg_loaded" value={storedListingStats(market.rating_avg, market.review_count).rating} />
          <input type="hidden" name="review_count_loaded" value={storedListingStats(market.rating_avg, market.review_count).reviews} />
        </>
      ) : null}
      <div className="grid gap-1 sm:col-span-2">
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="featured" defaultChecked={market?.featured} />
          Featured
        </label>
        <p className="text-sm text-muted-foreground">The homepage does not use this.</p>
      </div>
      {market ? (
        <MaintenanceOptOutFields
          noun="market"
          selected={readOptOuts("market", market.maintenance_opt_outs)}
        />
      ) : null}
      <AdminSubmit className="w-fit" pendingLabel="Saving…">
        Save market
      </AdminSubmit>
    </AdminForm>
  );
}
