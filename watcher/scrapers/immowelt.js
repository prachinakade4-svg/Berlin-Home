/**
 * Immowelt scraper
 */
const axios = require("axios");
const cheerio = require("cheerio");

const HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
  "Accept-Language": "de-DE,de;q=0.9",
  Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  Referer: "https://www.immowelt.de/",
};

async function scrape(url) {
  const resp = await axios.get(url, { headers: HEADERS, timeout: 15_000 });
  const $ = cheerio.load(resp.data);
  const listings = [];

  // Immowelt uses article or div cards, expose IDs in data-id or href
  $("article[data-id], div[data-id], [class*='EstateItem']").each((_, el) => {
    const card = $(el);
    let id = card.attr("data-id");

    const linkEl = card.find("a[href*='/expose/']").first();
    const href = linkEl.attr("href") || "";

    if (!id) {
      const m = href.match(/expose\/([A-Z0-9]+)/i);
      id = m ? m[1] : null;
    }
    if (!id) return;

    const fullUrl = href.startsWith("http") ? href : `https://www.immowelt.de${href}`;
    const title = card.find("h2, [class*='title'], [class*='Title']").first().text().trim();
    const priceText = card.find("[class*='price'], [class*='Price']").first().text().trim();
    const price = parsePrice(priceText);
    const sizeText = card.find("[class*='area'], [class*='Area'], [class*='size']").first().text().trim();
    const size = parseSize(sizeText);
    const district = card.find("[class*='address'], [class*='Address'], [class*='location']").first().text().trim();

    listings.push({
      id,
      url: fullUrl,
      title,
      price,
      size,
      district,
      publishedAt: new Date().toISOString(),
      description: "",
    });
  });

  return listings;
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
