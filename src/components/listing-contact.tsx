import type { ComponentType } from "react";
import { FacebookMark, GlobeMark, InstagramMark, TikTokMark, type MarkProps } from "@/components/marks";
import { buttonVariants } from "@/components/ui/button";
import { siteCopy } from "@/content/site-copy";
import { externalHref, formatPhone, listingEmail, socialProfileHref } from "@/lib/format";

export function ListingPhone({ phone, onCall }: { phone: string | null; onCall?: () => void }) {
  if (!phone) return null;
  const digits = phone.replace(/\D/g, "");
  const tel =
    digits.length === 11 && digits.startsWith("1")
      ? `+${digits}`
      : digits.length === 10
        ? `+1${digits}`
        : null;
  return (
    <p className="mt-2 text-sm">
      {tel ? (
        <a className="hover:underline" href={`tel:${tel}`} onClick={onCall}>
          {formatPhone(phone)}
        </a>
      ) : (
        formatPhone(phone)
      )}
    </p>
  );
}

export function ListingContact({
  phone,
  email,
  heading = true,
  onPhone,
  onEmail,
}: {
  phone: string | null;
  email?: string | null;
  heading?: boolean;
  onPhone?: () => void;
  onEmail?: () => void;
}) {
  const mail = listingEmail(email);
  if (!phone && !mail) return null;
  return (
    <div className="mt-4">
      {heading ? <h3>{siteCopy["/markets/[slug]"].findThem}</h3> : null}
      <ListingPhone phone={phone} onCall={onPhone} />
      {mail ? (
        <p className="mt-2 text-sm">
          <a className="break-all hover:underline" href={`mailto:${mail}`} onClick={onEmail}>
            {mail}
          </a>
        </p>
      ) : null}
    </div>
  );
}

function ListingOutbound({
  href,
  label,
  icon: Icon,
  onClick,
}: {
  href: string | null;
  label: string;
  icon: ComponentType<MarkProps>;
  onClick?: () => void;
}) {
  const url = externalHref(href);
  if (!url) return null;
  return (
    <a
      className={buttonVariants({
        variant: "outline",
        size: "lg",
        className: "mt-4 w-full gap-2",
      })}
      href={url}
      target="_blank"
      rel="noreferrer"
      onClick={onClick}
    >
      <Icon size="row" />
      {label}
    </a>
  );
}

export function ListingWebsite({ href, onClick }: { href: string | null; onClick?: () => void }) {
  return <ListingOutbound href={href} label="Website" icon={GlobeMark} onClick={onClick} />;
}

export function ListingInstagram({ href, onClick }: { href: string | null; onClick?: () => void }) {
  return <ListingOutbound href={socialProfileHref("instagram", href)} label="Instagram" icon={InstagramMark} onClick={onClick} />;
}

export function ListingTiktok({ href }: { href: string | null }) {
  return <ListingOutbound href={socialProfileHref("tiktok", href)} label="TikTok" icon={TikTokMark} />;
}

export function ListingFacebook({ href }: { href: string | null }) {
  return <ListingOutbound href={socialProfileHref("facebook", href)} label="Facebook" icon={FacebookMark} />;
}
