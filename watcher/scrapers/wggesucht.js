/**
 * WG-Gesucht scraper — uses JSON-LD schema embedded in the page for reliable parsing.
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
  const seen = new Set();

  // ── Strategy 1: JSON-LD schema (most reliable) ──────────────────────────
  $('script[type="application/ld+json"]').each((_, el) => {
    try {
      const data = JSON.parse($(el).html());
      const items = data["@graph"] || (Array.isArray(data) ? data : [data]);
      for (const item of items) {
        const itemUrl = item.url || "";
        const idMatch = itemUrl.match(/\.(\d{5,})\.html/);
        if (!idMatch) continue;
        const id = idMatch[1];
        if (seen.has(id)) continue;
        seen.add(id);
        listings.push({
          id,
          url: itemUrl,
          title: item.name || item.description || `WG-Zimmer Berlin #${id}`,
          price: item.offers?.price ? parseFloat(item.offers.price) : null,
          size: null,
          district: item.address?.addressLocality || "Berlin",
          publishedAt: item.datePosted ? new Date(item.datePosted).toISOString() : new Date().toISOString(),
          description: item.description || "",
        });
      }
    } catch (_) {}
  });

  // ── Strategy 2: HTML cards with data-id ─────────────────────────────────
  $('[data-id]').each((_, el) => {
    const card = $(el);
    const id = card.attr("data-id");
    if (!id || seen.has(id)) return;

    // Find the listing link
    const link = card.find(`a[href*="${id}"]`).first();
    const href = link.attr("href") || "";
    if (!href) return;

    const fullUrl = href.startsWith("http") ? href : `https://www.wg-gesucht.de${href}`;

    // Title from heading or link text
    const titleEl = card.find("h3, .headline-list-view, .truncate_title, .list-details-panel-title").first();
    const title = titleEl.text().trim() || link.attr("title") || `WG-Zimmer Berlin #${id}`;

    // Price
    const priceText = card.find(".col-xs-3.text-right, .detail-size-price-desc, [class*='price']").first().text();
    const price = parsePrice(priceText);

    // Size
    const sizeText = card.find("[class*='detail-size'], .list-details-size, .col-xs-3").first().text();
    const size = parseSize(sizeText);

    // District
    const addrText = card.find(".list-details-panel-address, .col-xs-11 .truncate, .card_image_header").first().text().trim();

    seen.add(id);
    listings.push({
      id,
      url: fullUrl,
      title,
      price,
      size,
      district: addrText || "Berlin",
      publishedAt: new Date().toISOString(),
      description: "",
    });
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
