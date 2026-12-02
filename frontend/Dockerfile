# Install frontend packages inside Docker and run Vite
FROM node:lts-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm install
COPY index.html tsconfig.json vite.config.ts ./
COPY public ./public
COPY src ./src
EXPOSE 5173
CMD ["npm", "run", "dev"]
