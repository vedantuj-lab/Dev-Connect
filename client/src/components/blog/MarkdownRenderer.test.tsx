import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { MarkdownRenderer } from './MarkdownRenderer.tsx';

describe('MarkdownRenderer sanitization, rich formatting & syntax highlighting', () => {
  it('renders headings, bold/italic, lists, safe links, images, and syntax-highlighted code blocks', () => {
    const markdown = [
      '# Distributed Locks',
      '',
      'Use **strict TTLs** and *fencing tokens* across workers.',
      '',
      '- Acquire lease',
      '- Verify token',
      '',
      '[PostgreSQL Docs](https://www.postgresql.org/docs/)',
      '',
      '![Architecture Diagram](https://cdn.example.com/arch.png)',
      '',
      '```typescript',
      'export const acquireLock = async (key: string): Promise<boolean> => {',
      '  return key.length > 0;',
      '};',
      '```',
    ].join('\n');

    const { container } = render(<MarkdownRenderer content={markdown} />);

    expect(screen.getByRole('heading', { level: 1, name: 'Distributed Locks' })).toBeTruthy();
    expect(screen.getByText('strict TTLs').tagName).toBe('STRONG');
    expect(screen.getByText('fencing tokens').tagName).toBe('EM');
    expect(container.querySelectorAll('ul li')).toHaveLength(2);

    const link = screen.getByRole('link', { name: 'PostgreSQL Docs' });
    expect(link.getAttribute('href')).toBe('https://www.postgresql.org/docs/');
    expect(link.getAttribute('rel')).toContain('noopener');

    const img = screen.getByRole('img', { name: 'Architecture Diagram' });
    expect(img.getAttribute('src')).toBe('https://cdn.example.com/arch.png');

    const highlightedKeyword = container.querySelector('pre code .hljs-keyword');
    expect(highlightedKeyword).toBeTruthy();
  });

  it('strips dangerous HTML tags, event handlers, and blocks javascript:/data: URLs', () => {
    const malicious = [
      '## Untrusted Payload',
      '',
      '<script>window.__xss = true;</script>',
      '',
      '<iframe src="https://evil.example.com"></iframe>',
      '',
      '<img src="https://cdn.example.com/ok.png" onerror="alert(1)" alt="Safe pic" />',
      '',
      '[Click Hack](javascript:alert(1))',
      '',
      '![Bad Data Image](data:text/html,<script>alert(1)</script>)',
    ].join('\n');

    const { container } = render(<MarkdownRenderer content={malicious} />);

    expect(container.querySelector('script')).toBeNull();
    expect(container.querySelector('iframe')).toBeNull();

    const imgs = Array.from(container.querySelectorAll('img'));
    for (const img of imgs) {
      expect(img.getAttribute('onerror')).toBeNull();
      expect(img.getAttribute('src')?.startsWith('data:')).toBe(false);
    }

    const anchors = Array.from(container.querySelectorAll('a'));
    for (const a of anchors) {
      const href = a.getAttribute('href') || '';
      expect(href.toLowerCase().startsWith('javascript:')).toBe(false);
    }
    expect(screen.getByText('Click Hack')).toBeTruthy();
  });
});
