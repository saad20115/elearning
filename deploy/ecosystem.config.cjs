// PM2 process file for the VPS: pm2 start deploy/ecosystem.config.cjs
// Settings come from server/.env (never committed), which the server reads itself.
module.exports = {
  apps: [
    {
      name: 'elearning',
      cwd: __dirname + '/../server',
      script: 'src/index.ts',
      interpreter: 'node',
      node_args: '--env-file=.env',
      instances: 1, // reminders run in-process: keep a single instance
      autorestart: true,
      max_memory_restart: '600M',
      time: true,
    },
  ],
};
