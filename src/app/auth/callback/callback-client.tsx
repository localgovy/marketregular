"use client";

import { useEffect } from "react";
import { siteCopy } from "@/content/site-copy";
import { useRouter } from "next/navigation";
import { OAUTH_HASH_STORAGE_KEY } from "@/lib/analytics";
import { clearAuthNextCookie, passwordResetHref, readAuthNextCookie, safePath } from "@/lib/auth-redirect";

export function AuthCallbackClient() {
  const router = useRouter();

  useEffect(() => {
    try {
      sessionStorage.removeItem(OAUTH_HASH_STORAGE_KEY);
    } catch {
      /* private mode */
    }
    const arriving = new URLSearchParams(window.location.search);
    if (arriving.has("token_hash")) {
      window.location.replace(`/auth/confirm${window.location.search}`);
      return;
    }
    if (
      arriving.has("code") ||
      arriving.has("error") ||
      arriving.has("error_description")
    ) {
      window.location.replace(`/auth/pkce${window.location.search}`);
      return;
    }
    const next = safePath(arriving.get("next") ?? readAuthNextCookie());
    clearAuthNextCookie();
    router.replace(arriving.get("flow") === "recovery" ? `${passwordResetHref(next)}&error=recovery` : next);
    router.refresh();
  }, [router]);

  return (
    <div className="mx-auto w-full max-w-md px-4 py-10">
      <h1>{siteCopy["/auth/callback"].h1}</h1>
      <p className="type-lede mt-2 text-muted-foreground">{siteCopy["/auth/callback"].lede}</p>
    </div>
  );
}
