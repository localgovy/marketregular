import type { Metadata } from "next";
import Link from "next/link";
import { CaretRightMark, MapleMark } from "@/components/marks";
import { copyText, siteCopy } from "@/content/site-copy";
import { CONTACT_EMAIL, CONTACT_NAME, SITE_NAME } from "@/lib/constants";
import { getDirectoryCensus } from "@/lib/data/catalog";
import { ABOUT_CRUMB, breadcrumbJsonLd, HOME_CRUMB, pageMeta } from "@/lib/seo";
import { JsonLd } from "@/components/json-ld";
import { formatCensus } from "@/lib/stall-plate";

export const metadata: Metadata = {
  ...pageMeta({
    title: copyText(siteCopy["/about"].title),
    path: "/about",
    description: copyText(siteCopy["/about"].description),
  }),
  // The layout template would otherwise render "About MarketRegular · MarketRegular".
  title: { absolute: copyText(siteCopy["/about"].title) },
};

export default async function AboutPage() {
  const census = await getDirectoryCensus();
  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-10">
      <JsonLd data={breadcrumbJsonLd([HOME_CRUMB, ABOUT_CRUMB])} />
      <h1>{copyText(siteCopy["/about"].h1)}</h1>
      <p className="type-lede mt-2 mb-8">
        {copyText(siteCopy["/about"].lede)}
      </p>

      <section>
        <h2 className="flex items-center gap-2.5">
          <MapleMark className="h-7 w-14 shrink-0 text-stamp shadow-[0_0_0_1px_rgba(0,0,0,0.2)]" />
          {siteCopy["/about"].buyCanadian}
        </h2>
        <p className="mt-2 text-base leading-relaxed">
          {siteCopy["/about"].buyCanadianBody}
        </p>
      </section>

      <section className="mt-10">
        <h2>{siteCopy["/about"].goal}</h2>
        <p className="mt-2 text-base leading-relaxed">
          {siteCopy["/about"].goalBody}
        </p>
        <p className="mt-4 text-base leading-relaxed">
          {siteCopy["/about"].goalClose}
        </p>
      </section>

      <section className="mt-10">
        <h2>{CONTACT_NAME}</h2>
        <p className="mt-2 text-base">{copyText(siteCopy["/about"].founder)}</p>
        <p className="mt-3 text-base">
          <a href={`mailto:${CONTACT_EMAIL}`} className="font-medium hover:underline">
            {CONTACT_EMAIL}
          </a>
        </p>
      </section>

      <section className="mt-10 grid gap-6 bg-board p-5 text-chalk sm:p-7">
        <div className="grid gap-3">
          <h2 className="text-chalk">Sell on {SITE_NAME}. Free for vendors.</h2>
          <p className="text-chalk/90">
            Join the {formatCensus(census.vendors)} vendors already listed. Set up your page at no cost, then add
            product photos and stall details.
          </p>
          <Link href="/vendor" prefetch={false} className="stall-chip inline-flex h-11 w-max items-center gap-1.5 bg-chalk px-3.5 text-sm font-medium text-board lg:h-10">
            Claim your stall
            <CaretRightMark size="chip" />
          </Link>
        </div>
        <ol className="grid gap-3 sm:grid-cols-3">
          {[
            ["1. Customize your profile", "Logo, market days, stall numbers and product photos."],
            ["2. Keep the menu current", "Shoppers see what you sell and where to find the stall."],
            ["3. See market opportunities", "Spot open vendor calls at markets near you."],
          ].map(([title, line]) => (
            <li key={title} className="border-t-2 border-dashed border-[#8fb2a5] pt-2.5">
              <p className="type-column text-chalk">{title}</p>
              <p className="mt-1 text-sm text-chalk/85">{line}</p>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
