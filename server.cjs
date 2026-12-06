const app = require('./api/_lib/server.cjs');
if (require.main === module && typeof app.startServer === 'function') {
  app.startServer();
}
module.exports = app;
