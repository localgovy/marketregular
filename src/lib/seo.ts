import type { Metadata } from "next";
import { copyText, siteCopy } from "@/content/site-copy";
import { CLAIM_INBOX, LEGAL_ENTITY, SITE_NAME, SITE_URL, SITE_LOGO, SITE_OG, WEEKDAYS } from "@/lib/constants";
import { LAUNCH_CITY, LAUNCH_REGION_NAME, LAUNCH_TZ } from "@/lib/launch";
import { listingScore } from "@/lib/listing-score";
import { safePath } from "@/lib/auth-redirect";
import { externalHref, listingEmail, socialProfileHref } from "@/lib/format";
import type { Market, MarketSchedule, MenuItem, Vendor } from "@/types/database";

export const SITE_DESCRIPTION = copyText(siteCopy["/"].description);

const FOOD_TAGS = new Set(["prepared-food", "bakery", "coffee"]);

/**
 * Google review snippets only honor a short parent allowlist
 * (LocalBusiness, Organization, Product, …). They do not follow
 * schema.org inheritance, so GroceryStore or FoodEstablishment alone
 * is reported as `Invalid object type for field "<parent_node>"`.
 */
function asLocalBusiness(...specific: string[]) {
  const extra = specific.filter((type) => type !== "LocalBusiness");
  return extra.length ? ["LocalBusiness", ...extra] : "LocalBusiness";
}

export const noIndex: Metadata["robots"] = {
  index: false,
  follow: false,
  nocache: true,
  googleBot: { index: false, follow: false },
};

/** Out of the index, still crawled, so internal links keep pointing at the halls. */
export const noIndexFollow: Metadata["robots"] = {
  index: false,
  follow: true,
  googleBot: { index: false, follow: true },
};

export function absoluteUrl(path = "/") {
  const base = SITE_URL.replace(/\/$/, "");
  if (!path || path === "/") return base;
  return `${base}${path.startsWith("/") ? path : `/${path}`}`;
}

export function pageMeta({
  title,
  description,
  path,
  index = true,
  follow = false,
}: {
  title?: string;
  description: string;
  path: string;
  index?: boolean;
  /** Keep crawling a page that is out of the index. */
  follow?: boolean;
}): Metadata {
  return {
    ...(title
      ? {
          // Nested routes use the layout template (`%s · MarketRegular`). `/`
          // does not, so pass the full document title (already includes the brand).
          title: path === "/" ? { absolute: title } : title,
        }
      : {}),
    description,
    alternates: { canonical: path },
    robots: index ? { index: true, follow: true } : follow ? noIndexFollow : noIndex,
  };
}

function storedReturn(cookie: string | null | undefined) {
  if (!cookie) return undefined;
  if (cookie.startsWith("/")) return cookie;
  try {
    const decoded = decodeURIComponent(cookie);
    return decoded.startsWith("/") ? decoded : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Where `/login` sends someone. A query `next` wins. A password reset with no
 * `next` is the account page, and that visit ignores the header return cookie.
 * The cookie is the page the header Sign in link was clicked from.
 */
export function loginReturnPath({
  next,
  reset,
  cookie,
}: {
  next?: string;
  reset?: string;
  cookie?: string | null;
}) {
  if (typeof next === "string") return safePath(next);
  if (reset === "1") return safePath(undefined);
  const stored = storedReturn(cookie);
  if (stored) return safePath(stored);
  return safePath(undefined);
}

export function websiteJsonLd() {
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Organization",
        "@id": `${SITE_URL}/#org`,
        name: SITE_NAME,
        legalName: LEGAL_ENTITY,
        url: SITE_URL,
        logo: {
          "@type": "ImageObject",
          url: `${SITE_URL}${SITE_LOGO}`,
        },
        description:
          "MarketRegular helps people find farmers' markets, vendors, and products across Toronto and the GTA.",
        areaServed: { "@type": "AdministrativeArea", name: LAUNCH_REGION_NAME },
        contactPoint: {
          "@type": "ContactPoint",
          email: CLAIM_INBOX,
          contactType: "customer support",
          url: `${SITE_URL}/about`,
        },
      },
      {
        "@type": "WebSite",
        "@id": `${SITE_URL}/#website`,
        url: SITE_URL,
        name: SITE_NAME,
        alternateName: "Market Regular",
        description: SITE_DESCRIPTION,
        inLanguage: "en-CA",
        publisher: { "@id": `${SITE_URL}/#org` },
      },
    ],
  };
}

/** Homepage only. Inner pages keep the sitewide Organization and WebSite graph. */
export function webPageJsonLd() {
  return {
    "@context": "https://schema.org",
    "@type": "WebPage",
    "@id": `${SITE_URL}/#webpage`,
    url: SITE_URL,
    name: copyText(siteCopy["every page"].documentTitle),
    description: SITE_DESCRIPTION,
    isPartOf: { "@id": `${SITE_URL}/#website` },
    about: { "@id": `${SITE_URL}/#org` },
    inLanguage: "en-CA",
  };
}

function clock(value: string) {
  return value.slice(0, 5);
}

function aggregateRatingJsonLd(row: {
  rating_avg?: number | string | null;
  review_count?: number | null;
}) {
  const score = listingScore(row.rating_avg, row.review_count);
  if (!score) return undefined;
  return {
    "@type": "AggregateRating",
    ratingValue: Number(score.avg.toFixed(2)),
    bestRating: 5,
    worstRating: 1,
    reviewCount: score.count,
  };
}

function sameAsLinks(
  website: string | null | undefined,
  instagram: string | null | undefined,
  tiktok: string | null | undefined,
  facebook: string | null | undefined,
) {
  const list = [
    externalHref(website),
    socialProfileHref("instagram", instagram),
    socialProfileHref("tiktok", tiktok),
    socialProfileHref("facebook", facebook),
  ].filter((url): url is string => Boolean(url));
  if (!list.length) return undefined;
  return list.length === 1 ? list[0] : list;
}

const MONTH_DAY = /^\d{2}-\d{2}$/;

/** `MM-DD` season bounds become this year's window; a wrap-around ends next year. */
function seasonWindow(start: string | null, end: string | null, now = new Date()) {
  if (!start || !end || !MONTH_DAY.test(start) || !MONTH_DAY.test(end)) return {};
  const year = Number(
    new Intl.DateTimeFormat("en-CA", { timeZone: LAUNCH_TZ, year: "numeric" }).format(now),
  );
  const endYear = start <= end ? year : year + 1;
  return { validFrom: `${year}-${start}`, validThrough: `${endYear}-${end}` };
}

function postalAddress(market: Pick<Market, "address" | "city" | "province" | "postal_code">) {
  return {
    "@type": "PostalAddress",
    streetAddress: market.address,
    addressLocality: market.city,
    addressRegion: market.province,
    ...(market.postal_code ? { postalCode: market.postal_code } : {}),
    addressCountry: "CA",
  };
}

function mapUrl(lat: number, lng: number) {
  return `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;
}

function geoFields(lat: number | null, lng: number | null) {
  if (lat == null || lng == null || !Number.isFinite(lat) || !Number.isFinite(lng)) return {};
  return {
    geo: {
      "@type": "GeoCoordinates" as const,
      latitude: lat,
      longitude: lng,
    },
    hasMap: mapUrl(lat, lng),
  };
}

function listingImage(logoUrl: string | null) {
  return externalHref(logoUrl) ?? absoluteUrl(SITE_OG);
}

export function marketJsonLd(
  market: Market & { schedules: MarketSchedule[] },
  now = new Date(),
  contact?: { phone: string | null; email: string | null } | null,
  overrides: Array<{ date: string; closed: boolean; opensAt: string | null; closesAt: string | null }> = [],
) {
  const aggregateRating = aggregateRatingJsonLd(market);
  const url = absoluteUrl(`/markets/${market.slug}`);
  return {
    "@context": "https://schema.org",
    "@type": asLocalBusiness("GroceryStore"),
    "@id": `${url}#market`,
    name: market.name,
    description: market.about ?? undefined,
    url,
    image: listingImage(market.logo_url),
    telephone: contact?.phone ?? undefined,
    email: listingEmail(contact?.email) ?? undefined,
    sameAs: sameAsLinks(market.website, market.instagram, market.tiktok, market.facebook),
    address: postalAddress(market),
    ...geoFields(market.lat, market.lng),
    areaServed: { "@type": "AdministrativeArea", name: LAUNCH_REGION_NAME },
    openingHoursSpecification: market.schedules.map((row) => ({
      "@type": "OpeningHoursSpecification",
      dayOfWeek: WEEKDAYS[row.weekday] ?? "Sunday",
      opens: clock(row.opens_at),
      closes: clock(row.closes_at),
      ...seasonWindow(row.season_start, row.season_end, now),
    })),
    ...(overrides.length
      ? {
          specialOpeningHoursSpecification: overrides.slice(0, 30).map((row) => ({
            "@type": "OpeningHoursSpecification",
            validFrom: row.date,
            validThrough: row.date,
            ...(row.closed ? { opens: "00:00", closes: "00:00" } : { opens: clock(row.opensAt ?? ""), closes: clock(row.closesAt ?? "") }),
          })),
        }
      : {}),
    ...(aggregateRating ? { aggregateRating } : {}),
  };
}

type VendorHallForJsonLd = Pick<
  Market,
  "slug" | "name" | "address" | "city" | "province" | "postal_code" | "lat" | "lng"
>;

function hallPlace(hall: VendorHallForJsonLd) {
  return {
    "@type": "Place" as const,
    name: hall.name,
    url: absoluteUrl(`/markets/${hall.slug}`),
    address: postalAddress(hall),
    ...geoFields(hall.lat, hall.lng),
  };
}

function stallMenu(url: string, menus: MenuItem[]) {
  if (!menus.length) return undefined;
  return {
    "@type": "Menu",
    "@id": `${url}#menu`,
    hasMenuItem: menus.slice(0, 40).map((item) => ({
      "@type": "MenuItem",
      name: item.name,
      ...(item.description ? { description: item.description } : {}),
      ...(item.price_cents != null
        ? {
            offers: {
              "@type": "Offer",
              price: (item.price_cents / 100).toFixed(2),
              priceCurrency: "CAD",
            },
          }
        : {}),
    })),
  };
}

export function vendorJsonLd(
  vendor: Vendor & { menus?: MenuItem[]; markets?: VendorHallForJsonLd[] },
  contact?: { phone: string | null; email: string | null } | null,
) {
  const aggregateRating = aggregateRatingJsonLd(vendor);
  const url = absoluteUrl(`/vendors/${vendor.slug}`);
  const halls = vendor.markets ?? [];
  const menus = vendor.menus ?? [];
  const servesFood = vendor.tags.some((tag) => FOOD_TAGS.has(tag));
  const menu = servesFood ? stallMenu(url, menus) : undefined;

  return {
    "@context": "https://schema.org",
    "@type": servesFood ? asLocalBusiness("FoodEstablishment") : "LocalBusiness",
    "@id": `${url}#vendor`,
    name: vendor.name,
    description: vendor.about ?? undefined,
    url,
    image: listingImage(vendor.logo_url),
    telephone: contact?.phone ?? undefined,
    email: listingEmail(contact?.email) ?? undefined,
    sameAs: sameAsLinks(vendor.website, vendor.instagram, vendor.tiktok, vendor.facebook),
    areaServed: { "@type": "AdministrativeArea", name: LAUNCH_REGION_NAME },
    ...(halls.length === 1 ? { containedInPlace: hallPlace(halls[0]) } : {}),
    ...(menu ? { hasMenu: menu } : {}),
    ...(aggregateRating ? { aggregateRating } : {}),
  };
}

export function breadcrumbJsonLd(trail: Array<{ name: string; path: string }>) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: trail.map((crumb, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: crumb.name,
      item: absoluteUrl(crumb.path),
    })),
  };
}

/**
 * Ordered directory results. Keeps the list machine-readable without repeating each
 * listing's own markup, which lives on the listing page.
 */
export function itemListJsonLd({
  name,
  path,
  items,
}: {
  name: string;
  path: string;
  items: Array<{ name: string; path: string }>;
}) {
  return {
    "@context": "https://schema.org",
    "@type": "ItemList",
    name,
    url: absoluteUrl(path),
    numberOfItems: items.length,
    itemListElement: items.map((item, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: item.name,
      url: absoluteUrl(item.path),
    })),
  };
}

export const HOME_CRUMB = { name: "Home", path: "/" };
export const MARKETS_CRUMB = { name: `${LAUNCH_CITY} farmers' markets`, path: "/markets" };
export const BLOG_CRUMB = { name: "Blog", path: "/blog" };
export const PRODUCTS_CRUMB = { name: "Browse products", path: "/products" };
export const EVENTS_CRUMB = { name: "Market calendar", path: "/events" };
export const ABOUT_CRUMB = { name: `About ${SITE_NAME}`, path: "/about" };

export function blogPostingJsonLd(post: {
  title: string;
  description: string;
  date: string;
  path: string;
}) {
  const url = absoluteUrl(post.path);
  return {
    "@context": "https://schema.org",
    "@type": "BlogPosting",
    headline: post.title,
    description: post.description,
    datePublished: post.date,
    dateModified: post.date,
    inLanguage: "en-CA",
    url,
    mainEntityOfPage: url,
    isPartOf: { "@id": `${SITE_URL}/#website` },
    publisher: { "@id": `${SITE_URL}/#org` },
    author: { "@id": `${SITE_URL}/#org` },
  };
}
