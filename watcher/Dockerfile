FROM node:20-slim

WORKDIR /app

# System deps for Playwright/Chromium
RUN apt-get update && apt-get install -y \
    wget curl ca-certificates \
    libnss3 libxss1 libasound2 libatk1.0-0 libatk-bridge2.0-0 \
    libcups2 libdrm2 libgbm1 libgtk-3-0 libxcomposite1 \
    libxdamage1 libxfixes3 libxrandr2 libxrender1 fonts-liberation \
    && rm -rf /var/lib/apt/lists/*

# Install Node deps
COPY package.json ./
RUN npm install --omit=dev

# Install Playwright Chromium
RUN npx playwright install chromium

# Copy source
COPY . .

VOLUME ["/data"]
ENV NODE_ENV=production \
    DB_PATH=/data/watcher.db

CMD ["node", "index.js"]
