'use strict';


const { Worker } = require('bullmq');
const IORedis = require('ioredis');
const pool = require('../db/pool');
const aiService = require('../services/aiService');
const config = require('../config');
const { redisConnection, QUEUE_NAMES } = require('../queues');

const pubClient = new IORedis(config.redis.url, {
  maxRetriesPerRequest: null,
});

const replyWorker = new Worker(
  QUEUE_NAMES.REPLY_PROCESSING,
  async (job) => {
    const { replyId, contactId } = job.data;
    console.log(`[replyWorker] Processing reply ${replyId} for contact ${contactId}`);

    try {
      const replyRes = await pool.query(
        'SELECT full_body, snippet FROM replies WHERE id = $1',
        [replyId]
      );
      if (replyRes.rows.length === 0) {
        throw new Error(`Reply not found: ${replyId}`);
      }
      const reply = replyRes.rows[0];

      const sentiment = await aiService.analyzeReplySentiment(reply.full_body || reply.snippet || '');
      console.log(`[replyWorker] Analysed reply sentiment: ${sentiment}`);

      await pool.query(
        'UPDATE replies SET sentiment = $1 WHERE id = $2',
        [sentiment, replyId]
      );

      if (sentiment === 'interview_request') {
        await pool.query(
          `INSERT INTO activity_log (event_type, contact_id, message)
           VALUES ('interview_request', $1, $2)`,
          [contactId, `Interview request received! Sentiment: ${sentiment}`]
        );
      }

      const contactInfoRes = await pool.query(
        'SELECT name, email, role FROM contacts WHERE id = $1',
        [contactId]
      );
      const contact = contactInfoRes.rows[0] || {};

      await pubClient.publish(
        'outreach-events',
        JSON.stringify({
          event: 'reply_processed',
          data: {
            replyId,
            contactId,
            name: contact.name,
            email: contact.email,
            role: contact.role,
            sentiment,
            snippet: reply.snippet,
          },
        })
      );

      console.log(`[replyWorker] Sentiment updated. Event published to outreach-events.`);
    } catch (err) {
      console.error(`[replyWorker] Error in job ${job.id}:`, err.message);
      throw err;
    }
  },
  {
    connection: redisConnection,
    concurrency: 2,
  }
);

replyWorker.on('completed', (job) => {
  console.log(`[replyWorker] Job ${job.id} completed successfully.`);
});

replyWorker.on('failed', (job, err) => {
  console.error(`[replyWorker] Job ${job?.id} failed:`, err.message);
});

module.exports = replyWorker;
