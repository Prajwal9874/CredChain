FROM node:24-bookworm-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY server.mjs ./
COPY contracts ./contracts
COPY lib ./lib
COPY public ./public
COPY desktop/deploy.html desktop/deploy-browser.js ./desktop/
ENV CREDCHAIN_MODE=live BIND_ADDRESS=0.0.0.0 DATA_DIR=/tmp/credchain
USER node
CMD ["node","server.mjs"]

