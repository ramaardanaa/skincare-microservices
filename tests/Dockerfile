FROM node:22-alpine
WORKDIR /app
COPY services/package.json services/package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund
COPY tests/integration.js ./
CMD ["node", "integration.js"]
