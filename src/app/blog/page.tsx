import type { Metadata } from "next";
import Link from "next/link";
import { BlogPosted } from "@/components/blog-posted";
import { JsonLd } from "@/components/json-ld";
import { SaveButton } from "@/components/save-button";
import { listPublicBlogPosts, plainBlogText } from "@/lib/blog";
import { copyText, siteCopy } from "@/content/site-copy";
import { BLOG_CRUMB, breadcrumbJsonLd, HOME_CRUMB, pageMeta } from "@/lib/seo";

export const dynamic = "force-static";
export const revalidate = 3600;

export const metadata: Metadata = pageMeta({
  title: siteCopy["/blog"].title,
  path: "/blog",
  description: copyText(siteCopy["/blog"].description),
});

export default function BlogIndexPage() {
  const posts = listPublicBlogPosts();
  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-10">
      <JsonLd data={breadcrumbJsonLd([HOME_CRUMB, BLOG_CRUMB])} />
      <h1>{siteCopy["/blog"].h1}</h1>
      <p className="type-lede mt-2 mb-8 text-muted-foreground">
        {copyText(siteCopy["/blog"].lede)}
      </p>
      {posts.length ? (
        <ul className="divide-y divide-border border-t border-border">
          {posts.map((post) => (
            <li key={post.slug} className="py-6">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <BlogPosted date={post.date} kicker={post.kicker} />
                  <h2 className="mt-1">
                    <Link href={`/blog/${post.slug}`} className="hover:underline">
                      {post.title}
                    </Link>
                  </h2>
                  <p className="mt-2 text-base leading-relaxed text-muted-foreground">
                    {plainBlogText(post.description)}
                  </p>
                </div>
                <SaveButton kind="blog" slug={post.slug} name={post.title} />
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-base text-muted-foreground">{siteCopy["/blog"].empty}</p>
      )}
    </div>
  );
}
