import type { Metadata } from "next";
import Link from "next/link";
import { copyText, siteCopy } from "@/content/site-copy";
import {
  CONTACT_EMAIL,
  LEGAL_EFFECTIVE,
  LEGAL_ENTITY,
  LEGAL_JURISDICTION,
  SITE_NAME,
} from "@/lib/constants";
import { pageMeta } from "@/lib/seo";

export const metadata: Metadata = pageMeta({
  title: siteCopy["/terms"].title,
  path: "/terms",
  description: copyText(siteCopy["/terms"].description),
  index: false,
  follow: true,
});

const body = "mt-2 text-base leading-relaxed text-muted-foreground";

export default function TermsPage() {
  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-10">
      <h1>{siteCopy["/terms"].h1}</h1>
      <p className="type-lede mt-2 mb-8 text-muted-foreground">
        {copyText(siteCopy["/terms"].lede, { effective: LEGAL_EFFECTIVE })}
      </p>

      <section>
        <h2>{siteCopy["/terms"].agreement}</h2>
        <p className={body}>
          These terms are between you and {LEGAL_ENTITY}, a corporation in {LEGAL_JURISDICTION},
          for the {SITE_NAME} website. Using the site, creating an account, signing in, paying a
          vendor, and reserving an item are acceptance. If you open a vendor or market account, you
          are agreeing for that business as well as for yourself. The vendor fee below is billed by{" "}
          {LEGAL_ENTITY} How we handle personal information is in the{" "}
          <Link href="/privacy" className="font-medium text-foreground hover:underline">
            {siteCopy["/terms"].privacyPolicy}
          </Link>
          .
        </p>
        <p className={body}>
          Vendor text shown before you pay is part of that purchase, and we store it on the order.
          If that text disagrees with these terms on who sells, the fees, or the refund rules, these
          terms win. The vendor can still add instructions about their own goods.
        </p>
      </section>

      <section className="mt-10">
        <h2>{siteCopy["/terms"].directory}</h2>
        <p className={body}>
          {SITE_NAME} is a compiled guide to markets and vendors. It is not each market&apos;s
          official notice. Hours move, vendors move, weather closes a market. Check with the market
          before you go. We are not the agent, partner, or joint venturer of a listing. Where About
          talks about partners, that means markets we actually work with, not automatic affiliation
          with every name in the list.
        </p>
        <p className={body}>
          We do not sell a higher place in the list. The public score on a listing is an outside
          rating we store. It is not a score calculated from posts on this site.
        </p>
        <p className={body}>
          Saving a market, vendor, product, or post keeps it on your account. It does not hold an
          item. A call a market posts for vendors is an invitation to apply with that market. It is
          not a contract with {LEGAL_ENTITY}
        </p>
      </section>

      <section className="mt-10">
        <h2>{siteCopy["/terms"].accounts}</h2>
        <p className={body}>
          Where a vendor offers online orders, you can buy as a guest. {SITE_NAME} is not for children under 13. A person who buys,
          or who opens a vendor or market account, confirms they are allowed to enter a contract.
        </p>
        <p className={body}>
          Creating a vendor or market account is a request. It does not hand you the listing. We
          look at it and may assign the vendor or market, or decline. One account can hold more than
          one listing. One listing has one owner.
        </p>
        <p className={body}>
          You confirm that you run that vendor or market, or that the person who runs it has allowed
          you to open the account. You confirm you are an adult and allowed to bind that business.
          Keep the password to yourself. You are responsible for what happens on the account until
          you tell us the login should move and we take it off the listing.
        </p>
        <p className={body}>
          After we assign a vendor, that account can edit its name, description, logo, tags, phone,
          email, links, menu, and the markets it attends, including the days. After we assign a
          market, that account can edit the market&apos;s name, description, hours, logo, tags,
          phone, email, links, and the vendors at that market. The street address and the map pin
          are not edited there. Write us if the market moves. The web address, published or draft
          status, and the public score stay with us. Selling on the site stays off until we turn it
          on for that vendor.
        </p>
        <p className={body}>
          A market can add a vendor that is not listed yet. That page is public, with no owner,
          until a vendor account is assigned. The market can edit that vendor&apos;s profile until
          then, unless a request for it is already waiting. Add a vendor only if it sells at that
          market, and publish a phone or email only if the vendor is willing to have it on the page.
          A vendor adds a market only on days it is actually there. Either side can update those
          days. A vendor with no market is hidden on the public site, unless it is a listing we
          already show without a hall.
        </p>
        <p className={body}>
          Phone, email, and the logo you enter are shown on the public page. Use a logo you have
          the right to show. When the account is assigned, you are responsible for the listing
          from then on, including details that were already on the page. Change anything that is
          wrong. Keep the name, hours, days, menu, prices, and contact details accurate. People
          use them to decide where to go. Tags and dietary notes are your
          description of the food. They are not a check by us. Someone with an allergy should ask
          the vendor. You are responsible for your own permits, safe food, labels, and any licence
          you need, including for alcohol. We do not inspect a vendor.
        </p>
        <p className={body}>
          You keep ownership of your name, text, menu, photos, and logo. You give {LEGAL_ENTITY}{" "}
          permission to store them and show them on {SITE_NAME}, in search, and in the account
          emails we already send. You allow us to resize a logo so it fits the page. That
          permission is free and not exclusive. It lasts while the material is on the site, and
          afterward only in backups and in a copy already sent. Taking a logo down, or closing the
          account, stops the public page from showing what you removed. The listing itself can
          stay.
        </p>
        <p className={body}>
          On the account, Updates lets you choose who keeps the listing current. If you leave it with{" "}
          {SITE_NAME}, our routine updates from public sources can add to or change the listing,
          including details you entered. If you choose to update it yourself, those updates skip the
          whole listing. If you pick sections, those updates skip the sections you pick and can still
          change the rest. We can still unpublish a listing, remove the account from it, or take down
          something these terms do not allow.
        </p>
        <p className={body}>
          We can refuse a request, edit a listing, or take an account off it.
        </p>
      </section>

      <section className="mt-10">
        <h2>{siteCopy["/terms"].orders}</h2>
        <p className={body}>
          A vendor sells its own items. {SITE_NAME} hosts the page and is the platform. Paying, or
          reserving, makes the purchase with that vendor. The charge is on that vendor&apos;s Stripe
          account, in Canadian dollars. {LEGAL_ENTITY} does not hold the item price. Card numbers stay
          with Stripe. Stripe collects its card processing fee and covers card losses on that account.
          The site does not see the vendor&apos;s bank account. The money sits in the vendor&apos;s
          Stripe account, and payouts follow the schedule Stripe shows the vendor. The vendor&apos;s
          name is what can show on the card statement. The vendor accepts Stripe&apos;s terms when it
          sets up payments.
        </p>
        <p className={body}>
          Website checkout can include more than one item and more than one vendor. Each item is a
          quantity from 1 to 20, at a price of at least $1. You pay each vendor separately by card.
          Bank debit and pay-later are not offered. Pickup is at the stall during the selected
          market&apos;s hours, in Toronto time. Preorder is a later pickup. Delivery is not offered. A
          checkout for pickup closes when that market&apos;s hours end, and no later than two hours
          after it starts. A preorder checkout closes two hours after it starts. Ordering for a later
          date ends at midnight the night before.
        </p>
        <p className={body}>
          You pay the menu price plus the service fee. Both are shown before you pay. The menu price
          includes any GST or HST that belongs in it. {SITE_NAME} does not add a tax line.
        </p>
        <p className={body}>
          Selling is open only when {SITE_NAME} has approved that vendor, the item is for sale, and a
          published market is on the vendor&apos;s roster. We can turn selling off, including for
          repeated no-shows or complaints.
        </p>
        <p className={body}>
          The vendor confirms or declines within 24 hours, or before the pickup window closes if
          sooner. For a preorder, the vendor sets a pickup time inside the market&apos;s hours before
          confirming. The vendor can mark the order ready, and can mark it picked up. The vendor shows
          up with the item as described, and is responsible for the price, the description, having the
          item, food safety, labels, permits, and licences.
        </p>
        <p className={body}>
          Alcohol is reserved on the site, then paid at the vendor when you show ID. There is no card
          charge for alcohol.
        </p>
      </section>

      <section className="mt-10">
        <h2>{siteCopy["/terms"].internet}</h2>
        <p className={body}>
          When the amount you may pay is more than $50, the purchase of the goods is an internet
          agreement under the Consumer Protection Act, 2002. The vendor is the supplier of those
          goods. The service fee is a charge by {LEGAL_ENTITY} It is under $50, so that fee on its
          own is not that kind of agreement.
        </p>
        <p className={body}>
          Before you pay, the page shows the vendor&apos;s name, and the phone and email the vendor
          has published, the item, the menu price, the service fee, the total, that payment is by
          card in Canadian dollars, and the market and time for pickup. The market on the order is
          the place of that sale and the place you pick the goods up. Any other address the vendor
          uses for the business is in the vendor terms on that page. The vendor keeps a phone number
          on the public page. An order over $50 cannot be paid until that number is there. You can
          change the quantity, your name, the note, and the market before you pay. Paying, or
          reserving, is acceptance. Leaving without paying is declining.
        </p>
        <p className={body}>
          The email that confirms the order is the copy of that purchase. It goes to the email on
          the order, with your name and the date. A right to cancel that the Act gives a shopper is
          not limited by these terms. The vendor deals with that cancellation.
        </p>
        <p className={body}>
          Offering an item for card sale is the vendor&apos;s statement that the vendor is registered
          for GST/HST and any tax the vendor must collect is included in the menu price, or that the
          item is a zero-rated grocery and no tax is due. We rely on that statement. A registered
          vendor charges and remits the tax on its own goods. A zero-rated grocery is not a sale
          this site is treated as making. A vendor that is not registered does not offer taxable
          goods for card sale. If that statement is false, the vendor is responsible for the tax
          that was not collected. Any tax we must charge on the service fee is included in the fee
          shown.
        </p>
      </section>

      <section className="mt-10">
        <h2>{siteCopy["/terms"].fees}</h2>
        <p className={body}>
          {LEGAL_ENTITY} keeps 4% of the item subtotal plus $0.25 on each paid order, unless that
          vendor&apos;s account shows a different rate. The rate on the account when the order is paid
          is the one that applies. Both come out of the vendor&apos;s charge, and neither is charged on
          the service fee. The shopper also pays a service fee of $0.50 CAD when that vendor payment
          is under $15, or $0.99 CAD when it is $15 or more, once per vendor payment. The service fee is its own line.
          The vendor pays Stripe&apos;s card processing fee. Stripe usually keeps that processing fee
          on a refund, and that cost stays with the vendor.
        </p>
      </section>

      <section className="mt-10">
        <h2>{siteCopy["/terms"].refunds}</h2>
        <p className={body}>
          A shopper can cancel until the vendor confirms, and is refunded the item price and the
          service fee. The percent and the flat amount stay with {LEGAL_ENTITY} If the vendor does
          not confirm in time, or the vendor declines or cancels, or the shopper reports before the
          pickup window closes that the vendor was not there, the shopper is refunded in full,
          including the service fee, and the percent and the flat amount come back. A reservation is
          cancelled, and nothing was charged.
        </p>
        <p className={body}>
          After the vendor confirms, a further refund is up to the vendor, and it returns what is left
          of the charge. The vendor marks whether the cause is the shopper or the vendor. A vendor
          cause returns the percent and the flat amount. A shopper cause, or no cause recorded, keeps
          them with {LEGAL_ENTITY} An order the shopper does not collect is treated as picked up when
          the pickup window closes. There is no refund, and the vendor keeps the payment.
        </p>
        <p className={body}>
          A smaller return can still arrive from Stripe. On a return that is not the whole charge, the
          percent is recalculated on what is left, and the flat amount stays. The service fee comes
          back only when the return covers it. A quality problem goes to the vendor first. If it is
          not resolved, write {CONTACT_EMAIL}.
        </p>
      </section>

      <section className="mt-10">
        <h2>{siteCopy["/terms"].disputes}</h2>
        <p className={body}>
          While a card dispute is open, the order cannot be cancelled, confirmed, marked ready, or
          refunded on the site. The vendor answers the dispute in Stripe.
        </p>
        <p className={body}>
          If the card bank returns the money, the order is treated as refunded. When that return
          covers the whole charge, the service fee comes back. The percent and the flat amount stay
          with {LEGAL_ENTITY}, unless the refund was already marked as the vendor&apos;s. A dispute
          for part of the charge follows the smaller-return rule above. {LEGAL_ENTITY} does not cover
          a lost dispute. Stripe collects that loss on the vendor&apos;s account. If the vendor wins,
          the order continues. If it was still waiting to be confirmed, the 24 hours start again.
        </p>
      </section>

      <section className="mt-10">
        <h2>{siteCopy["/terms"].posts}</h2>
        <p className={body}>
          You own what you write, and the photos you attach. You give {LEGAL_ENTITY} permission to
          show them on {SITE_NAME} while they are up, on the same terms as a listing. Do not post
          anything illegal, anything that pretends to be someone else, or spam. We can flag or
          remove posts and reviews. We do not remove a note only because a vendor or market dislikes
          it. Closing the account deletes your posts and reviews on our side.
        </p>
      </section>

      <section className="mt-10">
        <h2>{siteCopy["/terms"].login}</h2>
        <p className={body}>
          One person holds the login. A password you choose stays a hash. A password issued for an
          older vendor approval is visible in admin until it is replaced. You are responsible for
          what happens on the account. We can close it if these terms are broken, if the feed is
          abused, or if we have to for the law.
        </p>
      </section>

      <section className="mt-10">
        <h2>{siteCopy["/terms"].location}</h2>
        <p className={body}>
          Nearby is optional. The browser asks first. You can refuse and still use the rest of the
          site.
        </p>
      </section>

      <section className="mt-10">
        <h2>{siteCopy["/terms"].acceptableUse}</h2>
        <p className={body}>
          Use the site as a person looking up markets, or as the vendor or market the account is
          for. Do not attack it, scrape it beyond ordinary browsing, or try to open someone
          else&apos;s account. Do not use it to break the law, to pretend you are another vendor or
          market, to publish someone else&apos;s private information, or to send spam.
        </p>
        <p className={body}>
          If you believe a page uses your work without permission, write{" "}
          <a href={`mailto:${CONTACT_EMAIL}`} className="font-medium text-foreground hover:underline">
            {CONTACT_EMAIL}
          </a>{" "}
          with the page address and what you own. We will look, and we can take it down while we
          do.
        </p>
      </section>

      <section className="mt-10">
        <h2>{siteCopy["/terms"].goesWrong}</h2>
        <p className={body}>
          We work to keep hours and names right. The directory can still be wrong, and the site can
          be down. We are not responsible if you travel to a market that is closed, if a vendor is
          out of something, if a third-party map, payment service, or host fails, or if the network
          drops.
        </p>
        <p className={body}>
          The vendor and market accounts are free to open. We are not responsible to that business
          for lost sales, lost visitors, or other indirect loss from the site or a listing. Our
          total responsibility to that business for the account is limited to the greater of $100
          CAD and the vendor fees that account paid {LEGAL_ENTITY} in the 12 months before the claim.
          This limit does not apply to fraud, or to anything the law does not allow us to limit.
        </p>
        <p className={body}>
          A problem with the goods, or with the pickup, is the vendor&apos;s, apart from the refunds
          these terms require, and apart from anything the law does not allow us to limit.
        </p>
        <p className={body}>
          If someone brings a claim against us because of what this account adds or keeps on a
          listing it controls, or because of an order from its vendor, that vendor or market will
          deal with the claim, including reasonable legal costs. If you opened the account without
          authority to bind them, you deal with the claim yourself. This does not apply when the
          claim is caused by our fraud, or when the law does not allow us to shift it to you.
        </p>
        <p className={body}>
          These terms do not take away rights a shopper has under the Consumer Protection Act, 2002,
          or under other Ontario consumer law.
        </p>
      </section>

      <section className="mt-10">
        <h2>{siteCopy["/terms"].ontarioLaw}</h2>
        <p className={body}>
          The laws of {LEGAL_JURISDICTION}, and the federal laws of Canada that apply, govern these
          terms. The courts of Ontario have jurisdiction over a dispute about a vendor or market
          account. A shopper may also use another court where the law says so.
        </p>
      </section>

      <section className="mt-10">
        <h2>{siteCopy["/terms"].changes}</h2>
        <p className={body}>
          If these terms change in a way that matters, we update the date at the top of this page.
          If the change affects a vendor or market account, we email that account. Using the site
          after the new date is acceptance, including a purchase or a reservation made after that
          date. You can close the account if you do not want the change.
        </p>
      </section>

      <section className="mt-10">
        <h2>{siteCopy["/terms"].theRest}</h2>
        <p className={body}>
          The site, the wordmark, and the directory compilation belong to {LEGAL_ENTITY} A
          vendor&apos;s name, text, menu, photos, and logo stay under the permission in the accounts
          section. Order records stay as the privacy policy describes, including after the shopper
          deletes the account.
        </p>
        <p className={body}>
          These terms and the privacy policy are the whole agreement for the site. If a court sets
          one sentence aside, the rest stays. We can assign this agreement if someone else takes
          over the site. You cannot transfer the account without us. A notice to you can go to the
          email on the account. A notice to us goes to{" "}
          <a href={`mailto:${CONTACT_EMAIL}`} className="font-medium text-foreground hover:underline">
            {CONTACT_EMAIL}
          </a>
          .
        </p>
      </section>

      <section className="mt-10">
        <h2>{siteCopy["/terms"].contact}</h2>
        <p className={body}>
          Write{" "}
          <a href={`mailto:${CONTACT_EMAIL}`} className="font-medium text-foreground hover:underline">
            {CONTACT_EMAIL}
          </a>
          .
        </p>
      </section>

      <p className="mt-10 text-base">
        <Link href="/privacy" className="font-medium hover:underline">
          Privacy
        </Link>
      </p>
    </div>
  );
}
