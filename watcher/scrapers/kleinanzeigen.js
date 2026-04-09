/**
 * Kleinanzeigen.de scraper using Playwright (real browser).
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
    await page.waitForTimeout(2000);

    // Accept cookies
    for (const sel of ["button#gdpr-banner-accept", "button:has-text('Akzeptieren')", "button:has-text('OK')"]) {
      try { await page.click(sel, { timeout: 2000 }); break; } catch (_) {}
    }

    // Extract listing data from page
    const items = await page.$$eval("article[data-adid]", (cards) =>
      cards.map((card) => {
        const id = card.getAttribute("data-adid");
        const link = card.querySelector("a[href*='/s-anzeige/']");
        const href = link ? link.href : "";
        const title = (card.querySelector("h2, .text-module-begin a") || {}).innerText || "";
        const priceEl = card.querySelector("[class*='price']");
        const price = priceEl ? priceEl.innerText.trim() : "";
        const locEl = card.querySelector("[class*='location'], .aditem-main--top--left");
        const location = locEl ? locEl.innerText.trim() : "";
        return { id, url: href, title: title.trim(), price, location };
      })
    );

    for (const item of items) {
      if (!item.id || !item.title) continue;
      const priceMatch = (item.price || "").match(/([\d.,]+)\s*€/);
      listings.push({
        id: item.id,
        url: item.url,
        title: item.title.replace(/\s+/g, " "),
        price: priceMatch ? parseFloat(priceMatch[1].replace(".", "").replace(",", ".")) : null,
        size: null,
        district: item.location,
        publishedAt: new Date().toISOString(),
        description: "",
      });
    }

    console.log(`[kleinanzeigen] Found ${listings.length} listings`);
  } catch (err) {
    console.error(`[kleinanzeigen] Error: ${err.message}`);
  } finally {
    await ctx.close();
  }
  return listings;
}

module.exports = { scrape };
