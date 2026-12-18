FROM node:22.14-slim

WORKDIR /app
COPY package.json ./
COPY server ./server
COPY public ./public

RUN mkdir -p /app/data && chown -R node:node /app
ENV NODE_ENV=production
ENV PORT=3470
ENV HOST=0.0.0.0
ENV MARKETARENA_DB=/app/data/marketarena.sqlite

USER node
EXPOSE 3470
CMD ["node", "server/index.js"]
