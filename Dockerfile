# Stage 1: Build React frontend
FROM node:24-alpine AS client-builder
WORKDIR /app/client
COPY client/package*.json ./
RUN npm ci
COPY client/ ./
RUN npm run build

# Stage 2: Production server
FROM node:24-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=3001
ENV DB_PATH=/app/data/helpdesk.db
ENV UPLOAD_DIR=/app/uploads

COPY server/package*.json ./server/
RUN npm --prefix server ci --omit=dev

COPY server/src ./server/src
COPY --from=client-builder /app/client/dist ./client/dist

RUN mkdir -p /app/data /app/uploads && chown -R node:node /app
USER node

EXPOSE 3001
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3001/api/health || exit 1

CMD ["node", "server/src/index.js"]
