import type { Components } from 'react-markdown';
import ReactMarkdown from 'react-markdown';
import rehypeHighlight from 'rehype-highlight';
import rehypeRaw from 'rehype-raw';
import rehypeSanitize, { defaultSchema } from 'rehype-sanitize';
import remarkGfm from 'remark-gfm';
import { isSafeMarkdownUrl } from '../../../../shared/src/validation.ts';

const SAFE_MARKDOWN_SCHEMA = {
  ...defaultSchema,
  tagNames: (defaultSchema.tagNames ?? []).filter(
    (tag) => !['script', 'iframe', 'object', 'embed', 'form', 'input', 'textarea', 'style'].includes(tag),
  ),
  protocols: {
    ...(defaultSchema.protocols ?? {}),
    href: ['http', 'https', 'mailto'],
    src: ['http', 'https'],
  },
  attributes: {
    ...(defaultSchema.attributes ?? {}),
    code: [
      ...((defaultSchema.attributes?.code ?? []) as Array<string | [string, RegExp]>),
      ['className', /^language-[a-zA-Z0-9_+-]+$/],
    ],
  },
};

function transformSafeUrl(url: string): string {
  return isSafeMarkdownUrl(url) ? url : '';
}

const markdownComponents: Components = {
  h1: ({ children }) => (
    <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-[#FFFFFF] mt-7 mb-3.5 first:mt-0 break-words">
      {children}
    </h1>
  ),
  h2: ({ children }) => (
    <h2 className="font-display text-xl sm:text-2xl font-semibold tracking-tight text-[#FFFFFF] mt-8 mb-3.5 pb-2.5 border-b border-white/10 break-words">
      {children}
    </h2>
  ),
  h3: ({ children }) => (
    <h3 className="font-display text-lg sm:text-xl font-semibold text-[#FFFFFF] mt-6 mb-2.5 break-words">
      {children}
    </h3>
  ),
  h4: ({ children }) => (
    <h4 className="font-display text-base font-semibold text-[#FFFFFF]/90 mt-5 mb-2 break-words">
      {children}
    </h4>
  ),
  p: ({ children }) => (
    <p className="text-[15px] sm:text-base text-[#FFFFFF]/90 leading-[1.8] my-4 break-words">
      {children}
    </p>
  ),
  ul: ({ children }) => (
    <ul className="list-disc pl-6 my-4 space-y-2 text-[15px] sm:text-base text-[#FFFFFF]/90 leading-[1.75]">
      {children}
    </ul>
  ),
  ol: ({ children }) => (
    <ol className="list-decimal pl-6 my-4 space-y-2 text-[15px] sm:text-base text-[#FFFFFF]/90 leading-[1.75]">
      {children}
    </ol>
  ),
  li: ({ children }) => <li className="pl-1 break-words">{children}</li>,
  blockquote: ({ children }) => (
    <blockquote className="my-6 rounded-xl border border-white/10 bg-[#0B1020]/85 px-5 py-3.5 text-[#A1A1AA] italic">
      {children}
    </blockquote>
  ),
  hr: () => <hr className="my-8 border-white/10" />,
  strong: ({ children }) => <strong className="font-semibold text-[#FFFFFF]">{children}</strong>,
  em: ({ children }) => <em className="italic text-[#FFFFFF]/90">{children}</em>,
  a: ({ href, children }) => {
    if (!href || !isSafeMarkdownUrl(href)) {
      return <span className="text-[#A1A1AA] underline decoration-white/30">{children}</span>;
    }
    const isExternal = href.startsWith('http://') || href.startsWith('https://');
    return (
      <a
        href={href}
        target={isExternal ? '_blank' : undefined}
        rel={isExternal ? 'noopener noreferrer nofollow' : undefined}
        className="text-[#4F8CFF] hover:text-[#FFFFFF] underline decoration-[#4F8CFF]/40 underline-offset-4 transition-colors break-words"
      >
        {children}
      </a>
    );
  },
  img: ({ src, alt }) => {
    if (!src || !isSafeMarkdownUrl(src) || src.startsWith('mailto:')) {
      return null;
    }
    return (
      <span className="block my-6">
        <img
          src={src}
          alt={alt || 'Technical article illustration'}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          className="w-full max-h-[460px] object-contain rounded-xl border border-white/10 bg-[#0B1020]"
        />
        {alt && (
          <span className="block mt-2 text-center text-xs text-[#A1A1AA]">{alt}</span>
        )}
      </span>
    );
  },
  pre: ({ children }) => (
    <pre className="my-6 overflow-x-auto rounded-xl border border-white/10 bg-[#0B1020] p-4 sm:p-5 font-mono text-xs sm:text-[13px] leading-relaxed text-[#FFFFFF]">
      {children}
    </pre>
  ),
  code: ({ className, children, ...props }) => {
    const isBlock = Boolean(className && className.includes('language-')) ||
      (typeof children === 'string' && children.includes('\n'));
    if (isBlock) {
      return (
        <code className={`${className || ''} font-mono`} {...props}>
          {children}
        </code>
      );
    }
    return (
      <code
        className="rounded bg-[#111827] border border-white/10 px-1.5 py-0.5 font-mono text-[13px] text-[#4F8CFF] break-words"
        {...props}
      >
        {children}
      </code>
    );
  },
  table: ({ children }) => (
    <div className="my-6 overflow-x-auto rounded-xl border border-white/10">
      <table className="min-w-full divide-y divide-white/10 text-left text-xs sm:text-sm">
        {children}
      </table>
    </div>
  ),
  th: ({ children }) => (
    <th className="bg-[#0B1020] px-3.5 py-2.5 font-semibold text-[#FFFFFF]">{children}</th>
  ),
  td: ({ children }) => (
    <td className="border-t border-white/10 px-3.5 py-2.5 text-[#A1A1AA]">{children}</td>
  ),
};

export function MarkdownRenderer({ content }: { content: string }) {
  return (
    <div className="markdown-prose max-w-none">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[
          rehypeRaw,
          [rehypeSanitize, SAFE_MARKDOWN_SCHEMA],
          [rehypeHighlight, { detect: true, ignoreMissing: true }],
        ]}
        urlTransform={transformSafeUrl}
        components={markdownComponents}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}
