# Pin versi Node LTS secara eksplisit (T3)
FROM node:22.12-alpine

WORKDIR /app

# Install dependency dengan lockfile jika tersedia (R2)
COPY package.json package-lock.json* ./
RUN if [ -f package-lock.json ]; then npm ci --omit=dev; else npm install --omit=dev; fi \
    && npm cache clean --force

COPY server.js ./
COPY public ./public

# Jalankan container sebagai non-root user 'node' (R1)
RUN chown -R node:node /app
USER node

EXPOSE 3000

CMD ["npm", "start"]
