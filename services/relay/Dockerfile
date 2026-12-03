# The relay as a container, for Cloud Run or any other container host.
# Build the bundle first: `pnpm --filter @motionflow/relay build` writes dist/.
# The bundle already contains the workspace code and zod; only `ws` is installed here.
FROM node:20-slim

WORKDIR /app
ENV NODE_ENV=production
# The host (Cloud Run) terminates TLS, so the relay itself serves plain WebSockets.
ENV DEV_TLS=0

RUN echo '{ "private": true, "type": "module" }' > package.json \
  && npm install --omit=dev --no-audit --no-fund ws@8.18.0 \
  && npm cache clean --force

COPY dist ./dist

USER node
# Cloud Run sets PORT; the relay reads it when RELAY_PORT is not set.
CMD ["node", "dist/main.js"]
