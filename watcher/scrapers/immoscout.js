/**
 * ImmoScout24 scraper — uses Playwright (real browser) to bypass 401 blocks.
 */
const { chromium } = require("playwright");

let browser = null;

async function getBrowser() {
  if (!browser || !browser.isConnected()) {
    browser = await chromium.launch({
      headless: true,
      args: ["--no-sandbox", "--disable-setuid-sandbox"],
    });
  }
  return browser;
}

async function scrape(url) {
  const b = await getBrowser();
  const ctx = await b.newContext({
    userAgent:
      "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
    locale: "de-DE",
  });
  const page = await ctx.newPage();
  const listings = [];

  try {
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 30_000 });
    await page.waitForTimeout(3000);

    // Dismiss cookie consent
    for (const sel of [
      "button#usercentrics-button-accept-all",
      "button[data-testid='uc-accept-all-button']",
      "button:has-text('Alle akzeptieren')",
      "button:has-text('Zustimmen')",
    ]) {
      try {
        await page.click(sel, { timeout: 3000 });
        await page.waitForTimeout(1000);
        break;
      } catch (_) {}
    }

    // Try JSON-LD first
    const jsonLd = await page.$$eval(
      'script[type="application/ld+json"]',
      (els) =>
        els.map((el) => {
          try { return JSON.parse(el.textContent); } catch (_) { return null; }
        }).filter(Boolean)
    );

    for (const data of jsonLd) {
      const items = data["@graph"] || (Array.isArray(data) ? data : [data]);
      for (const item of items) {
        const itemUrl = item.url || "";
        const id = extractId(itemUrl);
        if (!id) continue;
        listings.push({
          id,
          url: itemUrl,
          title: item.name || item.description || `ImmoScout #${id}`,
          price: item.offers?.price ? parseFloat(item.offers.price) : null,
          size: null,
          district: item.address?.addressLocality || "Berlin",
          publishedAt: new Date().toISOString(),
          description: item.description || "",
        });
      }
    }

    // Fallback: parse listing cards
    if (listings.length === 0) {
      const cards = await page.$$("[data-id], article[class*='result'], [class*='result-list-entry']");
      for (const card of cards) {
        try {
          const id =
            (await card.getAttribute("data-id")) ||
            (await card.$eval("a[href*='/expose/']", (a) => a.href.match(/\/(\d+)/)?.[1]).catch(() => null));
          if (!id) continue;

          const linkEl = await card.$("a[href*='/expose/']");
          const href = linkEl ? await linkEl.getAttribute("href") : "";
          const fullUrl = href?.startsWith("http") ? href : `https://www.immobilienscout24.de${href}`;

          const titleEl = await card.$("h2, [data-qa='listing-title'], [class*='title']");
          const title = titleEl ? (await titleEl.innerText()).trim() : `ImmoScout #${id}`;

          const priceEl = await card.$("[data-qa='price'], [class*='price']");
          const priceText = priceEl ? (await priceEl.innerText()).trim() : "";
          const price = parsePrice(priceText);

          listings.push({
            id,
            url: fullUrl,
            title,
            price,
            size: null,
            district: "Berlin",
            publishedAt: new Date().toISOString(),
            description: "",
          });
        } catch (_) {}
      }
    }

    console.log(`[immoscout] Found ${listings.length} listings`);
  } catch (err) {
    console.error(`[immoscout] Error: ${err.message}`);
  } finally {
    await ctx.close();
  }

  return listings;
}

function extractId(url) {
  const m = (url || "").match(/\/(\d{6,})/);
  return m ? m[1] : null;
}

function parsePrice(text) {
  const m = (text || "").match(/([\d.,]+)\s*€/);
  return m ? parseFloat(m[1].replace(".", "").replace(",", ".")) : null;
}

module.exports = { scrape };
