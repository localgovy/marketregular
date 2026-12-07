/**
 * 308 the public production alias to the same path on www.
 * Next matches `has.value` with `^value$` after lowercasing and stripping a
 * port, so the dots are escaped. Preview hosts, localhost, the apex, and www
 * do not match. The destination is absolute, so this rule cannot loop.
 */
export const PRODUCTION_ALIAS_HOST_PATTERN = "marketregular\\.vercel\\.app";

export const CANONICAL_ORIGIN = "https://www.marketregular.com";

export function productionAliasRedirect() {
  return {
    source: "/:path*",
    has: [{ type: "host" as const, value: PRODUCTION_ALIAS_HOST_PATTERN }],
    destination: `${CANONICAL_ORIGIN}/:path*`,
    permanent: true as const,
  };
}

/** Same host check Next uses for a `has: host` redirect. */
export function isProductionAliasHost(hostHeader: string | null | undefined) {
  if (!hostHeader) return false;
  const hostname = hostHeader.split(":", 1)[0]?.toLowerCase() ?? "";
  if (!hostname) return false;
  return new RegExp(`^${PRODUCTION_ALIAS_HOST_PATTERN}$`).test(hostname);
}
