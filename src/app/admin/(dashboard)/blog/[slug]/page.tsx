import Link from "@/app/admin/_components/AdminLink";
import { notFound } from "next/navigation";
import { getCurrentBlogPosts } from "@/lib/cms";
import BlogForm from "../../../_components/BlogForm";
import SaveBanner from "../../../_components/SaveBanner";
import InternalLinkSuggestions from "../../../_components/InternalLinkSuggestions";
import RevisionList from "../../../_components/RevisionList";
import { getRevisions } from "@/lib/db/revisions";
import { getAuthors } from "@/lib/db/authors";

interface Props {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ saved?: string; error?: string }>;
}

export default async function EditBlogPostPage({ params, searchParams }: Props) {
  const { slug } = await params;
  const sp = await searchParams;
  const posts = await getCurrentBlogPosts();
  const post = posts.find((p) => p.slug === slug);

  if (!post) {
    notFound();
  }

  const [revisions, authors] = await Promise.all([getRevisions("blogPosts", slug), getAuthors()]);

  return (
    <div>
      <Link href="/admin/blog" className="text-sm text-white/50 hover:text-white">
        ← All Posts
      </Link>
      <h1 className="text-2xl font-bold mt-2 mb-6">Edit: {post.title}</h1>

      <SaveBanner saved={sp.saved === "1"} error={sp.error} />

      <div className="mb-6">
        <InternalLinkSuggestions
          content={post.content}
          currentPath={`/blog/${post.slug}`}
        />
        <div className="mt-4">
          <RevisionList revisions={revisions} />
        </div>
      </div>

      <BlogForm
        post={post}
        authors={authors}
        allPosts={posts.map((p) => ({ slug: p.slug, title: p.title, category: p.category }))}
      />
    </div>
  );
}
