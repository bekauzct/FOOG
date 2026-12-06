// PM2 (foog foydalanuvchisi): deploy/install-choponia.sh ishga tushiradi.
// -H localhost: Next.js middleware ichki so'rovlarni localhost ga yuboradi – 127.0.0.1 bilan IPv6 da ulanmaydi.
module.exports = {
  apps: [
    {
      name: 'choponia',
      cwd: __dirname + '/..',
      script: 'node_modules/next/dist/bin/next',
      args: 'start -p 3200 -H localhost',
      env: { NODE_ENV: 'production' },
      max_memory_restart: '500M',
    },
  ],
};
