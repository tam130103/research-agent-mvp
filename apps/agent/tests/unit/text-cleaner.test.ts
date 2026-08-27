import { describe, it, expect } from 'vitest';
import { cleanHtml, generateContentHash } from '../../src/ingestion/text-cleaner.js';

describe('cleanHtml (Day 6-8 regression)', () => {
  it('removes script/style/noscript blocks', () => {
    const raw = `<div>Hello<script>alert(1)</script><style>.x{color:red}</style><noscript>fallback</noscript> world</div>`;
    expect(cleanHtml(raw)).toBe('Hello world');
  });

  it('strips all HTML tags and collapses whitespace', () => {
    expect(cleanHtml('<p>  Hello   <b>world</b> </p>')).toBe('Hello world');
    expect(cleanHtml('<ul><li>1. item</li><li>2. item</li></ul>')).toContain('item');
  });

  it('decodes common entities', () => {
    expect(cleanHtml('&amp; &lt; &gt; &quot; &#39; &nbsp; &ndash;')).toContain('&');
    expect(cleanHtml('&#8217; &#x2019;')).toContain('’');
  });

  it('normalizes blank lines', () => {
    const raw = 'a\n\n\n  \n\nb';
    const cleaned = cleanHtml(raw);
    expect(cleaned).toBe('a\n\nb');
  });

  it('returns empty for empty input', () => {
    expect(cleanHtml('')).toBe('');
    expect(cleanHtml(null as any)).toBe('');
  });

  it('is idempotent on plain text', () => {
    const text = 'TechCrunch AI funding surges 25% YoY to $2.1B';
    expect(cleanHtml(text)).toBe(text);
  });
});

describe('generateContentHash', () => {
  it('is deterministic and trims', () => {
    const a = generateContentHash('  hello world  ');
    const b = generateContentHash('hello world');
    const c = generateContentHash('hello world ');
    expect(a).toBe(b);
    expect(b).toBe(c);
    expect(a).toHaveLength(64);
  });

  it('differs for different content', () => {
    expect(generateContentHash('a')).not.toBe(generateContentHash('b'));
  });

  it('produces sha256 hex', () => {
    expect(generateContentHash('test')).toMatch(/^[0-9a-f]{64}$/);
  });
});
