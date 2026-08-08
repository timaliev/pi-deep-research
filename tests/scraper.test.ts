import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ScrapedPage } from "../extension/scraper.js";
import { WebScraper } from "../extension/scraper.js";

const MOCK_HTML = `<!DOCTYPE html>
<html lang="en">
<head>
  <title>State Machine Pattern in TypeScript - Refactoring.Guru</title>
  <meta name="description" content="Learn the State design pattern">
  <style>body { font: 16px sans-serif; }</style>
  <script>console.log("tracking");</script>
</head>
<body>
  <header>
    <nav><a href="/">Home</a> | <a href="/patterns">Patterns</a></nav>
  </header>
  <article>
    <h1>State Machine Pattern</h1>
    <p>The <strong>State</strong> pattern allows an object to alter its behavior when its internal state changes.</p>
    <p>In TypeScript, this is commonly implemented with a <code>State</code> interface and concrete state classes.</p>
    <pre><code>interface State {
  handle(context: Context): void;
}</code></pre>
    <blockquote>
      <p>"The State pattern is a behavioral design pattern." — Gang of Four</p>
    </blockquote>
  </article>
  <footer>&copy; 2024 Refactoring.Guru</footer>
</body>
</html>`;

function mockFetch(html: string, onInit?: (init: RequestInit) => void) {
  return async (_input: RequestInfo | URL, init?: RequestInit) => {
    if (onInit && init) onInit(init);
    return new Response(html, {
      status: 200,
      headers: { "Content-Type": "text/html; charset=utf-8" },
    });
  };
}

describe("Scraper", () => {
  describe("WebScraper", () => {
    it("extracts title from <title> tag", async () => {
      const scraper = new WebScraper(mockFetch(MOCK_HTML));
      const page = await scraper.scrape("https://refactoring.guru/state");

      assert.ok(page.title.includes("State Machine Pattern"));
      assert.ok(page.title.includes("TypeScript"));
      assert.ok(!page.title.includes("<"), "title should not contain HTML tags");
    });

    it("extracts readable text content", async () => {
      const scraper = new WebScraper(mockFetch(MOCK_HTML));
      const page = await scraper.scrape("https://refactoring.guru/state");

      // Should contain article text
      assert.ok(page.content.includes("State pattern allows an object"), "should contain article paragraph text");
      assert.ok(page.content.includes("Gang of Four"), "should contain blockquote text");
    });

    it("strips HTML tags from content", async () => {
      const scraper = new WebScraper(mockFetch(MOCK_HTML));
      const page = await scraper.scrape("https://refactoring.guru/state");

      assert.ok(!page.content.includes("<style>"), "should not contain style tag");
      assert.ok(!page.content.includes("<script>"), "should not contain script tag");
      assert.ok(!page.content.includes("<nav>"), "should not contain nav markup");
      assert.ok(!page.content.includes("<code>"), "should not contain code tags");
      assert.ok(!page.content.includes("<h1>"), "should not contain heading tags");
    });

    it("returns URL in result", async () => {
      const scraper = new WebScraper(mockFetch(MOCK_HTML));
      const page = await scraper.scrape("https://refactoring.guru/state");

      assert.equal(page.url, "https://refactoring.guru/state");
    });

    it("handles pages without <title>", async () => {
      const noTitle = "<html><body><p>Just text.</p></body></html>";
      const scraper = new WebScraper(mockFetch(noTitle));
      const page = await scraper.scrape("https://example.com");

      assert.equal(page.title, ""); // graceful fallback
      assert.ok(page.content.includes("Just text."));
    });

    it("throws on fetch error", async () => {
      const errorFetch = async () => {
        throw new Error("Network error");
      };
      const scraper = new WebScraper(errorFetch);

      await assert.rejects(
        () => scraper.scrape("https://example.com"),
        /Network error/,
        "should propagate fetch errors",
      );
    });

    it("throws on non-200 status", async () => {
      const notFound = async () => new Response("Not Found", { status: 404 });
      const scraper = new WebScraper(notFound);

      await assert.rejects(() => scraper.scrape("https://example.com/missing"), /404/, "should throw on 404");
    });

    // ── browser impersonation ──────────────────────────────

    it("sends honest bot UA with default profile", async () => {
      let capturedHeaders: Record<string, string> = {};
      const scraper = new WebScraper(
        mockFetch(MOCK_HTML, (init) => {
          capturedHeaders = init.headers as Record<string, string>;
        }),
      );
      await scraper.scrape("https://example.com");

      assert.ok(
        capturedHeaders["User-Agent"]?.includes("DeepResearchBot"),
        `expected bot UA, got: ${capturedHeaders["User-Agent"]}`,
      );
    });

    it("randomizes UA on repeated calls with same browser profile", async () => {
      const uas: string[] = [];
      const scraper = new WebScraper(
        mockFetch(MOCK_HTML, (init) => {
          uas.push((init.headers as Record<string, string>)["User-Agent"]);
        }),
      );

      await scraper.scrape("https://example.com", "chrome");
      await scraper.scrape("https://example.com", "chrome");
      await scraper.scrape("https://example.com", "chrome");

      const unique = new Set(uas);
      assert.ok(
        unique.size >= 2,
        `expected ≥2 unique UAs from 3 calls, got ${unique.size}: ${[...unique].join(" | ")}`,
      );
    });

    it("chrome sends Sec-CH-UA with Google Chrome brand", async () => {
      let headers: Record<string, string> = {};
      const scraper = new WebScraper(
        mockFetch(MOCK_HTML, (init) => {
          headers = init.headers as Record<string, string>;
        }),
      );
      await scraper.scrape("https://example.com", "chrome");

      assert.ok(
        headers["Sec-CH-UA"]?.includes('"Google Chrome"'),
        `expected Sec-CH-UA with Google Chrome, got: ${headers["Sec-CH-UA"]}`,
      );
      assert.ok(
        headers["Sec-CH-UA-Platform"] !== undefined,
        "expected Sec-CH-UA-Platform header",
      );
      assert.equal(headers["Sec-CH-UA-Mobile"], "?0");
    });

    it("edge sends Sec-CH-UA with Microsoft Edge brand", async () => {
      let headers: Record<string, string> = {};
      const scraper = new WebScraper(
        mockFetch(MOCK_HTML, (init) => {
          headers = init.headers as Record<string, string>;
        }),
      );
      await scraper.scrape("https://example.com", "edge");

      assert.ok(
        headers["Sec-CH-UA"]?.includes('"Microsoft Edge"'),
        `expected Sec-CH-UA with Microsoft Edge, got: ${headers["Sec-CH-UA"]}`,
      );
    });

    it("firefox does not send Sec-CH-UA", async () => {
      let headers: Record<string, string> = {};
      const scraper = new WebScraper(
        mockFetch(MOCK_HTML, (init) => {
          headers = init.headers as Record<string, string>;
        }),
      );
      await scraper.scrape("https://example.com", "firefox");

      assert.equal(headers["Sec-CH-UA"], undefined, "firefox should not send Sec-CH-UA");
      assert.equal(headers["Sec-CH-UA-Platform"], undefined, "firefox should not send Sec-CH-UA-Platform");
    });

    it("safari does not send Sec-CH-UA", async () => {
      let headers: Record<string, string> = {};
      const scraper = new WebScraper(
        mockFetch(MOCK_HTML, (init) => {
          headers = init.headers as Record<string, string>;
        }),
      );
      await scraper.scrape("https://example.com", "safari");

      assert.equal(headers["Sec-CH-UA"], undefined, "safari should not send Sec-CH-UA");
    });

    it("all browser profiles produce valid Mozilla UA", async () => {
      const profiles = ["default", "chrome", "firefox", "safari", "edge"] as const;

      for (const profile of profiles) {
        let ua = "";
        const scraper = new WebScraper(
          mockFetch(MOCK_HTML, (init) => {
            ua = (init.headers as Record<string, string>)["User-Agent"];
          }),
        );
        await scraper.scrape("https://example.com", profile);

        assert.ok(
          ua.startsWith("Mozilla/5.0"),
          `profile "${profile}" UA should start with Mozilla/5.0, got: ${ua}`,
        );
      }
    });

    it("all browser profiles send Sec-Fetch navigation headers", async () => {
      const profiles = ["default", "chrome", "firefox", "safari", "edge"] as const;

      for (const profile of profiles) {
        let headers: Record<string, string> = {};
        const scraper = new WebScraper(
          mockFetch(MOCK_HTML, (init) => {
            headers = init.headers as Record<string, string>;
          }),
        );
        await scraper.scrape("https://example.com", profile);

        assert.equal(headers["Sec-Fetch-Dest"], "document", `${profile}: Sec-Fetch-Dest`);
        assert.equal(headers["Sec-Fetch-Mode"], "navigate", `${profile}: Sec-Fetch-Mode`);
        assert.equal(headers["Sec-Fetch-Site"], "none", `${profile}: Sec-Fetch-Site`);
        assert.equal(headers["Sec-Fetch-User"], "?1", `${profile}: Sec-Fetch-User`);
      }
    });

    it("decodes windows-1251 Cyrillic when charset only in meta tag", async () => {
      // Real windows-1251 encoded HTML (Cyrillic: Тест = test, Привет мир = hello world)
      // Build windows-1251 byte sequence manually
      const html1251 = Buffer.from([
        0x3c,
        0x21,
        0x44,
        0x4f,
        0x43,
        0x54,
        0x59,
        0x50,
        0x45,
        0x20, // <!DOCTYPE
        0x68,
        0x74,
        0x6d,
        0x6c,
        0x3e,
        0x3c,
        0x68,
        0x74,
        0x6d,
        0x6c, // html><html
        0x3e,
        0x3c,
        0x68,
        0x65,
        0x61,
        0x64,
        0x3e, // ><head>
        0x3c,
        0x6d,
        0x65,
        0x74,
        0x61,
        0x20,
        0x63,
        0x68,
        0x61,
        0x72,
        0x73,
        0x65,
        0x74,
        0x3d,
        0x22,
        0x77,
        0x69,
        0x6e,
        0x64,
        0x6f,
        0x77,
        0x73,
        0x2d,
        0x31,
        0x32,
        0x35,
        0x31,
        0x22,
        0x3e, // <meta charset="windows-1251">
        0x3c,
        0x74,
        0x69,
        0x74,
        0x6c,
        0x65,
        0x3e, // <title>
        0xd2,
        0xe5,
        0xf1,
        0xf2, // Тест (windows-1251)
        0x3c,
        0x2f,
        0x74,
        0x69,
        0x74,
        0x6c,
        0x65,
        0x3e, // </title>
        0x3c,
        0x2f,
        0x68,
        0x65,
        0x61,
        0x64,
        0x3e,
        0x3c,
        0x62,
        0x6f,
        0x64,
        0x79,
        0x3e, // </head><body>
        0xcf,
        0xf0,
        0xe8,
        0xe2,
        0xe5,
        0xf2,
        0x20,
        0xec,
        0xe8,
        0xf0, // Привет мир (windows-1251)
        0x3c,
        0x2f,
        0x62,
        0x6f,
        0x64,
        0x79,
        0x3e,
        0x3c,
        0x2f,
        0x68,
        0x74,
        0x6d,
        0x6c,
        0x3e, // </body></html>
      ]);

      const fetchFn = async () =>
        new Response(new Uint8Array(html1251), {
          status: 200,
          headers: { "Content-Type": "text/html" }, // no charset — bytes are windows-1251 but server doesn't say
        });

      const scraper = new WebScraper(fetchFn);
      const page = await scraper.scrape("https://example.com/cyrillic");

      assert.equal(page.title, "Тест", `title must decode, got: ${page.title}`);
      assert.ok(
        page.content.includes("Привет мир"),
        `content must contain decoded Cyrillic, got: ${page.content.slice(0, 80)}`,
      );
    });
  });
});

function assertScrapedPageShape(page: ScrapedPage): void {
  assert.equal(typeof page.url, "string");
  assert.equal(typeof page.title, "string");
  assert.equal(typeof page.content, "string");
}
