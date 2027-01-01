FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm test && npm run build

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
ENV ATV_PROD=1
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY --from=build /app/dist ./dist
COPY --from=build /app/server ./server
COPY --from=build /app/src/data ./src/data
COPY --from=build /app/src/lib/tz-shared.mjs ./src/lib/tz-shared.mjs
COPY --from=build /app/src/lib/roster-rules.mjs ./src/lib/roster-rules.mjs
COPY --from=build /app/src/lib/crews.mjs ./src/lib/crews.mjs
COPY --from=build /app/src/lib/leadPage.mjs ./src/lib/leadPage.mjs
COPY --from=build /app/src/lib/pilotLegs.mjs ./src/lib/pilotLegs.mjs
COPY --from=build /app/src/lib/place-rules.mjs ./src/lib/place-rules.mjs
EXPOSE 43147
CMD ["node", "server/index.mjs"]
