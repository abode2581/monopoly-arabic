FROM node:18-alpine

WORKDIR /app

COPY monopoly-arabic/package*.json ./

RUN npm install

COPY monopoly-arabic/ ./

EXPOSE 3000

CMD ["node", "server.js"]
