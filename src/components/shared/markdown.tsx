"use client";

import ReactMarkdown, { type Components } from "react-markdown";
import rehypeSanitize, { defaultSchema } from "rehype-sanitize";
import remarkGfm from "remark-gfm";

// PR bodies and comments are untrusted (CLAUDE.md rule 6). rehype-sanitize applies GitHub's own allowlist;
// images are dropped so untrusted content cannot make the browser fetch third-party URLs (tracking pixels).
const schema = { ...defaultSchema, tagNames: (defaultSchema.tagNames ?? []).filter((t) => t !== "img") };

const components: Components = {
  a: ({ href, children }) => (
    <a href={href} target="_blank" rel="noopener noreferrer nofollow" className="text-primary underline underline-offset-2">
      {children}
    </a>
  ),
};

export function Markdown({ children, className }: { children: string; className?: string }) {
  if (!children.trim()) return <p className="text-sm text-muted-foreground italic">No description provided.</p>;
  return (
    <div className={`markdown text-sm ${className ?? ""}`}>
      <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[[rehypeSanitize, schema]]} components={components} skipHtml={false}>
        {children}
      </ReactMarkdown>
    </div>
  );
}
