import Link from "next/link";
import { loadMarketPortal } from "@/app/actions/market-portal";
import { readPortalOrgDefault } from "@/app/actions/portal-application";
import { loadVendorPortal } from "@/app/actions/vendor-portal";
import { LoginForm } from "@/components/login-form";
import { PortalRequestForm } from "@/components/portal-request-form";
import { PortalSignupForm } from "@/components/portal-signup-form";
import { copyText, siteCopy } from "@/content/site-copy";
import { loginQueryError } from "@/lib/public-error";
import { portalHomePath, portalRequestAwaitingAssignment, portalRequestId, readPortalSignupIntent } from "@/lib/portal-application";
import { createServiceClient } from "@/lib/supabase/admin";
import { createAuthedServerClient } from "@/lib/supabase/server";
import type { ClaimTarget, PortalApplication } from "@/types/database";

type NamedListing = { id: string; name: string; slug: string; status: string };

async function namedListings(kind: ClaimTarget, ids: string[]) {
  const unique = [...new Set(ids.filter(Boolean))];
  const service = createServiceClient();
  const names = new Map<string, NamedListing>();
  if (!unique.length) return { names, failed: false };
  if (!service) return { names, failed: true };
  const table = kind === "vendor" ? "vendors" : "markets";
  const { data, error } = await service.from(table).select("id, name, slug, status").in("id", unique);
  if (error) return { names, failed: true };
  for (const row of data ?? []) {
    if (row.id && row.name && row.slug) {
      names.set(row.id, { id: row.id, name: row.name, slug: row.slug, status: row.status ?? "draft" });
    }
  }
  return { names, failed: false };
}

function published(listing: NamedListing | undefined) {
  return listing?.status === "published" ? listing : null;
}

function PortalHowItWorks({ kind, signedIn }: { kind: ClaimTarget; signedIn: boolean }) {
  const stall = kind === "vendor";
  const portalCopy = stall ? siteCopy["/vendor"] : siteCopy["/market"];
  const steps = [
    signedIn ? portalCopy.stepAccountIn : portalCopy.stepAccount,
    copyText(portalCopy.stepWait),
    portalCopy.stepEdit,
  ];

  return (
    <section className="mt-10 border-t border-border pt-8">
      <h2>{stall ? siteCopy["/vendor"].how : siteCopy["/market"].how}</h2>
      <ol className="mt-4 grid gap-3">
        {steps.map((step, index) => (
          <li key={step} className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 text-base">
            <span className="type-nums text-muted-foreground">{index + 1}</span>
            <span>{step}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

export async function PortalHome({
  kind,
  searchParams,
}: {
  kind: ClaimTarget;
  searchParams: Promise<{ error?: string; request?: string }>;
}) {
  const params = await searchParams;
  const requestId = portalRequestId(params.request);
  const stall = kind === "vendor";
  const portalCopy = stall ? siteCopy["/vendor"] : siteCopy["/market"];
  const title = portalCopy.h1;
  const [portal, namesForRequest] = await Promise.all([
    stall ? loadVendorPortal() : loadMarketPortal(),
    namedListings(kind, requestId ? [requestId] : []),
  ]);
  const asked = published(namesForRequest.names.get(requestId ?? ""));
  const missingRequest = params.request !== undefined && !namesForRequest.failed && !asked;
  const requestedId = asked?.id ?? (namesForRequest.failed ? requestId : null);

  if (!portal.signedIn) {
    return (
      <div className="mx-auto w-full max-w-5xl px-4 py-10">
        <h1>{title}</h1>
        <p className="type-lede mt-2 text-muted-foreground">
          {stall ? "Already have an account? Sign in to open your page." : (
            <>
              <Link href="#sign-in" className="font-medium underline underline-offset-4">Already have an account?</Link>{" "}
              Sign in with it to request access or manage a listing.
            </>
          )}
        </p>
        {missingRequest ? (
          <p role="status" className="mt-4 text-base">
            That listing is no longer available for requests. You can still request access by organization name.
          </p>
        ) : null}
        <div className="mt-8 grid items-start gap-10 md:grid-cols-2">
          <section>
            <h2>{portalCopy.createAccount}</h2>
            <div className="mt-4">
              <PortalSignupForm kind={kind} requestId={requestedId} listingName={asked?.name ?? null} />
            </div>
          </section>
          <section>
            <h2 id="sign-in">{portalCopy.signIn}</h2>
            <div className="mt-4">
              <LoginForm
                next={portalHomePath(kind, requestedId)}
                oauthError={loginQueryError(params.error)}
                showCreate={false}
              />
            </div>
          </section>
        </div>
        <PortalHowItWorks kind={kind} signedIn={false} />
      </div>
    );
  }

  if (portal.error) {
    return (
      <div className="mx-auto w-full max-w-3xl px-4 py-10">
        <h1>{title}</h1>
        <p className="type-lede mt-2 text-muted-foreground">
          {portalCopy.unavailable}
        </p>
      </div>
    );
  }

  const { supabase, user } = await createAuthedServerClient();
  const signupIntent = readPortalSignupIntent(user?.app_metadata);
  const [applicationRows, legacyRows, organizationDefault] = supabase && user
    ? await Promise.all([
        supabase
          .from("portal_applications")
          .select("id, user_id, kind, organization_name, requested_target_id, assigned_target_id, status, created_at")
          .eq("user_id", user.id)
          .eq("kind", kind)
          .order("created_at", { ascending: false })
          .limit(5),
        supabase
          .from("claim_requests")
          .select("id, target_id, status")
          .eq("user_id", user.id)
          .eq("target_type", kind)
          .eq("status", "pending")
          .order("created_at", { ascending: false })
          .limit(1),
        readPortalOrgDefault(),
      ])
    : [null, null, null];

  const applicationsFailed = !applicationRows || !!applicationRows.error || !!legacyRows?.error;
  const applications = applicationsFailed ? [] : ((applicationRows?.data ?? []) as PortalApplication[]);
  const owned = new Set(portal.listings.map((listing) => listing.id));
  const pendingCandidate = applications.find((row) => row.status === "pending") ?? null;
  const pending =
    pendingCandidate &&
    portalRequestAwaitingAssignment(pendingCandidate.requested_target_id, [...owned])
      ? pendingCandidate
      : null;
  const rejected = !pending && applications[0]?.status === "rejected";
  const legacy = legacyRows?.data?.[0] ?? null;
  const { names } = await namedListings(kind, [
    pending?.requested_target_id ?? "",
    legacy?.target_id ?? "",
    asked?.id ?? "",
  ]);
  const pendingListing = published(names.get(pending?.requested_target_id ?? ""));
  const legacyListing = published(names.get(legacy?.target_id ?? ""));
  const waitingLabel = pending
    ? pendingListing?.name || pending.organization_name || (stall ? "your vendor" : "your market")
    : legacy
      ? legacyListing?.name || (stall ? "your vendor" : "your market")
      : null;
  const waiting = Boolean(waitingLabel);
  const afterAssign = stall
    ? "Then you can add items, add markets, and set up payments."
    : "Then you can edit the hours and the vendor list.";
  const askedOpen = asked && !owned.has(asked.id) ? asked : null;
  const replace =
    askedOpen && waiting && askedOpen.id !== pendingListing?.id && askedOpen.id !== legacyListing?.id
      ? askedOpen
      : null;
  const fresh = askedOpen && !waiting ? askedOpen : null;
  const showRequest =
    !applicationsFailed && !namesForRequest.failed && Boolean(
      fresh || replace || (!waiting && (!portal.listings.length || rejected || missingRequest || params.error === "request")),
    );

  return (
    <div className={stall ? "mx-auto w-full max-w-3xl px-4 py-10" : "mx-auto w-full max-w-3xl px-4 py-10"}>
      <h1>{title}</h1>
      <nav aria-label="Account and portals" className="mt-3 flex flex-wrap gap-x-4 gap-y-2 text-sm font-medium">
        <Link href="/account#portals" className="underline underline-offset-4">Account</Link>
        <Link href={stall ? "/market" : "/vendor"} className="underline underline-offset-4">
          {stall ? "Market portal" : "Vendor portal"}
        </Link>
      </nav>
      {params.error === "access" ? (
        <p role="status" className="mt-4 text-base">{stall ? "You can’t edit that page. See your pages below." : "This account can’t edit that listing. Check your listings and requests below."}</p>
      ) : null}
      {portal.listings.length ? (
        <>
          <p className="type-lede mt-2 mb-8 text-muted-foreground">
            {stall ? "Update your name, menu, and the markets you sell at. Changes show on your page." : portalCopy.ledeHasListings}
          </p>
          <ul className={stall ? "divide-y divide-border border border-border bg-card" : "divide-y divide-border ring-1 ring-border"}>
            {portal.listings.map((listing) => (
              <li key={listing.id}>
                <Link
                  href={stall ? `/vendor/${listing.id}` : `/market/${listing.id}`}
                  prefetch={stall ? false : undefined}
                  className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-3 px-3 py-3 hover:bg-secondary"
                >
                  <span className="min-w-0 text-base font-medium">{listing.name}</span>
                  <span className="shrink-0 text-sm text-muted-foreground">
                    {listing.status === "published" ? portalCopy.published : portalCopy.draft}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </>
      ) : null}

      <section id="request" className="mt-8 grid gap-3">
        {params.error === "request" && !waiting && (!asked || !owned.has(asked.id)) ? (
          <p role="alert" className="text-sm text-destructive">
            You’re signed in, but we couldn’t submit the request. You can try again below without creating another account.
          </p>
        ) : null}
        {applicationsFailed || namesForRequest.failed ? (
          <>
            <h2>Requests unavailable</h2>
            <p className="text-muted-foreground">We couldn’t check your requests. <Link href={portalHomePath(kind, requestId)} className="underline">Reload the portal</Link> to try again.</p>
          </>
        ) : (
          <>
            {waiting ? (
              <>
                <h2>Awaiting review</h2>
                <p className="text-muted-foreground">
                  We received the {stall ? "vendor" : "market"} request for {waitingLabel}. When it’s approved, {stall ? "the page" : "the listing"} will appear here. {afterAssign}
                </p>
              </>
            ) : showRequest ? (
              <>
                <h2>{rejected ? (stall ? "We couldn’t approve that request" : "Request turned down") : "Request access"}</h2>
                <p className="text-muted-foreground">
                  {rejected ? "You can send another request below." : stall ? "Send a request for the page you run. You’ll be able to edit it here after we approve it." : "Send a request for the listing you run. You’ll be able to edit it here after we approve it."}
                </p>
              </>
            ) : null}
            {missingRequest ? <p role="status">That listing is no longer available for requests.</p> : null}
            {showRequest ? (
              <PortalRequestForm
                key={fresh?.id ?? replace?.id ?? kind}
                kind={kind}
                request={fresh ?? replace}
                organizationDefault={signupIntent?.kind === kind ? signupIntent.organizationName : params.error === "request" ? organizationDefault : null}
                instead={Boolean(replace)}
              />
            ) : !waiting ? (
              <p className="text-muted-foreground">To request another existing listing, open its public page and use the access link.</p>
            ) : null}
          </>
        )}
      </section>

      {portal.listings.length || applicationsFailed || waiting ? null : <PortalHowItWorks kind={kind} signedIn />}
    </div>
  );
}
