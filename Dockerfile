FROM node:24-bookworm-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY server.mjs ./
COPY contracts ./contracts
COPY lib ./lib
COPY public ./public
ENV CREDCHAIN_MODE=shardeum BIND_ADDRESS=0.0.0.0 DATA_DIR=/tmp/credchain
USER node
CMD ["node","server.mjs"]

