import { createApp } from './app.js';

const { app, db, config } = createApp();

const server = app.listen(config.port, config.host, () => {
  console.log(`[Helpdesk] Serwer działa na http://${config.host}:${config.port} (tryb: ${config.nodeEnv}, storage: ${config.storageDriver})`);
});

function shutdown() {
  console.log('[Helpdesk] Zamykanie serwera...');
  server.close(() => {
    db.close();
    process.exit(0);
  });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
