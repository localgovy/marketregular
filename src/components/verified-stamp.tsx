"use client";

import { useContext } from "react";
import { ClaimedNamesContext } from "@/components/claimed-names";
import { VerifiedMark } from "@/components/marks";

const VERIFIED_SLUGS = new Set(["the-leslieville-farmers-market"]);

export function isVerifiedListing(slug: string) {
  return VERIFIED_SLUGS.has(slug);
}

export function VerifiedStamp() {
  return (
    <span className="ml-[0.22em] inline-block size-[0.82em] align-middle text-stamp">
      <VerifiedMark className="size-full" />
      <span className="sr-only"> Verified</span>
    </span>
  );
}

export function VerifiedName({ slug, name }: { slug: string; name: string }) {
  const claimed = useContext(ClaimedNamesContext);
  const show = claimed ? claimed.has(slug) : isVerifiedListing(slug);
  return (
    <>
      {name}
      {show ? <VerifiedStamp /> : null}
    </>
  );
}
