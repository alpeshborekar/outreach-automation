'use strict';

const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const http = require('http');
const WebSocket = require('ws');
const IORedis = require('ioredis');
require('express-async-errors');

const config = require('./config');

const uploadRouter = require('./api/upload');
const contactsRouter = require('./api/contacts');
const campaignRouter = require('./api/campaign');
const approvalRouter = require('./api/approval');
const dashboardRouter = require('./api/dashboard');
const settingsRouter = require('./api/settings');
const authRouter = require('./api/auth');

const replyMonitor = require('./services/replyMonitor');

const app = express();
const server = http.createServer(app);

const wss = new WebSocket.Server({ noServer: true });

app.use(cors({ origin: config.frontend.url, credentials: true }));
app.use(helmet({ contentSecurityPolicy: false }));
app.use(morgan('dev'));
app.use(express.json());

app.use('/api/upload', uploadRouter);
app.use('/api/contacts', contactsRouter);
app.use('/api/campaign', campaignRouter);
app.use('/api/approval', approvalRouter);
app.use('/api/dashboard', dashboardRouter);
app.use('/api/settings', settingsRouter);
app.use('/api/auth', authRouter);

app.get('/health', (req, res) => {
  res.json({ status: 'UP', timestamp: new Date() });
});

app.use((err, req, res, next) => {
  console.error('[errorHandler] Critical Error:', err);
  res.status(err.status || 500).json({
    error: err.message || 'Internal Server Error',
  });
});

wss.on('connection', (ws) => {
  console.log('[WebSocket] Client connected.');
  ws.send(JSON.stringify({ event: 'connected', message: 'Realtime socket connection established.' }));

  ws.on('close', () => {
    console.log('[WebSocket] Client disconnected.');
  });
});

server.on('upgrade', (request, socket, head) => {
  wss.handleUpgrade(request, socket, head, (ws) => {
    wss.emit('connection', ws, request);
  });
});

const subClient = new IORedis(config.redis.url, {
  maxRetriesPerRequest: null,
});

subClient.subscribe('outreach-events', (err) => {
  if (err) {
    console.error('[RedisWS] Subscription error:', err.message);
  } else {
    console.log('[RedisWS] Subscribed to Redis outreach-events channel successfully.');
  }
});

subClient.on('message', (channel, message) => {
  if (channel === 'outreach-events') {
    wss.clients.forEach((client) => {
      if (client.readyState === WebSocket.OPEN) {
        client.send(message);
      }
    });
  }
});

const pool = require('./db/pool');
async function seedSettings() {
  try {
    const result = await pool.query('SELECT 1 FROM campaign_settings WHERE id = 1');
    if (result.rows.length === 0) {
      await pool.query(
        `INSERT INTO campaign_settings (id, auto_send_enabled, daily_send_limit, emails_sent_today, campaign_paused, manual_review_high_value)
         VALUES (1, FALSE, 30, 0, FALSE, TRUE)`
      );
      console.log('[DB] Seeding default campaign settings.');
    }
  } catch (err) {
    console.error('[DB] Seed settings failed:', err.message);
  }
}

const PORT = config.port || 5000;
server.listen(PORT, async () => {
  console.log(`[app] Server listening on port ${PORT}...`);

  await seedSettings();

  console.log('[app] Initializing BullMQ workers...');
  require('./workers/researchWorker');
  require('./workers/emailGenWorker');
  require('./workers/sendWorker');
  require('./workers/followUpWorker');
  require('./workers/replyWorker');

  console.log('[app] Launching reply monitor cron...');
  replyMonitor.startReplyMonitor();
});

module.exports = { app, server };