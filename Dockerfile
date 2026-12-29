FROM node:22-alpine AS deps
RUN corepack enable
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY patches ./patches
RUN pnpm install --frozen-lockfile

FROM deps AS build
COPY . .
RUN pnpm build

FROM node:22-alpine AS runtime
RUN apk add --no-cache git ca-certificates
RUN corepack enable

WORKDIR /app

COPY --from=build /app/build ./build
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules

RUN mkdir -p /app/data/notes /app/data/screenshots

ENV NODE_ENV=production
ENV PORT=4000
EXPOSE 4000

CMD ["node", "build"]
