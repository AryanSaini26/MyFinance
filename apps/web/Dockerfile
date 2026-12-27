FROM node:24-bookworm-slim AS dependencies
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY package*.json ./
COPY apps/web/package.json ./apps/web/package.json
RUN npm ci

# Compose runs this short-lived target before starting sync and web.
# Keep tsx, the migration source and SQL out of the web runtime.
FROM dependencies AS migrate
COPY scripts/migrate.ts ./scripts/migrate.ts
COPY apps/web/src/lib/db.ts ./apps/web/src/lib/db.ts
COPY database/migrations ./database/migrations
USER node
CMD ["npm", "run", "db:migrate"]

FROM dependencies AS builder
COPY apps/web ./apps/web
COPY hosted/lib/execution.ts ./hosted/lib/execution.ts
COPY packages ./packages
COPY verification/practice/public/myfinance ./verification/practice/public/myfinance
RUN npm run build && test -s apps/web/.next/standalone/apps/web/server.js

FROM node:24-bookworm-slim AS runner
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0
COPY --from=builder --chown=node:node /app/apps/web/.next/standalone ./
COPY --from=builder --chown=node:node /app/apps/web/.next/static ./apps/web/.next/static
COPY --from=builder --chown=node:node /app/apps/web/public ./apps/web/public
USER node
EXPOSE 3000
CMD ["node", "apps/web/server.js"]
