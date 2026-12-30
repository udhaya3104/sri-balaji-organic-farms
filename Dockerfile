# API: Node.js + Express on PostgreSQL (api-saibalaji.socialmm.in).
FROM node:24-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run typecheck && npm run lint

FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production PORT=3000 HOST=0.0.0.0 DEMO_MODE=false API_ONLY=true COOKIE_SECURE=true
COPY package*.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=build /app/server.js ./server.js
COPY --from=build /app/backend ./backend
COPY --from=build /app/public/print.js /app/public/receipt-logo.png ./public/
COPY --from=build /app/src/app/stock-model.ts /app/src/app/stock-sheet.ts /app/src/app/dashboard-model.ts /app/src/app/purchase-model.ts /app/src/app/types.ts ./src/app/
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD wget -qO- http://127.0.0.1:3000/health || exit 1
CMD ["node", "server.js"]
