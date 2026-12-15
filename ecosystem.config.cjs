// Run all three apps: `npm start` (from repo root). Logs: `npm run logs`. Stop: `npm run delete`.
const path = require('node:path');

const root = __dirname;
const common = {
  autorestart: true,
  max_restarts: 5,
  min_uptime: '5s',
  time: true, // timestamp log lines
  merge_logs: true,
};

module.exports = {
  apps: [
    {
      ...common,
      name: 'quickshow-mcp-tools',
      cwd: path.join(root, 'mcp-tools-service'),
      script: 'src/server.ts',
      interpreter: 'node',
      interpreter_args: '--import tsx', // run TypeScript directly (tsx is a devDependency)
      watch: ['src'],
      env: { NODE_ENV: 'development' }, // PORT from .env, default 3002
    },
    {
      ...common,
      name: 'quickshow-server',
      cwd: path.join(root, 'server'),
      script: 'src/server.ts',
      interpreter: 'node',
      interpreter_args: '--import tsx', // run TypeScript directly (tsx is a devDependency)
      watch: ['src'],
      env: { NODE_ENV: 'development' }, // PORT from .env, default 3000
    },
    {
      ...common,
      name: 'quickshow-client',
      cwd: path.join(root, 'client'),
      script: path.join('node_modules', 'vite', 'bin', 'vite.js'),
      args: '--host 0.0.0.0', // same as `npm run dev`; Vite serves on 5173
      watch: false, // Vite has its own HMR
      env: { NODE_ENV: 'development' },
    },
  ],
};
