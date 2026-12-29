FROM node:20-alpine
WORKDIR /app
RUN apk add --no-cache unzip git
COPY whatsapp-bot-panel-v3.zip /app/app.zip
RUN unzip -o /app/app.zip -d /app && rm /app/app.zip
COPY commands.js /app/whatsapp-bot-panel/src/commands.js
WORKDIR /app/whatsapp-bot-panel
RUN npm install --omit=dev
EXPOSE 3000
CMD ["npm", "start"]
