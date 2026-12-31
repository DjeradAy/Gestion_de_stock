FROM node:24-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY index.html vite.config.js ./
COPY src ./src
RUN npm run build

FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production DATA_DIR=/data
RUN mkdir /data && chown node:node /data
COPY --from=build /app/dist ./dist
COPY package.json server.js operations.js ./
COPY src/stock.js src/catalogue.js ./src/
USER node
EXPOSE 8080
CMD ["node", "server.js"]
