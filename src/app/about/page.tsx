import type { Metadata } from "next";
import Link from "next/link";
import { CaretRightMark, CrateMark, MapleMark, StallMark } from "@/components/marks";
import { copyText, siteCopy } from "@/content/site-copy";
import { CONTACT_EMAIL, CONTACT_NAME } from "@/lib/constants";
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
          <h2 className="text-chalk">{copyText(siteCopy["/about"].claimTitle)}</h2>
          <p className="text-chalk/90">
            {copyText(siteCopy["/about"].claimBody, {
              vendors: formatCensus(census.vendors),
              markets: formatCensus(census.markets),
            })}
          </p>
          <div className="flex flex-wrap gap-2">
            <Link
              href="/vendor"
              prefetch={false}
              className="stall-chip inline-flex h-11 w-max items-center gap-1.5 bg-chalk px-3.5 text-sm font-medium text-board hover:bg-receipt lg:h-10"
            >
              <CrateMark size="chip" />
              {siteCopy["/about"].claimVendor}
              <CaretRightMark size="chip" />
            </Link>
            <Link
              href="/market"
              prefetch={false}
              className="stall-chip inline-flex h-11 w-max items-center gap-1.5 bg-stamp px-3.5 text-sm font-medium text-chalk hover:brightness-110 lg:h-10"
            >
              <StallMark size="chip" />
              {siteCopy["/about"].claimMarket}
              <CaretRightMark size="chip" />
            </Link>
          </div>
        </div>
        <div className="grid gap-6 sm:grid-cols-2">
          <div>
            <h3 className="text-chalk">{siteCopy["/about"].vendorsHeading}</h3>
            <ol className="mt-3 grid gap-3">
              {[
                [siteCopy["/about"].vendorStep1, siteCopy["/about"].vendorStep1Body],
                [siteCopy["/about"].vendorStep2, siteCopy["/about"].vendorStep2Body],
                [siteCopy["/about"].vendorStep3, siteCopy["/about"].vendorStep3Body],
              ].map(([title, line]) => (
                <li key={title} className="border-t-2 border-dashed border-[#8fb2a5] pt-2.5">
                  <p className="type-column text-chalk">{title}</p>
                  <p className="mt-1 text-sm text-chalk/85">{line}</p>
                </li>
              ))}
            </ol>
          </div>
          <div>
            <h3 className="text-chalk">{siteCopy["/about"].marketsHeading}</h3>
            <ol className="mt-3 grid gap-3">
              {[
                [siteCopy["/about"].marketStep1, siteCopy["/about"].marketStep1Body],
                [siteCopy["/about"].marketStep2, siteCopy["/about"].marketStep2Body],
                [siteCopy["/about"].marketStep3, siteCopy["/about"].marketStep3Body],
              ].map(([title, line]) => (
                <li key={title} className="border-t-2 border-dashed border-[#8fb2a5] pt-2.5">
                  <p className="type-column text-chalk">{title}</p>
                  <p className="mt-1 text-sm text-chalk/85">{line}</p>
                </li>
              ))}
            </ol>
          </div>
        </div>
      </section>
    </div>
  );
}
