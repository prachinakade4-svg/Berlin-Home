/**
 * Immowelt scraper using Playwright.
 */
const { chromium } = require("playwright");

let browser = null;

async function getBrowser() {
  if (!browser || !browser.isConnected()) {
    browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
  }
  return browser;
}

async function scrape(url) {
  const b = await getBrowser();
  const ctx = await b.newContext({
    userAgent: "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
    locale: "de-DE",
  });
  const page = await ctx.newPage();
  const listings = [];

  try {
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 30_000 });
    await page.waitForTimeout(3000);

    // Accept cookies
    for (const sel of ["button:has-text('Alle akzeptieren')", "button:has-text('Zustimmen')", "#consentAcceptAll"]) {
      try { await page.click(sel, { timeout: 2000 }); break; } catch (_) {}
    }
    await page.waitForTimeout(1000);

    // Try __NEXT_DATA__ JSON
    const nextDataText = await page.$eval("script#__NEXT_DATA__", (el) => el.textContent).catch(() => null);
    if (nextDataText) {
      try {
        const parsed = JSON.parse(nextDataText);
        const results =
          parsed?.props?.pageProps?.searchResult?.estates ||
          parsed?.props?.pageProps?.listings ||
          [];
        for (const item of results) {
          const id = String(item.id || item.estateId || "");
          if (!id) continue;
          const href = item.url || `/expose/${id}`;
          listings.push({
            id,
            url: href.startsWith("http") ? href : `https://www.immowelt.de${href}`,
            title: item.title || item.headline || `Immowelt #${id}`,
            price: item.prices?.rent?.value || item.price || null,
            size: item.areas?.living?.value || null,
            district: item.address?.city || "Berlin",
            publishedAt: new Date().toISOString(),
            description: "",
          });
        }
      } catch (_) {}
    }

    // Fallback: scrape DOM cards
    if (listings.length === 0) {
      const items = await page.$$eval(
        "[data-testid='estate-item'], [class*='EstateItem'], article",
        (cards) =>
          cards.map((card) => {
            const link = card.querySelector("a[href*='/expose/']");
            const href = link ? link.href : "";
            const id = href.match(/expose\/([^/?]+)/)?.[1] || "";
            const title = card.querySelector("h2, [class*='title']")?.innerText?.trim() || "";
            const price = card.querySelector("[class*='price']")?.innerText?.trim() || "";
            return { id, url: href, title, price };
          })
      );
      for (const item of items) {
        if (!item.id) continue;
        const priceMatch = (item.price || "").match(/([\d.,]+)\s*€/);
        listings.push({
          id: item.id,
          url: item.url,
          title: item.title,
          price: priceMatch ? parseFloat(priceMatch[1].replace(".", "").replace(",", ".")) : null,
          size: null,
          district: "Berlin",
          publishedAt: new Date().toISOString(),
          description: "",
        });
      }
    }

    console.log(`[immowelt] Found ${listings.length} listings`);
  } catch (err) {
    console.error(`[immowelt] Error: ${err.message}`);
  } finally {
    await ctx.close();
  }
  return listings;
}

module.exports = { scrape };
