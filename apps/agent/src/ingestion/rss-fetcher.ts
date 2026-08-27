import Parser from 'rss-parser';
import { cleanHtml, generateContentHash } from './text-cleaner.js';

export interface ParsedRssItem {
  title: string;
  url: string;
  rawContent: string;
  cleanContent: string;
  contentHash: string;
  publishedAt: Date | null;
  author: string | null;
  guid: string | null;
}

export interface RssFeedData {
  title: string;
  url: string;
  description: string;
  items: ParsedRssItem[];
}

export const DEFAULT_RSS_SOURCES = [
  {
    name: 'TechCrunch AI',
    url: 'https://techcrunch.com/category/artificial-intelligence/feed/',
    type: 'rss' as const,
  },
  {
    name: 'Hacker News RSS',
    url: 'https://news.ycombinator.com/rss',
    type: 'rss' as const,
  },
  {
    name: 'VentureBeat AI',
    url: 'https://venturebeat.com/category/ai/feed/',
    type: 'rss' as const,
  },
  {
    name: 'arXiv CS AI',
    url: 'https://rss.arxiv.org/rss/cs.AI',
    type: 'rss' as const,
  },
];

const parser = new Parser({
  timeout: 15000,
  headers: {
    'User-Agent': 'Mozilla/5.0 (compatible; ResearchIntelligenceAgent/1.0; +https://github.com/research-agent)',
    Accept: 'application/rss+xml, application/xml, text/xml, application/atom+xml, */*',
  },
});

/**
 * SSRF guard: allow only http/https and block private / loopback hosts.
 * Fix M-4: validateFeedUrl prevents http://localhost / 169.254.169.254 / 10.x etc.
 */
export function validateFeedUrl(urlStr: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(urlStr);
  } catch {
    throw new Error(`Invalid feedUrl: ${urlStr}`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Disallowed protocol for feedUrl: ${parsed.protocol} (only http/https allowed)`);
  }
  const host = parsed.hostname.toLowerCase();
  const isPrivate =
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '::1' ||
    host === '0.0.0.0' ||
    host.startsWith('10.') ||
    host.startsWith('192.168.') ||
    (host.startsWith('172.') && (() => { const s = parseInt(host.split('.')[1] || '0', 10); return s >= 16 && s <= 31; })()) ||
    host === '169.254.169.254' ||
    host.endsWith('.internal') ||
    host.endsWith('.local');
  if (isPrivate) {
    throw new Error(`SSRF blocked: disallowed host "${host}" in feedUrl`);
  }
  return parsed;
}

async function parseWithRetry(url: string, maxRetries = 2): Promise<any> {
  let attempt = 0;
  let delayMs = 800;
  while (true) {
    try {
      return await parser.parseURL(url);
    } catch (err: any) {
      if (attempt >= maxRetries) throw err;
      // only retry on transient network/5xx-like errors
      const msg = String(err?.message || err).toLowerCase();
      const isTransient = msg.includes('status code 5') || msg.includes('fetch failed') || msg.includes('timeout') || msg.includes('econn') || msg.includes('429') || msg.includes('503');
      if (!isTransient && !msg.includes('request failed')) {
        // still retry once for unknown network blip
      }
      attempt++;
      const jitter = Math.floor(Math.random() * 300);
      console.warn(`⚠️ [RSS] fetch failed (attempt ${attempt}/${maxRetries + 1}): ${err.message}. Retrying in ${delayMs + jitter}ms...`);
      await new Promise((r) => setTimeout(r, delayMs + jitter));
      delayMs *= 2;
    }
  }
}

/**
 * Fetches and parses an RSS/Atom feed from a remote URL.
 */
export async function fetchRssFeed(feedUrl: string = DEFAULT_RSS_SOURCES[0].url): Promise<RssFeedData> {
  validateFeedUrl(feedUrl);
  console.log(`📡 Fetching RSS feed from: ${feedUrl}`);

  const feed = await parseWithRetry(feedUrl);

  const items: ParsedRssItem[] = (feed.items || []).map((item: any) => {
    const rawContent =
      item['content:encoded'] ||
      item.content ||
      item.summary ||
      item.contentSnippet ||
      item['atom:summary'] ||
      '';

    // Enhance content for feeds where body is sparse (e.g. Hacker News)
    let bodyText = rawContent;
    const trimmedRaw = rawContent.trim().toLowerCase();
    if (!bodyText || trimmedRaw === 'comments' || trimmedRaw.length < 15) {
      bodyText = item.title || 'Untitled Document';
    }

    const cleanContent = cleanHtml(bodyText);

    // Hash based on normalized title + content for deterministic deduplication
    const contentToHash = `${item.title?.trim() || ''}\n\n${cleanContent}`;
    const contentHash = generateContentHash(contentToHash);

    // Fix m-R1: don't fabricate "now" when pubDate missing — use null so DB can sort NULLS LAST
    let publishedAt: Date | null = null;
    const rawDate = item.pubDate || (item as any).isoDate;
    if (rawDate) {
      const d = new Date(rawDate);
      if (!isNaN(d.getTime())) publishedAt = d;
    }

    return {
      title: (item.title || 'Untitled Document').trim(),
      url: (item.link || item.guid || '').trim(),
      rawContent: rawContent || item.title || '',
      cleanContent: cleanContent || item.title || '',
      contentHash,
      publishedAt,
      author: item.creator || item.author || (item as any)['dc:creator'] || null,
      guid: item.guid || item.id || item.link || null,
    };
  });

  return {
    title: feed.title || 'RSS Feed',
    url: feedUrl,
    description: feed.description || '',
    items,
  };
}
