import { ProductsScreen, productsMetadata } from "@/app/products/screen";
import { JsonLd } from "@/components/json-ld";
import { breadcrumbJsonLd, HOME_CRUMB, PRODUCTS_CRUMB } from "@/lib/seo";

/** Cold directory reads can be slow. Past this, kill the function instead of holding it. */
export const maxDuration = 60;

/**
 * The unfiltered catalogue. A number literal equal to DIRECTORY_REVALIDATE_SECONDS.
 * Query strings are rewritten to the search route or a browse page.
 */
export const revalidate = 86400;

export function generateMetadata() {
  return productsMetadata({ filtered: false, path: "/products" });
}

export default function ProductsPage() {
  return (
    <>
      <JsonLd data={breadcrumbJsonLd([HOME_CRUMB, PRODUCTS_CRUMB])} />
      <ProductsScreen aisle={null} sort="featured" />
    </>
  );
}
