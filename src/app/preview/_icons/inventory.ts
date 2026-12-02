import {
  FOOD_CATEGORIES,
  GOODS_CATEGORIES,
  LEGACY_GOODS_CATEGORIES,
  PET_FOOD_CATEGORY,
} from "@/lib/product-categories";
import { PRODUCT_CATEGORY_LABELS, type ProductCategory } from "@/types/database";

export type GroupId = "nav" | "food" | "goods" | "market" | "vendor" | "buying" | "controls";

export type MarkName =
  | "CrateMark"
  | "TagMark"
  | "PlateMark"
  | "WeekMark"
  | "BlocksMark"
  | "RulesMark"
  | "SlatsMark"
  | "TallyMark"
  | "TicketMark"
  | "SignMark"
  | "AsteriskMark"
  | "MapleMark"
  | "SearchMark"
  | "CaretLeftMark"
  | "CaretRightMark"
  | "CaretUpMark"
  | "CaretDownMark"
  | "CloseMark"
  | "CheckMark"
  | "VerifiedMark"
  | "BangMark"
  | "PlusMark"
  | "InstagramMark"
  | "FacebookMark"
  | "TikTokMark";

export const GROUPS: { id: GroupId; label: string; note: string }[] = [
  { id: "nav", label: "Navigation and sections", note: "Header links, home panels and page sections." },
  { id: "food", label: "Food", note: "Every food category a vendor can list under." },
  { id: "goods", label: "Goods", note: "Goods categories, the older craft buckets, pet food and Other." },
  { id: "market", label: "Market types", note: "Building, season and the amenities shoppers filter by." },
  { id: "vendor", label: "Vendor types", note: "Who runs the stall, plus diet tags." },
  { id: "buying", label: "Buying", note: "Buy, reserve, pickup, delivery and the receipt." },
  { id: "controls", label: "Controls and status", note: "Controls, contact links and toast states." },
];

export type IconDef = { key: string; label: string; group: GroupId; today?: MarkName };

const category = (key: ProductCategory, group: GroupId): IconDef => ({
  key,
  label: PRODUCT_CATEGORY_LABELS[key],
  group,
  today: "TagMark",
});

const GOODS: ProductCategory[] = [...GOODS_CATEGORIES, ...LEGACY_GOODS_CATEGORIES, PET_FOOD_CATEGORY];

export const ICONS: IconDef[] = [
  { key: "home", label: "Home", group: "nav" },
  { key: "calendar", label: "Calendar", group: "nav", today: "WeekMark" },
  { key: "markets", label: "Markets", group: "nav", today: "PlateMark" },
  { key: "products", label: "Products", group: "nav", today: "TagMark" },
  { key: "blog", label: "Blog", group: "nav", today: "SignMark" },
  { key: "feed", label: "Feed", group: "nav" },
  { key: "map", label: "Map", group: "nav", today: "BlocksMark" },
  { key: "picks", label: "Regulars' picks", group: "nav", today: "TallyMark" },
  { key: "account", label: "Account", group: "nav" },
  { key: "portal", label: "Vendor and market portal", group: "nav" },

  ...FOOD_CATEGORIES.map((key) => category(key, "food")),
  ...GOODS.map((key) => category(key, "goods")),

  { key: "indoor", label: "Indoor", group: "market", today: "RulesMark" },
  { key: "outdoor", label: "Outdoor", group: "market" },
  { key: "year-round", label: "Year-round", group: "market" },
  { key: "seasonal", label: "Seasonal", group: "market" },
  { key: "holiday", label: "Holiday market", group: "market" },
  { key: "transit", label: "Near transit", group: "market" },
  { key: "parking", label: "Parking", group: "market" },
  { key: "accessible", label: "Accessible", group: "market" },
  { key: "card", label: "Card accepted", group: "market" },
  { key: "cash", label: "ATM on site", group: "market" },

  { key: "farm", label: "Farm or grower", group: "vendor", today: "CrateMark" },
  { key: "kitchen", label: "Kitchen or caterer", group: "vendor", today: "CrateMark" },
  { key: "maker", label: "Maker", group: "vendor", today: "CrateMark" },
  { key: "brewery", label: "Brewery or cidery", group: "vendor", today: "CrateMark" },
  { key: "winery", label: "Winery", group: "vendor", today: "CrateMark" },
  { key: "mushrooms", label: "Mushroom grower", group: "vendor", today: "CrateMark" },
  { key: "organic", label: "Organic", group: "vendor" },
  { key: "vegan", label: "Vegan", group: "vendor" },
  { key: "gluten-free", label: "Gluten-free", group: "vendor" },

  { key: "buy", label: "Buy", group: "buying" },
  { key: "reserve", label: "Reserve", group: "buying" },
  { key: "pickup", label: "Pickup", group: "buying" },
  { key: "delivery", label: "Delivery", group: "buying" },
  { key: "receipt", label: "Receipt", group: "buying" },

  { key: "search", label: "Search", group: "controls", today: "SearchMark" },
  { key: "filter", label: "Filter", group: "controls", today: "SlatsMark" },
  { key: "close", label: "Close", group: "controls", today: "CloseMark" },
  { key: "back", label: "Back", group: "controls", today: "CaretLeftMark" },
  { key: "next", label: "Next", group: "controls", today: "CaretRightMark" },
  { key: "expand", label: "Expand", group: "controls", today: "CaretDownMark" },
  { key: "collapse", label: "Collapse", group: "controls", today: "CaretUpMark" },
  { key: "check", label: "Selected", group: "controls", today: "CheckMark" },
  { key: "add", label: "Add", group: "controls", today: "PlusMark" },
  { key: "save", label: "Save", group: "controls", today: "TicketMark" },
  { key: "saved", label: "Saved", group: "controls", today: "TicketMark" },
  { key: "external", label: "Opens elsewhere", group: "controls" },
  { key: "pin", label: "Location", group: "controls", today: "SlatsMark" },
  { key: "clock", label: "Hours", group: "controls" },
  { key: "open", label: "Open now", group: "controls", today: "WeekMark" },
  { key: "phone", label: "Phone", group: "controls" },
  { key: "email", label: "Email", group: "controls" },
  { key: "website", label: "Website", group: "controls", today: "SignMark" },
  { key: "info", label: "Info", group: "controls", today: "PlateMark" },
  { key: "warning", label: "Warning", group: "controls", today: "BangMark" },
  { key: "error", label: "Error", group: "controls", today: "CloseMark" },
  { key: "loading", label: "Loading", group: "controls", today: "WeekMark" },
  { key: "edit", label: "Edit", group: "controls" },
  { key: "delete", label: "Delete", group: "controls" },
  { key: "photo", label: "Photo", group: "controls" },
  { key: "verified", label: "Claimed listing", group: "controls", today: "VerifiedMark" },
  { key: "rating", label: "Shopper notes", group: "controls", today: "AsteriskMark" },
];

export const LABEL = Object.fromEntries(ICONS.map((icon) => [icon.key, icon.label])) as Record<string, string>;

export type Flag = "meanings" | "name" | "detail" | "grid" | "unused" | "colour" | "official";

export const FLAG_LABEL: Record<Flag, string> = {
  meanings: "Several meanings",
  name: "Name does not match picture",
  detail: "Too detailed at 14–16px",
  grid: "Off the 24 grid",
  unused: "Not used",
  colour: "Hard-coded colour",
  official: "Keep official shape",
};

export type CurrentMark = {
  name: MarkName;
  draws: string;
  standsFor: string;
  uses: number;
  files: number;
  flags: Flag[];
};

/** Render sites outside marks.tsx and /preview, counted from src. */
export const CURRENT_MARKS: CurrentMark[] = [
  {
    name: "CrateMark",
    draws: "Crate with an apple, a carrot and berries",
    standsFor: "Vendor logo fallback, featured vendors, selling today, every menu section, product groups",
    uses: 10,
    files: 9,
    flags: ["meanings", "detail"],
  },
  {
    name: "TagMark",
    draws: "Price tag",
    standsFor: "Products, every category chip and tile, product photo fallback",
    uses: 12,
    files: 9,
    flags: ["meanings"],
  },
  {
    name: "PlateMark",
    draws: "Stall number plate",
    standsFor: "Markets, market filter, the Products and markets bar, product spotlight, info toast",
    uses: 9,
    files: 9,
    flags: ["meanings"],
  },
  {
    name: "WeekMark",
    draws: "Week calendar",
    standsFor: "Calendar, later today, selling today, upcoming results, loading spinner",
    uses: 9,
    files: 7,
    flags: ["meanings"],
  },
  {
    name: "BlocksMark",
    draws: "Street blocks",
    standsFor: "Map, every market link, map placeholder",
    uses: 5,
    files: 5,
    flags: ["meanings"],
  },
  {
    name: "RulesMark",
    draws: "Market hall",
    standsFor: "Market logo fallback, market list headers",
    uses: 3,
    files: 3,
    flags: ["name"],
  },
  {
    name: "SlatsMark",
    draws: "Awning over a magnifier",
    standsFor: "Where they sell, find a product",
    uses: 2,
    files: 2,
    flags: ["name", "detail"],
  },
  {
    name: "TallyMark",
    draws: "Prize rosette",
    standsFor: "Regulars' picks, top five",
    uses: 3,
    files: 3,
    flags: ["name"],
  },
  {
    name: "TicketMark",
    draws: "Market basket",
    standsFor: "Saved",
    uses: 4,
    files: 4,
    flags: ["name"],
  },
  {
    name: "SignMark",
    draws: "Clipboard",
    standsFor: "Website links, field notes",
    uses: 3,
    files: 3,
    flags: ["name", "meanings"],
  },
  { name: "AsteriskMark", draws: "Six-point asterisk", standsFor: "Shopper notes", uses: 2, files: 2, flags: [] },
  { name: "MapleMark", draws: "Canadian flag, 2:1", standsFor: "Made by Canadians", uses: 2, files: 2, flags: ["grid", "colour"] },
  { name: "SearchMark", draws: "Magnifier", standsFor: "Search fields", uses: 3, files: 3, flags: [] },
  { name: "CaretLeftMark", draws: "Chevron", standsFor: "Back, previous", uses: 7, files: 5, flags: [] },
  { name: "CaretRightMark", draws: "Chevron", standsFor: "Next, open a row, see more", uses: 22, files: 12, flags: [] },
  { name: "CaretUpMark", draws: "Chevron", standsFor: "Collapse", uses: 3, files: 3, flags: [] },
  { name: "CaretDownMark", draws: "Chevron", standsFor: "Expand, menus", uses: 6, files: 5, flags: [] },
  { name: "CloseMark", draws: "Cross", standsFor: "Dismiss, clear search, error toast", uses: 7, files: 7, flags: ["meanings"] },
  { name: "CheckMark", draws: "Tick", standsFor: "Selected, success toast, finished step", uses: 6, files: 5, flags: [] },
  { name: "VerifiedMark", draws: "Seal with a tick", standsFor: "Claimed listing", uses: 1, files: 1, flags: ["colour"] },
  { name: "BangMark", draws: "Exclamation", standsFor: "Warning toast, alerts", uses: 2, files: 2, flags: [] },
  { name: "PlusMark", draws: "Plus", standsFor: "Nothing yet", uses: 0, files: 0, flags: ["unused"] },
  { name: "InstagramMark", draws: "Instagram logo", standsFor: "Outbound link", uses: 1, files: 1, flags: ["official"] },
  { name: "FacebookMark", draws: "Facebook logo", standsFor: "Outbound link", uses: 1, files: 1, flags: ["official"] },
  { name: "TikTokMark", draws: "TikTok logo", standsFor: "Outbound link", uses: 1, files: 1, flags: ["official"] },
];

export const COVERAGE: { group: GroupId; needed: number; today: number; note: string }[] = [
  { group: "nav", needed: 10, today: 6, note: "Header links are text only. Saved is the one icon, and it draws a basket." },
  { group: "food", needed: 19, today: 0, note: "Every category chip shows the same price tag." },
  { group: "goods", needed: 15, today: 0, note: "Same price tag. Other has nothing to tell it apart." },
  { group: "market", needed: 10, today: 0, note: "Indoor, transit, parking and card are words only." },
  { group: "vendor", needed: 9, today: 0, note: "Every logo-less vendor gets the same crate." },
  { group: "buying", needed: 5, today: 0, note: "Pay the vendor, pickup and the receipt have no icons." },
  { group: "controls", needed: 27, today: 15, note: "Covered, but four marks carry two meanings each." },
];

export const FINDINGS: { title: string; body: string }[] = [
  {
    title: "One picture, many jobs",
    body: "PlateMark stands for markets, a market filter, the Products and markets bar, a product spotlight and the info toast. WeekMark is the calendar, later today, selling today and the loading spinner. CloseMark is both dismiss and error.",
  },
  {
    title: "Names do not match pictures",
    body: "TicketMark draws a basket, TallyMark a rosette, RulesMark a market hall, SlatsMark an awning over a magnifier, and SignMark a clipboard that stands for websites. Whoever picks an icon by name gets the wrong picture.",
  },
  {
    title: "Two drawing styles",
    body: "Woodcut stamps sit beside plain geometric carets and crosses. CrateMark alone is twelve shapes: an apple, a carrot, five berries and the crate. At 14–16px in a chip, that detail turns to texture.",
  },
  {
    title: "Categories have no pictures",
    body: "34 product categories, 23 vendor tags and 10 market amenities share two icons: a price tag for every category and a crate for every vendor. Shoppers have to read every chip to find eggs or bread.",
  },
  {
    title: "The questions before buying are text only",
    body: "Hours, location, card or cash, transit, parking, access, pickup and preorder decide whether someone goes and buys. None of them has an icon.",
  },
  {
    title: "Saved is a basket",
    body: "A basket means a cart almost everywhere. Now that vendors take payment, Saved and Buy would compete for the same picture. Saved should be a bookmark and the basket should mean Buy.",
  },
  {
    title: "Sizes do not match",
    body: "Platform logos fill the whole 24 grid, the stamps sit inside 1.5–22.5, MapleMark is a 2:1 flag, and the carets are drawn lighter. At the same size-4, they look like different sizes.",
  },
  {
    title: "One drawing for every size",
    body: "The same paths render in 14px chips and 56px emblems. Cuts that read at 48px (0.7 units in CrateMark) fill in at 14px.",
  },
  {
    title: "Status uses three systems",
    body: "Open now is an animated sprout in its own component, selling today is a calendar, and later today is the same calendar in red. Status needs one family of icons.",
  },
];

/** Where each current icon goes. The first six are the vendor-page icons that started this audit. */
export const REMAP: { where: string; today: string; next: string; key: string }[] = [
  { where: "Category guide chips", today: "Price tag on every chip", next: "That category's icon", key: "bread-and-bakery" },
  { where: "Market link pills", today: "Map (BlocksMark)", next: "Markets", key: "markets" },
  { where: "Selling today chip", today: "Calendar (WeekMark)", next: "Open now", key: "open" },
  { where: "Products and markets bar", today: "Stall plate (PlateMark)", next: "Products", key: "products" },
  { where: "Each menu section", today: "Crate on every section", next: "That section's category", key: "pies-and-sweets" },
  { where: "Where rail", today: "Awning over a magnifier (SlatsMark)", next: "Location", key: "pin" },
  { where: "Saved link", today: "Basket (TicketMark)", next: "Bookmark", key: "save" },
  { where: "Pay the vendor", today: "Nothing", next: "Basket", key: "buy" },
  { where: "Vendor logo fallback", today: "Crate (CrateMark)", next: "Vendor type or main category", key: "farm" },
  { where: "Market logo fallback", today: "Market hall (RulesMark)", next: "Indoor or outdoor", key: "indoor" },
  { where: "Website link", today: "Clipboard (SignMark)", next: "Website", key: "website" },
  { where: "Info toast", today: "Stall plate (PlateMark)", next: "Info", key: "info" },
  { where: "Error toast", today: "Cross (CloseMark)", next: "Error", key: "error" },
  { where: "Loading toast", today: "Spinning calendar", next: "Loading", key: "loading" },
];
