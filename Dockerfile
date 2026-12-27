# Alpine : une base glibc récente ne démarre pas avec Docker antérieur à 20.10.10 (seccomp et clone3).
FROM node:24-alpine
ENV NODE_ENV=production DOSSIER_DONNEES=/data
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY server ./server
COPY public ./public
# Les droits copiés depuis l'hôte peuvent être trop stricts pour l'utilisateur node.
RUN chmod -R a+rX package.json server public && mkdir /data && chown node:node /data
USER node
VOLUME /data
EXPOSE 3000
CMD ["node", "server/index.js"]
