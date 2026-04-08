/**
 * WG-Gesucht scraper
 * Parses the public search results page (no login required for listing discovery).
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

  // WG-Gesucht renders listing cards with class "wgg_card" or inside list items
  $(".wgg_card, .offer_list_item").each((_, el) => {
    const card = $(el);

    // Extract listing ID from data attribute or link href
    const link = card.find("a[href*='/wg-zimmer'], a[href*='/1-zimmer'], a[href*='/zimmer-'], a[href*='/wohnungen-']").first();
    const href = link.attr("href") || "";
    const idMatch = href.match(/\.(\d+)\.html/);
    if (!idMatch) return;

    const id = idMatch[1];
    const fullUrl = href.startsWith("http") ? href : `https://www.wg-gesucht.de${href}`;

    const title = card.find(".headline-list-view, h3, .list-details-panel-title").first().text().trim();
    const priceText = card.find(".col-xs-3, .detail-size-price-desc, [class*='price']").first().text().trim();
    const price = parsePrice(priceText);
    const sizeText = card.find("[class*='detail-size'], .list-details-size").first().text().trim();
    const size = parseSize(sizeText);
    const district = card.find(".list-details-panel-address, .col-xs-11 .list-unstyled li").first().text().trim();

    // Published date — WG-Gesucht shows relative times like "vor 5 Min."
    const dateText = card.find(".col-xs-1, [class*='date'], .noprint").last().text().trim();
    const publishedAt = parseRelativeDate(dateText);

    if (id) {
      listings.push({ id, url: fullUrl, title, price, size, district, publishedAt, description: "" });
    }
  });

  return listings;
}

function parsePrice(text) {
  const m = text.match(/(\d[\d.,]*)\s*€/);
  return m ? parseFloat(m[1].replace(",", ".")) : null;
}

function parseSize(text) {
  const m = text.match(/(\d+)\s*m²/);
  return m ? parseInt(m[1]) : null;
}

function parseRelativeDate(text) {
  const now = Date.now();
  if (/vor\s+(\d+)\s+Min/i.test(text)) {
    const mins = parseInt(text.match(/(\d+)/)[1]);
    return new Date(now - mins * 60_000).toISOString();
  }
  if (/vor\s+(\d+)\s+Std/i.test(text)) {
    const hrs = parseInt(text.match(/(\d+)/)[1]);
    return new Date(now - hrs * 3_600_000).toISOString();
  }
  if (/heute/i.test(text)) return new Date(now).toISOString();
  // Fallback — treat as fresh so it's not skipped
  return new Date(now).toISOString();
}

module.exports = { scrape };
