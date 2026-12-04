"use client";

import { useActionState, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { completeOnboarding, usernameAvailable } from "@/app/actions/onboarding";
import { EmailVisitButton } from "@/components/email-visit-button";
import { HomePanel } from "@/components/home-panel";
import { Hours } from "@/components/hours";
import { AccountMark, BookmarkMark, CheckMark, CrateMark } from "@/components/marks";
import { SearchField } from "@/components/search-field";
import { SignOutForm } from "@/components/sign-out-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { copyText, siteCopy } from "@/content/site-copy";
import { normalizeUsername, usernameError } from "@/lib/username";
import { cn } from "@/lib/utils";

export type OnboardingMarket = {
  slug: string;
  name: string;
  city: string;
  address: string;
  hours: string;
};

const MARKET_PAGE = 7;

function fold(value: string) {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function OnboardingSteps({
  displayName,
  email,
  next,
  markets,
  visitPlanEmailedAt = null,
}: {
  displayName: string;
  email: string | null;
  next: string;
  markets: OnboardingMarket[];
  visitPlanEmailedAt?: string | null;
}) {
  const [step, setStep] = useState(1);
  const heading = useRef<HTMLHeadingElement>(null);
  const previousStep = useRef(step);
  const [username, setUsername] = useState("");
  const [checked, setChecked] = useState<{
    handle: string;
    available: boolean;
    error: string;
  } | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const [pages, setPages] = useState(1);
  const [checkAttempt, setCheckAttempt] = useState(0);
  const [state, finish, finishing] = useActionState(
    async (_prev: { error: string; field?: "handle" | "markets" } | null, formData: FormData) => {
      const result = await completeOnboarding(formData);
      if (result?.error) {
        if (result.field === "handle") {
          setChecked({ handle: normalizeUsername(String(formData.get("username"))), available: false, error: result.error });
          setStep(1);
        }
        if (result.field === "markets") {
          if (result.unavailable?.length) {
            setPicked((current) => current.filter((slug) => !result.unavailable?.includes(slug)));
          }
          setStep(2);
          setQuery("");
        }
        return { error: result.error, field: result.field };
      }
      return null;
    },
    null,
  );

  const normalized = normalizeUsername(username);
  const localError = username ? usernameError(username) : "Pick a handle.";

  useEffect(() => {
    if (previousStep.current !== step) {
      previousStep.current = step;
      heading.current?.focus();
    }
  }, [step]);

  useEffect(() => {
    if (localError) return;
    let active = true;
    const timer = window.setTimeout(() => {
      void usernameAvailable(normalized).then((result) => {
        if (!active) return;
        setChecked({
          handle: normalized,
          available: result.available,
          error: result.available ? "" : (result.error ?? "That handle is taken."),
        });
      }).catch(() => {
        if (active) setChecked({ handle: normalized, available: false, error: "Could not check that handle. Try again." });
      });
    }, 300);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [checkAttempt, localError, normalized]);

  const handleOk = !localError && checked?.handle === normalized && checked.available;
  const availability = localError
    ? localError === "Pick a handle."
      ? null
      : localError
    : checked?.handle === normalized
      ? checked.available
        ? `Continue with @${normalized}`
        : checked.error
      : "Checking…";

  const visible = useMemo(() => {
    const q = fold(query);
    const tokens = q.split(" ").filter(Boolean);
    const chosen = new Set(picked);
    const matches = !tokens.length
      ? markets
      : markets.filter((market) => {
          const hay = fold(`${market.name} ${market.city} ${market.address}`);
          return chosen.has(market.slug) || tokens.every((token) => hay.includes(token));
        });
    return [...matches].sort((a, b) => {
      const aPicked = chosen.has(a.slug) ? 0 : 1;
      const bPicked = chosen.has(b.slug) ? 0 : 1;
      return aPicked - bPicked;
    });
  }, [markets, picked, query]);
  const listed = visible.slice(0, pages * MARKET_PAGE);

  function toggleMarket(slug: string) {
    setPicked((current) => {
      if (current.includes(slug)) return current.filter((item) => item !== slug);
      if (current.length >= 3) return current;
      return [...current, slug];
    });
  }

  const title =
    step === 1
      ? siteCopy["/onboarding"].handle
      : step === 2
        ? siteCopy["/onboarding"].threeMarkets
        : siteCopy["/onboarding"].how;

  return (
    <div className="mx-auto w-full max-w-lg px-4 py-10">
      <p className="type-kicker text-muted-foreground">
        {copyText(siteCopy["/onboarding"].step, { step })}
      </p>
      <h1 ref={heading} tabIndex={-1}>{title}</h1>
      {displayName ? (
        <p className="type-lede mt-2 text-muted-foreground">
          Posts still use {displayName}. The handle is unique.
        </p>
      ) : (
        <p className="type-lede mt-2 text-muted-foreground">
          Pick a handle nobody else has on {email ?? "this account"}.
        </p>
      )}
      <p className="mt-4 flex flex-wrap gap-x-3 gap-y-2 text-sm text-muted-foreground">
        <span>Here to manage a listing?</span>
        <Link href="/vendor" className="font-medium text-foreground underline underline-offset-4">Vendor portal</Link>
        <Link href="/market" className="font-medium text-foreground underline underline-offset-4">Market portal</Link>
      </p>

      {step === 1 ? (
        <HomePanel
          className="mt-8"
          tone="find"
          icon={AccountMark}
          kicker="On this account"
          title="Unique handle"
          how="Use 3–20 characters: letters a–z, numbers, or underscores."
        >
          <div className="grid gap-1.5">
            <Label htmlFor="username" className="text-chalk">
              Handle
            </Label>
            <Input
              id="username"
              name="username"
              autoComplete="username"
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
              value={username}
              onChange={(event) => {
                if (normalizeUsername(event.target.value) !== normalized) setChecked(null);
                setUsername(event.target.value);
              }}
              className="border-primary-foreground/35 bg-primary-foreground text-foreground"
            />
          </div>
          <p className="mt-2 text-sm text-chalk">
            Preview{" "}
            <span className="font-medium text-primary-foreground">
              @{normalized || "handle"}
            </span>
          </p>
          {availability ? <p role="status" className="mt-1 text-sm text-chalk">{availability}</p> : null}
          {checked?.handle === normalized && !checked.available && checked.error.startsWith("Could not check") ? (
            <Button type="button" variant="outline" className="mt-3" onClick={() => {
              setChecked(null);
              setCheckAttempt((attempt) => attempt + 1);
            }}>
              Check again
            </Button>
          ) : null}
          <Button
            type="button"
            className="mt-4 bg-primary-foreground text-primary hover:bg-chalk"
            disabled={!handleOk}
            onClick={() => setStep(2)}
          >
            Continue
          </Button>
        </HomePanel>
      ) : null}

      {step === 2 ? (
        <HomePanel
          className="mt-8"
          tone="open"
          icon={CrateMark}
          kicker="This week starts here"
          title="Favorite markets"
          how="Three markets you actually go to. They land on your saved list with hours."
        >
          <p className="text-sm text-muted-foreground">
            {picked.length === 3
              ? "Three markets on the list. Click one to swap it."
              : `Click a market to add it. ${3 - picked.length} left.`}
          </p>
          {state?.field === "markets" && picked.length !== 3 ? <p role="alert" className="mt-2 text-sm text-destructive">{state.error}</p> : null}
          <Label htmlFor="market-search" className="mt-3">
            Narrow the list
          </Label>
          <div className="mt-1.5">
            <SearchField
              id="market-search"
              value={query}
              onChange={(next) => {
                setQuery(next);
                setPages(1);
              }}
              placeholder="Name or neighbourhood"
            />
          </div>
          {visible.length ? (
            <ul className="mt-3 ring-1 ring-border">
              {listed.map((market) => {
                const on = picked.includes(market.slug);
                const full = picked.length >= 3 && !on;
                return (
                  <li key={market.slug} className="border-b border-border last:border-b-0">
                    <button
                      type="button"
                      aria-pressed={on}
                      disabled={full}
                      onClick={() => toggleMarket(market.slug)}
                      aria-label={
                        on
                          ? `Remove ${market.name}`
                          : full
                            ? `${market.name}. Three already picked.`
                            : `Add ${market.name}`
                      }
                      className={cn(
                        "grid w-full grid-cols-[auto_minmax(0,1fr)_auto] items-baseline gap-x-3 px-3 py-2.5 text-left",
                        on
                          ? "bg-foreground text-receipt"
                          : "hover:bg-secondary disabled:cursor-default disabled:opacity-50",
                      )}
                    >
                      <CheckMark
                        size="control"
                        className={cn("shrink-0 self-center", on ? "opacity-100" : "opacity-0")}
                      />
                      <span className="min-w-0 text-base font-medium">
                        {market.name}
                      </span>
                      <Hours
                        value={market.hours}
                        className={on ? "text-receipt" : "text-muted-foreground"}
                      />
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="mt-3 text-sm text-muted-foreground">No markets match that.</p>
          )}
          {listed.length < visible.length ? (
            <div className="mt-3 flex flex-col items-start gap-2">
              <button
                type="button"
                onClick={() => setPages((n) => n + 1)}
                className="stall-chip inline-flex h-11 min-w-[10rem] cursor-pointer items-center justify-center bg-primary px-5 text-sm font-medium text-primary-foreground outline-none hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-foreground"
              >
                Show more
              </button>
              <p className="text-sm text-muted-foreground">
                {listed.length} of {visible.length} markets
              </p>
            </div>
          ) : null}
          <div className="mt-4 flex flex-wrap gap-2">
            <Button type="button" variant="outline" onClick={() => setStep(1)}>
              Back
            </Button>
            <Button type="button" disabled={picked.length !== 3} onClick={() => setStep(3)}>
              Continue
            </Button>
          </div>
        </HomePanel>
      ) : null}

      {step === 3 ? (
        <HomePanel
          className="mt-8"
          tone="here"
          icon={BookmarkMark}
          kicker="Then you are in"
          title="Three things this site does"
          how="Read this once. Then finish."
        >
          <ol className="grid gap-3 text-base">
            <li>
              <span className="font-medium">Search.</span> Home and Markets search every market and
              vendor. Hours sit on the right of every row.
            </li>
            <li>
              <span className="font-medium">Save.</span> The chip on a market or vendor. Those three
              markets go on your saved list when you finish.
            </li>
            <li>
              <span className="font-medium">This week, in your inbox.</span> Hours and addresses for
              the markets you picked, sent to {email ?? "the email on this account"}.
            </li>
          </ol>
          <EmailVisitButton className="mt-4" slugs={picked} lastSentAt={visitPlanEmailedAt} />
          <form className="mt-4" action={finish}>
            <input type="hidden" name="username" value={normalized} />
            <input type="hidden" name="next" value={next} />
            {picked.map((slug, index) => (
              <input key={slug} type="hidden" name={`favorite_${index}`} value={slug} />
            ))}
            {state?.error ? <p role="alert" className="mb-2 text-sm text-destructive">{state.error}</p> : null}
            <p className="mb-3 text-sm text-muted-foreground">
              {next === "/account" ? "You’ll go to your account when you finish." : "You’ll return to what you were doing when you finish."}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" onClick={() => setStep(2)}>
                Back
              </Button>
              <Button type="submit" disabled={finishing}>
                {finishing ? "Saving…" : "Finish"}
              </Button>
            </div>
          </form>
        </HomePanel>
      ) : null}

      <SignOutForm className="mt-8">
        <button type="submit" className={cn("text-sm font-medium hover:underline")}>
          Sign out
        </button>
      </SignOutForm>
    </div>
  );
}
