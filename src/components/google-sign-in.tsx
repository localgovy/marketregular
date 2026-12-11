"use client";

import { useState } from "react";
import { stageGoogleSignIn } from "@/app/actions/auth";
import { guardGoogleAuthorize } from "@/app/actions/google-oauth";
import { supabaseApiKeyHeaders } from "@/lib/supabase/api-key-headers";
import { createBrowserSupabaseClient } from "@/lib/supabase/client";
import { supabaseAnonKey, supabaseUrl } from "@/lib/supabase/env";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export function GoogleSignIn({
  next = "/account",
  error: initialError,
  label = "Continue with Google",
  buttonClassName,
  portal = null,
  organizationFieldId,
}: {
  next?: string;
  error?: string;
  label?: string;
  buttonClassName?: string;
  portal?: "signup" | "signin" | null;
  organizationFieldId?: string;
}) {
  const [error, setError] = useState(initialError ?? null);
  const [pending, setPending] = useState(false);

  async function onClick() {
    setError(null);
    setPending(true);
    const supabase = createBrowserSupabaseClient();
    const url = supabaseUrl();
    const key = supabaseAnonKey();
    if (!supabase || !url || !key) {
      setPending(false);
      setError("Supabase is not configured yet.");
      return;
    }

    try {
      const settingsRes = await fetch(`${url}/auth/v1/settings`, {
        headers: supabaseApiKeyHeaders(key),
      });
      const settings = (await settingsRes.json()) as {
        external?: { google?: boolean };
      };
      if (!settings.external?.google) {
        setPending(false);
        setError("Google sign-in is not enabled yet. Use email and password.");
        return;
      }

      const origin = window.location.origin;
      const organization =
        portal === "signup" && organizationFieldId
          ? (document.getElementById(organizationFieldId) as HTMLInputElement | null)?.value ?? ""
          : "";
      await stageGoogleSignIn({ next, portal, organization });
      const { data, error: oauthError } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
          // No query string — exact allow-list entries fail when `?next=` is appended,
          // and GoTrue then falls back to Site URL (often localhost).
          redirectTo: `${origin}/auth/callback`,
          skipBrowserRedirect: true,
          queryParams: { access_type: "offline", prompt: "select_account" },
        },
      });
      if (oauthError || !data.url) {
        setPending(false);
        setError("Google sign-in failed.");
        return;
      }
      const guarded = await guardGoogleAuthorize(data.url);
      if ("error" in guarded) {
        setPending(false);
        setError(guarded.error ?? "Google sign-in failed.");
        return;
      }
      window.location.assign(guarded.url);
    } catch {
      setPending(false);
      setError("Google sign-in failed.");
    }
  }

  return (
    <div>
      <Button
        type="button"
        variant="outline"
        className={cn("w-full", buttonClassName)}
        disabled={pending}
        onClick={onClick}
      >
        {pending ? "Opening Google…" : label}
      </Button>
      {error ? <p className="mt-2 text-sm text-destructive">{error}</p> : null}
    </div>
  );
}
