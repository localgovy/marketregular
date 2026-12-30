"use client";

import "@/lib/native-history";

import { Suspense, useLayoutEffect, useRef } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { CartButton } from "@/components/cart/cart-button";
import { HeaderAccount } from "@/components/header-account";
import { HeaderSearch } from "@/components/header-search";
import { BookmarkMark, CaretDownMark } from "@/components/marks";
import { NavLink } from "@/components/nav-link";
import { SavesHydrator } from "@/components/saves-hydrator";
import { SiteWordmark } from "@/components/site-mark";
import { Menu } from "@base-ui/react/menu";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { copyText, siteCopy } from "@/content/site-copy";
import { isImportDeskPath } from "@/lib/imports/paths";
import { PORTAL_NAV_LABEL, SITE_NAV, SITE_PORTAL_NAV } from "@/lib/nav";
import { cn } from "@/lib/utils";

function onPortalPath(path: string) {
  return (
    path === "/market" ||
    path.startsWith("/market/") ||
    path === "/vendor" ||
    path.startsWith("/vendor/")
  );
}

function useHeaderOffset(ref: { current: HTMLElement | null }) {
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    let last = "";
    const alignHash = (headerHeight: number) => {
      const raw = window.location.hash.slice(1);
      if (!raw) return;
      let id = raw;
      try {
        id = decodeURIComponent(raw);
      } catch {
        return;
      }
      const target = document.getElementById(id);
      if (!target) return;
      const top = target.getBoundingClientRect().top;
      if (top > headerHeight + 120 || top < -headerHeight) return;
      if (Math.abs(top - headerHeight) < 2) return;
      window.scrollTo(0, window.scrollY + top - headerHeight);
    };
    const apply = () => {
      const height = el.offsetHeight;
      const next = `${height}px`;
      if (next === last) return;
      last = next;
      document.documentElement.style.setProperty("--header-offset", next);
      document.documentElement.style.setProperty("--header-lg", next);
      alignHash(height);
    };
    apply();
    const observer = new ResizeObserver(apply);
    observer.observe(el);
    return () => {
      observer.disconnect();
      document.documentElement.style.removeProperty("--header-offset");
      document.documentElement.style.removeProperty("--header-lg");
    };
  }, [ref]);
}

function Wordmark({ className }: { className?: string }) {
  return (
    <Link
      href="/"
      prefetch={true}
      aria-label={copyText(siteCopy["every page"].wordmark)}
      className={cn(
        "inline-flex max-w-full shrink-0 items-center self-start text-chalk outline-none hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-chalk",
        className,
      )}
    >
      <SiteWordmark className="h-9 w-[243px] max-w-full lg:h-11 lg:w-[297px]" />
    </Link>
  );
}

function Sections() {
  return (
    <>
      {SITE_NAV.filter((item) => item.href !== "/saved").map((item) => (
        <NavLink
          key={item.href}
          href={item.href}
          variant="slab"
          prefetch={item.href === "/markets" || item.href === "/products" || item.href === "/blog"}
          className="max-sm:flex-1 max-sm:justify-center max-sm:px-0.5 max-sm:min-[360px]:px-1.5"
        >
          {item.label}
        </NavLink>
      ))}
    </>
  );
}

function SavedLink() {
  return (
    <Link
      href="/saved"
      className="inline-flex h-10 shrink-0 items-center gap-1.5 px-2.5 text-sm font-medium whitespace-nowrap text-chalk transition-colors hover:bg-chalk/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-chalk"
    >
      <BookmarkMark size="chip" className="shrink-0" />
      {siteCopy["every page"].nav.saved}
    </Link>
  );
}

function PortalNav() {
  const path = usePathname() || "/";
  const on = onPortalPath(path);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={PORTAL_NAV_LABEL}
        className={cn(
          "inline-flex h-10 shrink-0 cursor-pointer items-center gap-1 px-1 font-inherit text-sm font-medium whitespace-nowrap text-chalk outline-none transition-colors hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-chalk",
          on && "underline decoration-chalk underline-offset-4",
        )}
      >
        {siteCopy["every page"].portalButton}
        <CaretDownMark size="control" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-44 rounded-sm bg-card p-0 ring-border">
        {SITE_PORTAL_NAV.map((item) => {
          const current = path === item.href || path.startsWith(`${item.href}/`);
          return (
            <Menu.LinkItem
              key={item.href}
              href={item.href}
              closeOnClick
              className={cn(
                "flex cursor-pointer items-center px-3 py-2 text-sm font-medium text-foreground outline-none hover:bg-secondary focus:bg-secondary data-highlighted:bg-secondary",
                current && "shadow-[inset_3px_0_0_0_var(--primary)]",
              )}
              aria-current={current ? "page" : undefined}
            >
              {item.label}
            </Menu.LinkItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function HeaderBody({ q }: { q: string }) {
  return (
    <div className="grid items-start gap-y-3 px-4 pt-4 pb-3 lg:grid-cols-[minmax(0,1fr)_minmax(18rem,22rem)] lg:gap-x-8 lg:gap-y-3 lg:px-5 lg:py-4">
      <Wordmark className="order-1 min-w-0 lg:order-none lg:col-start-1 lg:row-start-1" />
      <div className="order-3 min-w-0 lg:order-none lg:col-start-2 lg:row-start-1">
        <HeaderSearch key={q} initialQuery={q} />
      </div>
      <nav
        aria-label={siteCopy["every page"].navLabel}
        className="order-4 flex min-w-0 flex-wrap items-center justify-between sm:justify-start sm:gap-1 lg:order-none lg:col-start-1 lg:row-start-2"
      >
        <Sections />
      </nav>
      <div className="order-2 flex min-w-0 items-center justify-between lg:order-none lg:col-start-2 lg:row-start-2 lg:justify-end">
        <SavedLink />
        <CartButton />
        <span className="flex min-w-0 flex-wrap items-center justify-end">
          <PortalNav />
          <HeaderAccount tone="chalk" />
        </span>
      </div>
    </div>
  );
}

function HeaderQuery({ pathname }: { pathname: string }) {
  const params = useSearchParams();
  const q = pathname === "/markets" ? (params.get("q") ?? "") : "";
  return <HeaderBody q={q} />;
}

export function SiteHeaderFrame() {
  const pathname = usePathname() || "/";
  if (pathname === "/preview/homepage" || isImportDeskPath(pathname)) return null;
  return <SiteHeaderBar pathname={pathname} />;
}

function SiteHeaderBar({ pathname }: { pathname: string }) {
  const headerRef = useRef<HTMLElement>(null);
  useHeaderOffset(headerRef);

  return (
    <header ref={headerRef} className="sticky top-0 z-40 bg-board text-chalk">
      <SavesHydrator />
      <Suspense fallback={<HeaderBody q="" />}>
        <HeaderQuery pathname={pathname} />
      </Suspense>
    </header>
  );
}
