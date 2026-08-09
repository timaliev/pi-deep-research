export interface ScrapedPage {
  url: string;
  title: string;
  content: string; // readable text, stripped of HTML
}

/** Supported browser profiles for impersonation. */
export type BrowserProfile = "default" | "chrome" | "firefox" | "safari" | "edge";

export const ALL_BROWSERS: BrowserProfile[] = ["default", "chrome", "firefox", "safari", "edge"];

export interface Scraper {
  /** Fetch a URL and extract readable text content.
   * @param url - The URL to scrape
   * @param browser - Optional browser profile to impersonate (default: "default")
   */
  scrape(url: string, browser?: BrowserProfile): Promise<ScrapedPage>;
}

type FetchFn = typeof globalThis.fetch;

/**
 * Browser UA template — like SearXNG's useragents.json.
 * Each call picks a random OS + version from the pool.
 */
interface BrowserTemplate {
  /** UA template with {os} and {version} placeholders. */
  ua: string;
  /** Pool of OS substrings to inject into {os}. */
  os: string[];
  /** Pool of version numbers to inject into {version}. */
  versions: string[];
  /** Accept header (fixed per browser family). */
  accept: string;
  /** Accept-Language header (fixed per browser family). */
  acceptLanguage: string;
}

/**
 * Browser templates modeled after SearXNG's gen_useragent().
 * UA strings use {os} and {version} placeholders filled at random on each call.
 *
 * Unique UA combinations per profile:
 *   chrome:  3 OS × 5 versions = 15
 *   firefox: 3 OS × 5 versions = 15
 *   safari:  1 OS × 5 versions =  5
 *   edge:    3 OS × 5 versions = 15
 *   total: 50 unique browser UAs
 */
const BROWSER_TEMPLATES: Record<Exclude<BrowserProfile, "default">, BrowserTemplate> = {
  chrome: {
    ua: "Mozilla/5.0 ({os}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/{version} Safari/537.36",
    os: ["Windows NT 10.0; Win64; x64", "Macintosh; Intel Mac OS X 10_15_7", "X11; Linux x86_64"],
    versions: ["131.0.0.0", "130.0.0.0", "129.0.0.0", "128.0.0.0", "127.0.0.0"],
    accept:
      "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8,application/signed-exchange;v=b3;q=0.7",
    acceptLanguage: "en-US,en;q=0.9",
  },
  firefox: {
    ua: "Mozilla/5.0 ({os}; rv:{version}) Gecko/20100101 Firefox/{version}",
    os: ["Windows NT 10.0; Win64; x64", "Macintosh; Intel Mac OS X 10.15", "X11; Linux x86_64"],
    versions: ["133.0", "132.0", "131.0", "130.0", "128.0"],
    accept: "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
    acceptLanguage: "en-US,en;q=0.5",
  },
  safari: {
    ua: "Mozilla/5.0 ({os}) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/{version} Safari/605.1.15",
    os: ["Macintosh; Intel Mac OS X 10_15_7"],
    versions: ["18.2", "18.1", "18.0", "17.6", "17.5"],
    accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    acceptLanguage: "en-US,en;q=0.9",
  },
  edge: {
    ua: "Mozilla/5.0 ({os}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/{version} Safari/537.36 Edg/{version}",
    os: ["Windows NT 10.0; Win64; x64", "Macintosh; Intel Mac OS X 10_15_7", "X11; Linux x86_64"],
    versions: ["131.0.0.0", "130.0.0.0", "129.0.0.0", "128.0.0.0", "127.0.0.0"],
    accept:
      "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8,application/signed-exchange;v=b3;q=0.7",
    acceptLanguage: "en-US,en;q=0.9",
  },
};

/** Shared across all browser profiles (real browsers send these). */
const BASE_REQUEST_HEADERS = {
  "Accept-Encoding": "gzip, deflate, br",
  "Sec-Fetch-Dest": "document",
  "Sec-Fetch-Mode": "navigate",
  "Sec-Fetch-Site": "none",
  "Sec-Fetch-User": "?1",
} as const;

/** Default honest-bot headers (no randomization). */
const DEFAULT_HEADERS = {
  "User-Agent": "Mozilla/5.0 (compatible; DeepResearchBot/1.0; +https://github.com/timaliev/pi-deep-research)",
  Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  "Accept-Language": "en-US,en;q=0.9",
  ...BASE_REQUEST_HEADERS,
} as const;

/** Pick a random element from an array. */
function pick<T>(items: readonly T[]): T {
  return items[Math.floor(Math.random() * items.length)];
}

/**
 * Generate browser-impersonation headers from a template.
 * Randomizes OS + version on each call — like SearXNG's gen_useragent().
 */
function generateHeaders(browser: BrowserProfile): Record<string, string> {
  if (browser === "default") {
    return { ...DEFAULT_HEADERS };
  }

  const t = BROWSER_TEMPLATES[browser];
  const os = pick(t.os);
  const version = pick(t.versions);
  const ua = t.ua.replace("{os}", os).replaceAll("{version}", version);

  const headers: Record<string, string> = {
    "User-Agent": ua,
    Accept: t.accept,
    "Accept-Language": t.acceptLanguage,
    ...BASE_REQUEST_HEADERS,
  };

  // Chromium-based browsers send Client Hints
  if (browser === "chrome") {
    headers["Sec-CH-UA"] = `"Google Chrome";v="${version}", "Chromium";v="${version}", "Not_A Brand";v="24"`;
    headers["Sec-CH-UA-Platform"] = os.includes("Windows") ? '"Windows"' : os.includes("Linux") ? '"Linux"' : '"macOS"';
    headers["Sec-CH-UA-Mobile"] = "?0";
  }
  if (browser === "edge") {
    headers["Sec-CH-UA"] = `"Microsoft Edge";v="${version}", "Chromium";v="${version}", "Not_A Brand";v="24"`;
    headers["Sec-CH-UA-Platform"] = os.includes("Windows") ? '"Windows"' : os.includes("Linux") ? '"Linux"' : '"macOS"';
    headers["Sec-CH-UA-Mobile"] = "?0";
  }

  return headers;
}

/**
 * Web scraper that fetches a URL and extracts readable text.
 * Supports browser impersonation via the `browser` parameter.
 * Accepts an optional fetch function for dependency injection in tests.
 */
export class WebScraper implements Scraper {
  private readonly fetchFn: FetchFn;

  constructor(fetchFn?: FetchFn) {
    this.fetchFn = fetchFn ?? globalThis.fetch;
  }

  async scrape(url: string, browser: BrowserProfile = "default"): Promise<ScrapedPage> {
    const headers = generateHeaders(browser);
    const response = await this.fetchFn(url, { headers });

    if (!response.ok) {
      throw new Error(`Failed to fetch ${url}: ${response.status} ${response.statusText}`);
    }

    // Determine encoding: prefer Content-Type charset, fall back to meta tag detection
    const contentType = response.headers.get("Content-Type") ?? "";
    const headerCharset = /charset\s*=\s*([^\s;]+)/i.exec(contentType)?.[1];

    let html: string;
    if (headerCharset) {
      // Server specified charset — use it
      html = await response.text();
    } else {
      // No charset header — read raw bytes, detect encoding from <meta> tag
      const bodyBytes = new Uint8Array(await response.arrayBuffer());
      // Try UTF-8 first to extract meta tag
      const utf8Preview = new TextDecoder("utf-8", { fatal: false }).decode(bodyBytes.slice(0, 4096));
      const metaCharset = this.detectMetaCharset(utf8Preview);
      if (metaCharset && metaCharset !== "utf-8") {
        try {
          html = new TextDecoder(metaCharset).decode(bodyBytes);
        } catch {
          html = new TextDecoder("utf-8").decode(bodyBytes);
        }
      } else {
        html = new TextDecoder("utf-8").decode(bodyBytes);
      }
    }

    const title = this.extractTitle(html);
    const content = this.extractContent(html);

    return { url, title, content };
  }

  /** Extract charset from HTML <meta> tag. Returns undefined if not found. */
  private detectMetaCharset(html: string): string | undefined {
    const match = /<meta[^>]+charset\s*=\s*["']?([^"'\s>]+)/i.exec(html);
    return match?.[1]?.toLowerCase();
  }

  private extractTitle(html: string): string {
    const match = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
    if (!match) return "";
    return this.decodeEntities(match[1].trim());
  }

  private extractContent(html: string): string {
    // Remove non-content elements
    let text = html;

    // Remove scripts, styles, and nav/header/footer regions
    for (const tag of ["script", "style", "nav", "header", "footer", "noscript", "iframe"]) {
      text = text.replace(new RegExp(`<${tag}[^>]*>[\\s\\S]*?<\\/${tag}>`, "gi"), "");
    }

    // Remove HTML comments
    text = text.replace(/<!--[\s\S]*?-->/g, "");

    // Collapse whitespace around block elements to preserve paragraph boundaries
    text = text.replace(/<\/(p|div|article|section|li|h[1-6]|blockquote|pre|br)[^>]*>/gi, "\n");

    // Remove all remaining HTML tags
    text = text.replace(/<[^>]*>/g, "");

    // Decode entities
    text = this.decodeEntities(text);

    // Collapse whitespace: normalize newlines, trim lines, remove blank lines
    text = text
      .split("\n")
      .map((line) => line.replace(/[\t ]+/g, " ").trim())
      .filter((line) => line.length > 0)
      .join("\n");

    return text;
  }

  private decodeEntities(text: string): string {
    return text
      .replace(/&amp;/g, "&")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"')
      .replace(/&#x27;/g, "'")
      .replace(/&#39;/g, "'")
      .replace(/&nbsp;/g, " ");
  }
}
