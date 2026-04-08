/**
 * Kleinanzeigen.de scraper (formerly eBay Kleinanzeigen)
 */
const axios = require("axios");
const cheerio = require("cheerio");

const HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
  "Accept-Language": "de-DE,de;q=0.9",
  Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
};

async function scrape(url) {
  const resp = await axios.get(url, { headers: HEADERS, timeout: 15_000 });
  const $ = cheerio.load(resp.data);
  const listings = [];

  // Kleinanzeigen uses article elements with data-adid
  $("article[data-adid], li[data-adid]").each((_, el) => {
    const card = $(el);
    const id = card.attr("data-adid");
    if (!id) return;

    const linkEl = card.find("a[href*='/s-anzeige/']").first();
    const href = linkEl.attr("href") || "";
    const fullUrl = href.startsWith("http") ? href : `https://www.kleinanzeigen.de${href}`;

    const title = card.find(".cardbox-header h2, .text-module-begin, [class*='aditem-main--top']").first().text().trim();
    const priceText = card.find(".aditem-main--middle--price, [class*='price']").first().text().trim();
    const price = parsePrice(priceText);
    const district = card.find(".aditem-main--top--left, [class*='location']").first().text().trim();

    // Date text — Kleinanzeigen shows "Heute, 14:32" or "Gestern" etc.
    const dateText = card.find(".aditem-main--top--right, [class*='date']").last().text().trim();
    const publishedAt = parseKleinanzeigenDate(dateText);

    listings.push({ id, url: fullUrl, title, price, size: null, district, publishedAt, description: "" });
  });

  return listings;
}

function parsePrice(text) {
  const m = text.match(/(\d[\d.,]*)\s*€/);
  return m ? parseFloat(m[1].replace(".", "").replace(",", ".")) : null;
}

function parseKleinanzeigenDate(text) {
  const now = Date.now();
  if (/Heute/i.test(text)) {
    const timeMatch = text.match(/(\d{2}):(\d{2})/);
    if (timeMatch) {
      const d = new Date();
      d.setHours(parseInt(timeMatch[1]), parseInt(timeMatch[2]), 0, 0);
      return d.toISOString();
    }
    return new Date(now).toISOString();
  }
  if (/Gestern/i.test(text)) {
    return new Date(now - 86_400_000).toISOString();
  }
  // Older — treat as potentially stale
  return new Date(now - 2 * 86_400_000).toISOString();
}

module.exports = { scrape };
