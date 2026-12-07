// PM2: cd chopon && pm2 start deploy/ecosystem.config.js && pm2 save
// Env values come from apps/api/.env (API + worker) and apps/web/.env.production (web, read at build time).
module.exports = {
  apps: [
    { name: 'chopon-api', cwd: './apps/api', script: 'dist/main.js', env: { NODE_ENV: 'production' }, max_memory_restart: '500M' },
    { name: 'chopon-worker', cwd: './apps/api', script: 'dist/worker.js', env: { NODE_ENV: 'production' }, max_memory_restart: '500M' },
    { name: 'chopon-web', cwd: './apps/web', script: 'node_modules/next/dist/bin/next', args: 'start -p 3100', env: { NODE_ENV: 'production', NEXT_PUBLIC_BASE_PATH: '/ai_invest' } },
  ],
};
