FROM node:24.24.0-trixie-slim@sha256:fc3d17e5f2086c620cceb5410af6a7b1e44e6e3079865fbd991101784c896fe6

WORKDIR /app

COPY package.json package-lock.json* ./
RUN npm install

COPY tsconfig.json ./
COPY src ./src
COPY scripts/copy-service-area-assets.mjs ./scripts/copy-service-area-assets.mjs
COPY scripts/copy-db-assets.mjs ./scripts/copy-db-assets.mjs
COPY scripts/smoke-compiled-service-area.mjs ./scripts/smoke-compiled-service-area.mjs

RUN npm run build

EXPOSE 5000

CMD ["npm", "start"]
