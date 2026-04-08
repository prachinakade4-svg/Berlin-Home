FROM python:3.11-slim

WORKDIR /app

# System deps for Playwright/Chromium
RUN apt-get update && apt-get install -y \
    wget curl gnupg ca-certificates \
    libnss3 libxss1 libasound2 libatk1.0-0 libatk-bridge2.0-0 \
    libcups2 libdrm2 libgbm1 libgtk-3-0 libxcomposite1 \
    libxdamage1 libxfixes3 libxrandr2 libxrender1 fonts-liberation \
    && rm -rf /var/lib/apt/lists/*

# Python deps
COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt

# Install Playwright Chromium
RUN playwright install chromium

# Copy source
COPY . .

# Message templates mounted from host / volume
VOLUME ["/data", "/messages"]

ENV PYTHONUNBUFFERED=1 \
    DB_PATH=/data/seen.db

ENTRYPOINT ["python", "main.py"]
CMD []
