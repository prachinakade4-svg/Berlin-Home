/**
 * Immonet.de scraper
 */
const axios = require("axios");
const cheerio = require("cheerio");

const HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
  "Accept-Language": "de-DE,de;q=0.9",
  Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  Referer: "https://www.immonet.de/",
};

async function scrape(url) {
  const resp = await axios.get(url, { headers: HEADERS, timeout: 15_000 });
  const $ = cheerio.load(resp.data);
  const listings = [];

  // Immonet listing cards
  $("[id^='selObject'], .product-list-item, article[class*='offer']").each((_, el) => {
    const card = $(el);

    // ID from element id or link
    let id = card.attr("id")?.replace("selObject", "");
    const linkEl = card.find("a[href*='/angebot/'], a[href*='/expose/']").first();
    const href = linkEl.attr("href") || "";

    if (!id) {
      const m = href.match(/\/(\d{6,})/);
      id = m ? m[1] : null;
    }
    if (!id) return;

    const fullUrl = href.startsWith("http") ? href : `https://www.immonet.de${href}`;
    const title = card.find("h2, .product-title, [class*='title']").first().text().replace(/\s+/g, " ").trim();
    const priceText = card.find("[class*='price'], .product-price").first().text().trim();
    const price = parsePrice(priceText);
    const sizeText = card.find("[class*='area'], [class*='size']").first().text().trim();
    const size = parseSize(sizeText);

    if (id) {
      listings.push({
        id,
        url: fullUrl,
        title: title || `Immonet #${id}`,
        price,
        size,
        district: "Berlin",
        publishedAt: new Date().toISOString(),
        description: "",
      });
    }
  });

  return listings;
}

function parsePrice(text) {
  const m = (text || "").match(/([\d.,]+)\s*€/);
  return m ? parseFloat(m[1].replace(".", "").replace(",", ".")) : null;
}

function parseSize(text) {
  const m = (text || "").match(/(\d+)\s*m²/);
  return m ? parseInt(m[1]) : null;
}

module.exports = { scrape };
