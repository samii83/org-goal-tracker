# Build the React client and Node.js API together.

FROM node:22-alpine AS frontend-builder
WORKDIR /src
COPY package*.json ./
RUN npm ci
COPY src ./src
COPY public ./public
COPY index.html vite.config.js ./
RUN npm run build

FROM node:22-alpine AS backend-builder
WORKDIR /app
COPY backend/package*.json ./backend/
COPY backend/tsconfig.json backend/prisma ./backend/
WORKDIR /app/backend
RUN npm ci
COPY backend/src ./src
COPY backend/prisma ./prisma
RUN npx prisma generate && npm run build

FROM node:22-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=8000
COPY --from=backend-builder /app/backend/node_modules ./node_modules
COPY --from=backend-builder /app/backend/dist ./dist
COPY --from=backend-builder /app/backend/prisma ./prisma
COPY --from=frontend-builder /src/dist ./public
EXPOSE 8000
CMD ["node", "dist/src/server.js"]
