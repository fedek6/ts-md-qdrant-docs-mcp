# syntax=docker/dockerfile:1

FROM node:26-alpine AS build
WORKDIR /app

# node:26-alpine ships no corepack, so install the pnpm pinned in package.json
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN npm install -g "pnpm@$(node -p "require('/app/package.json').packageManager.split('@')[1]")" \
    && pnpm install --frozen-lockfile

COPY tsconfig.json ./
COPY src ./src
RUN pnpm build

# Trim node_modules to production deps only
RUN pnpm install --prod --frozen-lockfile --ignore-scripts

FROM node:26-alpine
WORKDIR /app

# HOST must be 0.0.0.0 inside a container or the server is unreachable
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=8000

COPY --from=build /app/dist ./dist
COPY --from=build /app/node_modules ./node_modules

USER node
EXPOSE 8000

# Mount your markdown docs at /app/docs (DOCS_ROOT defaults to ./docs)
CMD ["node", "dist/index.js"]
