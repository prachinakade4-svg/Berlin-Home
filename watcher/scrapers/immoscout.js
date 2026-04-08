/**
 * ImmoScout24 scraper
 * ImmoScout serves a JSON payload inside a <script id="is24-search-results-expose"> tag
 * or as a __PRELOADED_STATE__ object. We extract from there.
 */
const axios = require("axios");
const cheerio = require("cheerio");

const HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
  "Accept-Language": "de-DE,de;q=0.9",
  Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  Referer: "https://www.immoscout24.de/",
};

async function scrape(url) {
  const resp = await axios.get(url, { headers: HEADERS, timeout: 15_000 });
  const $ = cheerio.load(resp.data);
  const listings = [];

  // Try JSON embedded in page script
  const scriptContent = $('script[type="application/ld+json"]').first().html();
  if (scriptContent) {
    try {
      const data = JSON.parse(scriptContent);
      const items = data["@graph"] || (Array.isArray(data) ? data : []);
      for (const item of items) {
        if (item["@type"] === "Residence" || item.url) {
          const id = extractIdFromUrl(item.url || "");
          if (id) {
            listings.push({
              id,
              url: item.url,
              title: item.name || item.description || "",
              price: item.offers?.price || null,
              size: null,
              district: item.address?.addressLocality || "",
              publishedAt: new Date().toISOString(),
              description: item.description || "",
            });
          }
        }
      }
      if (listings.length) return listings;
    } catch (_) {}
  }

  // Fallback: parse HTML cards
  $('[data-item="result"], [class*="result-list-entry"]').each((_, el) => {
    const card = $(el);
    const id =
      card.attr("data-id") ||
      card.find("a[href*='/expose/']").first().attr("href")?.match(/\/(\d+)/)?.[1];
    if (!id) return;

    const href = card.find("a[href*='/expose/']").first().attr("href") || "";
    const fullUrl = href.startsWith("http")
      ? href
      : `https://www.immoscout24.de${href}`;
    const title = card.find("h2, [class*='listing-description'], [data-qa='listing-title']").first().text().trim();
    const priceText = card.find("[class*='price'], [data-qa='price']").first().text().trim();
    const price = parsePrice(priceText);
    const sizeText = card.find("[class*='size'], [data-qa='area']").first().text().trim();
    const size = parseSize(sizeText);
    const district = card.find("[class*='address'], [data-qa='address']").first().text().trim();

    listings.push({ id, url: fullUrl, title, price, size, district, publishedAt: new Date().toISOString(), description: "" });
  });

  return listings;
}

function extractIdFromUrl(url) {
  const m = url.match(/\/(\d{6,})/);
  return m ? m[1] : null;
}

function parsePrice(text) {
  const m = text.match(/(\d[\d.,]*)\s*€/);
  return m ? parseFloat(m[1].replace(".", "").replace(",", ".")) : null;
}

function parseSize(text) {
  const m = text.match(/(\d+)\s*m²/);
  return m ? parseInt(m[1]) : null;
}

module.exports = { scrape };
