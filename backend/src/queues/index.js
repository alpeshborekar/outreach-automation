'use strict';

const { Queue } = require('bullmq');
const IORedis = require('ioredis');
const config  = require('../config');

const redisConnection = new IORedis(config.redis.url, {
  maxRetriesPerRequest: null,
  enableReadyCheck: false,
});

redisConnection.on('connect', () => {
  console.log('[Redis] Connected:', config.redis.url);
});

redisConnection.on('error', (err) => {
  console.error('[Redis] Connection error:', err.message);
});

const QUEUE_NAMES = {
  RESEARCH:         'research-queue',
  EMAIL_GENERATION: 'email-generation-queue',
  SEND:             'send-queue',
  FOLLOW_UP:        'follow-up-queue',
  REPLY_PROCESSING: 'reply-processing-queue',
};

const defaultQueueOpts = {
  connection: redisConnection,
  defaultJobOptions: {
    attempts: 3,
    backoff: {
      type: 'exponential',
      delay: 5000,
    },
    removeOnComplete: { count: 200 },
    removeOnFail:     { count: 200 },
  },
};

const researchQueue        = new Queue(QUEUE_NAMES.RESEARCH,         defaultQueueOpts);
const emailGenerationQueue = new Queue(QUEUE_NAMES.EMAIL_GENERATION, defaultQueueOpts);
const sendQueue            = new Queue(QUEUE_NAMES.SEND,             defaultQueueOpts);
const followUpQueue        = new Queue(QUEUE_NAMES.FOLLOW_UP,        defaultQueueOpts);
const replyProcessingQueue = new Queue(QUEUE_NAMES.REPLY_PROCESSING, defaultQueueOpts);

const queues = {
  [QUEUE_NAMES.RESEARCH]:         researchQueue,
  [QUEUE_NAMES.EMAIL_GENERATION]: emailGenerationQueue,
  [QUEUE_NAMES.SEND]:             sendQueue,
  [QUEUE_NAMES.FOLLOW_UP]:        followUpQueue,
  [QUEUE_NAMES.REPLY_PROCESSING]: replyProcessingQueue,
};

async function addJob(queueName, jobName, data, opts = {}) {
  const queue = queues[queueName];
  console.log("QUEUE ADD:", queueName, jobName);
  console.log("DATA:", JSON.stringify(data));
  if (!queue) {
    throw new Error(`Unknown queue: ${queueName}`);
  }
  return queue.add(jobName, data, opts);
}

async function getQueueStats() {
  const stats = {};
  for (const [name, queue] of Object.entries(queues)) {
    const [waiting, active, completed, failed, delayed] = await Promise.all([
      queue.getWaitingCount(),
      queue.getActiveCount(),
      queue.getCompletedCount(),
      queue.getFailedCount(),
      queue.getDelayedCount(),
    ]);
    stats[name] = { waiting, active, completed, failed, delayed };
  }
  return stats;
}

module.exports = {
  redisConnection,
  QUEUE_NAMES,
  queues,
  researchQueue,
  emailGenerationQueue,
  sendQueue,
  followUpQueue,
  replyProcessingQueue,
  addJob,
  getQueueStats,
};