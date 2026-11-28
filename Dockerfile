FROM node:22-slim

WORKDIR /app
COPY package.json ./
COPY server ./server
COPY public ./public

RUN mkdir -p /app/data
ENV PORT=3470
ENV HOST=0.0.0.0
ENV MARKETARENA_DB=/app/data/marketarena.sqlite

EXPOSE 3470
CMD ["node", "server/index.js"]
