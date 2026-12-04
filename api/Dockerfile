FROM node:20-alpine AS base
WORKDIR /app
COPY package*.json ./
COPY prisma ./prisma

FROM base AS dev
RUN npm install
COPY . .
RUN npx prisma generate
CMD ["npm", "run", "start:dev"]

FROM base AS build
RUN npm ci
COPY . .
RUN npx prisma generate
# The TypeScript build needs ~450 MB of V8 heap. Node's default heap limit scales with the
# machine's RAM, and on the small production server it sits right about there, so the build
# died with "JavaScript heap out of memory" once the codebase grew a little. A fixed limit
# makes it independent of the host (it's a ceiling, not a reservation).
RUN NODE_OPTIONS=--max-old-space-size=1536 npm run build

FROM node:20-alpine AS prod
WORKDIR /app
ENV NODE_ENV=production
COPY package*.json ./
# tsconfig.json is needed by `prisma db seed` (ts-node prisma/seed.ts): without it
# ts-node resolves seed.ts through Node's ESM loader and fails with ERR_UNKNOWN_FILE_EXTENSION.
COPY tsconfig.json ./
COPY prisma ./prisma
RUN npm ci --omit=dev
RUN npx prisma generate
COPY --from=build /app/dist ./dist
# tsconfig.json also compiles prisma/seed.ts alongside src/, so tsc infers a project
# root above src/ and preserves it in the output path: dist/src/main.js, not dist/main.js.
CMD ["node", "dist/src/main.js"]
