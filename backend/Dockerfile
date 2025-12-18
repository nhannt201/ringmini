FROM node:24-alpine
WORKDIR /app

# copy package files first to leverage docker cache for deps
COPY package.json yarn.lock* ./
RUN yarn install --frozen-lockfile --silent || yarn install --silent

# copy source and build
COPY . ./
RUN yarn build

ENV NODE_ENV=production
EXPOSE 4000
CMD ["yarn", "start"]
