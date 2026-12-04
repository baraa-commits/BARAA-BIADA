FROM node:22-bookworm-slim

ENV DEBIAN_FRONTEND=noninteractive
ENV NODE_ENV=production
ENV PORT=3000
ENV REMOTION_CHROME_MODE=headless-shell

WORKDIR /app

# Install all Linux shared libraries required by Chrome Headless (libglib2.0-0, nss, gbm, atk, asound2, X11/Wayland, fonts) + FFmpeg
RUN apt-get update -qq && \
    apt-get install -y --no-install-recommends \
      ca-certificates \
      fonts-liberation \
      ffmpeg \
      libasound2 \
      libatk-bridge2.0-0 \
      libatk1.0-0 \
      libatspi2.0-0 \
      libcairo2 \
      libcups2 \
      libdbus-1-3 \
      libdrm2 \
      libegl1 \
      libexpat1 \
      libffi8 \
      libgbm1 \
      libgl1 \
      libglib2.0-0 \
      libglvnd0 \
      libnspr4 \
      libnss3 \
      libnssutil3 \
      libpango-1.0-0 \
      libpcre2-8-0 \
      libsmime3 \
      libwayland-server0 \
      libx11-6 \
      libxau6 \
      libxcb-dri3-0 \
      libxcb1 \
      libxcomposite1 \
      libxdamage1 \
      libxdmcp6 \
      libxext6 \
      libxfixes3 \
      libxi6 \
      libxkbcommon0 \
      libxrandr2 \
      libxrender1 \
      libxshmfence1 \
      zlib1g \
    && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json* ./
RUN npm ci

COPY . .

# Build frontend bundle and pre-download Remotion-compatible Chrome Headless Shell
RUN npm run build && npx remotion browser ensure --chrome-mode=headless-shell

EXPOSE 3000

CMD ["npm", "start"]
