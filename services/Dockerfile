# Dipakai semua service; SERVICE menentukan folder mana yang dijalankan.
FROM node:22-alpine
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund
COPY common.js ./
ARG SERVICE
COPY ${SERVICE} ./${SERVICE}
ENV SERVICE=${SERVICE}
USER node
HEALTHCHECK --interval=5s --timeout=3s --start-period=20s CMD wget -qO- http://127.0.0.1:3000/health || exit 1
CMD ["sh", "-c", "exec node $SERVICE/index.js"]
