'use strict';

const cron         = require('node-cron');
const fs           = require('fs');
const path         = require('path');
const pool         = require('../db/pool');
const gmailService = require('./gmailService');
const config       = require('../config');
const { addJob, QUEUE_NAMES } = require('../queues');

const LAST_CHECK_FILE = path.join(__dirname, '../../uploads/last-reply-check.json');

let cronJob = null;

function getLastCheckDate() {
  if (fs.existsSync(LAST_CHECK_FILE)) {
    try {
      const data = JSON.parse(fs.readFileSync(LAST_CHECK_FILE, 'utf8'));
      return new Date(data.lastCheck);
    } catch {
    }
  }
  const date = new Date();
  date.setHours(date.getHours() - 24);
  return date;
}

function saveLastCheckDate(date) {
  const dir = path.dirname(LAST_CHECK_FILE);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(LAST_CHECK_FILE, JSON.stringify({ lastCheck: date.toISOString() }), 'utf8');
}

async function checkForReplies() {
  console.log('[replyMonitor] Checking for new replies...');

  let isAuthed;
  try {
    isAuthed = await gmailService.isAuthenticated();
  } catch {
    isAuthed = false;
  }

  if (!isAuthed) {
    console.log('[replyMonitor] Gmail not authenticated — skipping poll.');
    return;
  }

  const sinceDate = getLastCheckDate();
  const now       = new Date();

  let messages;
  try {
    messages = await gmailService.listRecentMessages(sinceDate);
  } catch (err) {
    console.error('[replyMonitor] Failed to list messages:', err.message);
    return;
  }

  if (!messages || messages.length === 0) {
    console.log('[replyMonitor] No new messages since', sinceDate.toISOString());
    saveLastCheckDate(now);
    return;
  }

  console.log(`[replyMonitor] Found ${messages.length} messages to check.`);

  for (const msgMeta of messages) {
    try {
      await processMessage(msgMeta.id, msgMeta.threadId);
    } catch (err) {
      console.error(`[replyMonitor] Error processing message ${msgMeta.id}:`, err.message);
    }
  }

  saveLastCheckDate(now);
}

async function processMessage(gmailMessageId, gmailThreadId) {
  const existingReply = await pool.query(
    'SELECT id FROM replies WHERE gmail_message_id = $1',
    [gmailMessageId]
  );
  if (existingReply.rows.length > 0) return;

  const threadResult = await pool.query(
    `SELECT et.id AS thread_id, et.contact_id, c.email, c.name, c.status
     FROM email_threads et
     JOIN contacts c ON c.id = et.contact_id
     WHERE et.gmail_thread_id = $1
       AND et.status = 'sent'`,
    [gmailThreadId]
  );

  if (threadResult.rows.length === 0) {
    return;
  }

  const thread = threadResult.rows[0];

  const fullMessage = await gmailService.getMessage(gmailMessageId);
  const body        = gmailService.extractBodyFromMessage(fullMessage);

  const internalDate = fullMessage.internalDate
    ? new Date(parseInt(fullMessage.internalDate, 10))
    : new Date();

  const snippet = fullMessage.snippet || body.slice(0, 200);

  const insertResult = await pool.query(
    `INSERT INTO replies (contact_id, thread_id, gmail_message_id, received_at, snippet, full_body)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING id`,
    [thread.contact_id, thread.thread_id, gmailMessageId, internalDate, snippet, body]
  );

  const replyId = insertResult.rows[0].id;

  await pool.query(
    `UPDATE contacts SET status = 'replied', updated_at = NOW() WHERE id = $1`,
    [thread.contact_id]
  );

  await pool.query(
    `INSERT INTO outreach_status (contact_id, replied_at, is_complete, stop_reason)
     VALUES ($1, NOW(), TRUE, 'replied')
     ON CONFLICT (contact_id)
     DO UPDATE SET replied_at = NOW(), is_complete = TRUE, stop_reason = 'replied', updated_at = NOW()`,
    [thread.contact_id]
  );

  await pool.query(
    `UPDATE follow_ups SET status = 'cancelled'
     WHERE contact_id = $1 AND status = 'scheduled'`,
    [thread.contact_id]
  );

  await pool.query(
    `INSERT INTO activity_log (event_type, contact_id, message, metadata)
     VALUES ('reply_received', $1, $2, $3)`,
    [
      thread.contact_id,
      `Reply received from ${thread.name} (${thread.email})`,
      JSON.stringify({ replyId, gmailMessageId, gmailThreadId }),
    ]
  );

  console.log(`[replyMonitor] New reply recorded from ${thread.email} (contact: ${thread.contact_id})`);

  await addJob(QUEUE_NAMES.REPLY_PROCESSING, 'process-reply', {
    replyId,
    contactId: thread.contact_id,
  });
}

function startReplyMonitor() {
  const intervalMinutes = config.campaign.replyPollIntervalMinutes;
  const cronExpr = `*/${intervalMinutes} * * * *`;

  console.log(`[replyMonitor] Starting — polling every ${intervalMinutes} minute(s). Cron: ${cronExpr}`);

  cronJob = cron.schedule(cronExpr, async () => {
    try {
      await checkForReplies();
    } catch (err) {
      console.error('[replyMonitor] Unhandled error in cron job:', err.message);
    }
  });

  checkForReplies().catch((err) => {
    console.error('[replyMonitor] Initial check failed:', err.message);
  });
}

function stopReplyMonitor() {
  if (cronJob) {
    cronJob.stop();
    cronJob = null;
    console.log('[replyMonitor] Stopped.');
  }
}

module.exports = { startReplyMonitor, stopReplyMonitor, checkForReplies };