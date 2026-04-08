const axios = require("axios");

const BASE = "https://api.telegram.org";

async function sendTelegram(text) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = process.env.TELEGRAM_CHAT_ID;

  if (!token || !chatId) {
    console.warn("[telegram] Missing TELEGRAM_BOT_TOKEN or TELEGRAM_CHAT_ID");
    return;
  }

  try {
    await axios.post(`${BASE}/bot${token}/sendMessage`, {
      chat_id: chatId,
      text,
      parse_mode: "Markdown",
      disable_web_page_preview: false,
    });
  } catch (err) {
    const detail = err.response?.data?.description || err.message;
    console.error(`[telegram] Send failed: ${detail}`);
  }
}

module.exports = { sendTelegram };
