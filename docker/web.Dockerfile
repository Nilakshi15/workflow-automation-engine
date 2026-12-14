FROM node:22-alpine AS base
WORKDIR /app

COPY package.json package-lock.json ./
COPY packages/config/package.json packages/config/
COPY packages/shared/package.json packages/shared/
COPY packages/data/package.json packages/data/
COPY apps/api/package.json apps/api/
COPY apps/worker/package.json apps/worker/
COPY apps/web/package.json apps/web/

RUN npm ci --ignore-scripts

COPY packages/shared/ packages/shared/
COPY packages/config/ packages/config/
COPY apps/web/ apps/web/

RUN npm run build -w @workflow/config -w @workflow/shared -w @workflow/web

ENV NODE_ENV=production
ENV PORT=3000
EXPOSE 3000

CMD ["node", "apps/web/build/index.js"]
