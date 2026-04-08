FROM node:20-alpine

WORKDIR /app

# Install dependencies first (layer cache)
COPY package.json ./
RUN npm install --omit=dev

# Copy source
COPY . .

# SQLite data volume
VOLUME ["/data"]

ENV NODE_ENV=production \
    DB_PATH=/data/watcher.db

CMD ["node", "index.js"]
