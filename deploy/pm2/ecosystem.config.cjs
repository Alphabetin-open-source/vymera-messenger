# Vymera Messenger — PM2 process layout
#
# Phase 1 (current): one gateway process serves every service router.
#   pm2 start deploy/pm2/ecosystem.config.cjs
#
# Phase 2 (service split): uncomment the per-service apps once each
#   services/<name>/server.js standalone entry is enabled. See
#   deploy/README.md for the migration steps and socket/Redis notes.

module.exports = {
  apps: [
    {
      name: 'vymera-api',
      cwd: './backend',
      script: 'server.js',
      instances: 'max',          // cluster mode — one process per CPU core
      exec_mode: 'cluster',
      env: {
        NODE_ENV: 'production',
        PORT: 5000,
      },
      max_memory_restart: '512M',
      out_file: 'logs/api-out.log',
      error_file: 'logs/api-err.log',
      merge_logs: true,
      // Socket.IO sticky sessions are required when running >1 instance.
      // Put nginx `ip_hash;` (see deploy/nginx/) or a Redis adapter in front.
    },

    // ── Phase 2 template (uncomment when services are split) ──
    // {
    //   name: 'vymera-core',
    //   cwd: './backend',
    //   script: 'services/core/server.js',
    //   instances: 2,
    //   env: { NODE_ENV: 'production', PORT: 5101, SERVICE: 'core' },
    // },
    // {
    //   name: 'vymera-chat',
    //   cwd: './backend',
    //   script: 'services/chat/server.js',
    //   instances: 2,
    //   env: { NODE_ENV: 'production', PORT: 5102, SERVICE: 'chat' },
    // },
    // {
    //   name: 'vymera-groups',
    //   cwd: './backend',
    //   script: 'services/groups/server.js',
    //   instances: 2,
    //   env: { NODE_ENV: 'production', PORT: 5103, SERVICE: 'groups' },
    // },
    // {
    //   name: 'vymera-calls',
    //   cwd: './backend',
    //   script: 'services/calls/server.js',
    //   instances: 2,
    //   env: { NODE_ENV: 'production', PORT: 5104, SERVICE: 'calls' },
    // },
    // {
    //   name: 'vymera-media',
    //   cwd: './backend',
    //   script: 'services/media/server.js',
    //   instances: 2,
    //   env: { NODE_ENV: 'production', PORT: 5105, SERVICE: 'media' },
    // },
    // {
    //   name: 'vymera-notify',
    //   cwd: './backend',
    //   script: 'services/notify/server.js',
    //   instances: 1,
    //   env: { NODE_ENV: 'production', PORT: 5106, SERVICE: 'notify' },
    // },
    // {
    //   name: 'vymera-socket',
    //   cwd: './backend',
    //   script: 'socket/server.js',
    //   instances: 1,               // single socket hub (sticky anyway)
    //   env: { NODE_ENV: 'production', PORT: 5107, SERVICE: 'socket' },
    // },
  ],
};
