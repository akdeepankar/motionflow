# A built Vite app served by nginx. `scripts/deploy-web.mjs` copies the app's dist/ next to this file.
FROM nginx:1.27-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY dist /usr/share/nginx/html
