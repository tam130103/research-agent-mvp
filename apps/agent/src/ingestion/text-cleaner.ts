import { createHash } from 'node:crypto';

/**
 * Strips HTML tags, decodes common HTML entities, and normalizes whitespaces.
 */
export function cleanHtml(rawHtml: string): string {
  if (!rawHtml) return '';

  let text = rawHtml;

  // 1. Remove script, style, and noscript blocks
  text = text.replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, ' ');
  text = text.replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, ' ');
  text = text.replace(/<noscript\b[^<]*(?:(?!<\/noscript>)<[^<]*)*<\/noscript>/gi, ' ');

  // 2. Remove all HTML tags
  text = text.replace(/<[^>]+>/g, ' ');

  // 3. Decode common HTML entities
  const entities: Record<string, string> = {
    '&amp;': '&',
    '&lt;': '<',
    '&gt;': '>',
    '&quot;': '"',
    '&#39;': "'",
    '&apos;': "'",
    '&nbsp;': ' ',
    '&#160;': ' ',
    '&ndash;': '–',
    '&mdash;': '—',
    '&hellip;': '…',
  };

  for (const [entity, replacement] of Object.entries(entities)) {
    text = text.replaceAll(entity, replacement);
  }

  // Decode numeric unicode entities like &#8217; or &#x2019;
  text = text.replace(/&#(\d+);/g, (_, dec) => String.fromCharCode(parseInt(dec, 10)));
  text = text.replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));

  // 4. Normalize whitespaces (collapse multiple spaces, tabs, and excess blank lines)
  text = text.replace(/[ \t]+/g, ' ');
  text = text.replace(/\n\s*\n/g, '\n\n');
  text = text.trim();

  return text;
}

/**
 * Generates a deterministic SHA-256 hex string for deduplication.
 */
export function generateContentHash(content: string): string {
  return createHash('sha256').update(content.trim()).digest('hex');
}
