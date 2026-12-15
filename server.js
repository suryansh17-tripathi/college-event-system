const path = require('node:path');
const express = require('express');
const { initDatabase } = require('./src/db/database');
const authRoutes = require('./src/routes/auth');
const eventsRoutes = require('./src/routes/events');
const adminRoutes = require('./src/routes/admin');

/**
 * Build and configure the Express application without binding a port.
 * Useful for both server startup and automated integration testing.
 * @param {{ dbPath?: string }} [options]
 */
function createApp(options = {}) {
  initDatabase(options.dbPath || process.env.DB_PATH);

  const app = express();

  app.use(express.json());
  app.use(express.urlencoded({ extended: false }));

  // Serve static frontend assets
  app.use(express.static(path.join(__dirname, 'public')));

  // Health endpoint
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() });
  });

  // REST API routes
  app.use('/api/auth', authRoutes);
  app.use('/api/events', eventsRoutes);
  app.use('/api/admin', adminRoutes);

  // Clean 404 for unmatched API endpoints
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  // Fallback page routing for /admin
  app.get('/admin', (_req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'admin.html'));
  });

  // Global error handler
  app.use((err, _req, res, _next) => {
    console.error('Unhandled error:', err);
    res.status(500).json({ error: 'Internal server error.' });
  });

  return app;
}

if (require.main === module) {
  const PORT = process.env.PORT || 3000;
  const app = createApp();
  app.listen(PORT, () => {
    console.log(`College Event Management System running at http://localhost:${PORT}`);
    console.log(`Admin Portal available at http://localhost:${PORT}/admin.html`);
  });
}

module.exports = { createApp };
