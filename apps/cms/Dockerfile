FROM node:20-alpine AS base

FROM base AS deps
RUN apk add --no-cache libc6-compat
WORKDIR /app

COPY package*.json ./
RUN npm install --legacy-peer-deps

FROM base AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN mkdir -p /app/public

ENV NEXT_TELEMETRY_DISABLED=1
ENV NODE_ENV=production
ENV PAYLOAD_SECRET="KALA_CMS_TEMPORARY_BUILD_SECRET_2026"

RUN npm run generate:importmap
# `npm run build` memicu prebuild workspace automation yang tidak disalin ke
# image CMS. Panggil Next langsung; automation tetap dibangun di host/CI.
RUN npx next build

FROM base AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=3000
ENV HOSTNAME="0.0.0.0"

RUN addgroup --system --gid 1001 nodejs
RUN adduser --system --uid 1001 nextjs

RUN mkdir -p /app/public/media && chown -R nextjs:nodejs /app/public

COPY --from=builder /app/public ./public
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static

# Jangan pernah membawa file .env (berisi PAYLOAD_SECRET, API key, DB password)
# ke image final. Runtime memakai `env_file: .env` dari docker compose.
RUN rm -f /app/.env /app/.env.*

USER nextjs

EXPOSE 3000

CMD ["node", "server.js"]
