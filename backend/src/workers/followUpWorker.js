'use strict';

const { Worker } = require('bullmq');
const pool = require('../db/pool');
const aiService = require('../services/aiService');
const config = require('../config');
const { redisConnection, QUEUE_NAMES, addJob } = require('../queues');

const followUpWorker = new Worker(
  QUEUE_NAMES.FOLLOW_UP,
  async (job) => {
    const { followupId, contactId, followUpNumber, originalThreadId } = job.data;
    console.log(`[followUpWorker] Processing follow-up job for contact ${contactId}, number ${followUpNumber}`);

    const followupRes = await pool.query(
      'SELECT status FROM follow_ups WHERE id = $1',
      [followupId]
    );

    if (followupRes.rows.length === 0) {
      console.log(`[followUpWorker] Follow-up record ${followupId} not found. Skipping.`);
      return;
    }

    if (followupRes.rows[0].status === 'cancelled') {
      console.log(`[followUpWorker] Follow-up record ${followupId} was cancelled. Skipping.`);
      return;
    }

    const contactRes = await pool.query(
      'SELECT name, email, role, priority, status, company_id FROM contacts WHERE id = $1',
      [contactId]
    );

    if (contactRes.rows.length === 0) {
      console.log(`[followUpWorker] Contact ${contactId} not found. Skipping.`);
      return;
    }

    const contact = contactRes.rows[0];

    if (['replied', 'rejected', 'bounced'].includes(contact.status)) {
      console.log(`[followUpWorker] Contact ${contact.email} has status ${contact.status}. Cancelling follow-up.`);
      await pool.query('UPDATE follow_ups SET status = \'cancelled\' WHERE id = $1', [followupId]);
      return;
    }

    const companyRes = await pool.query(
      'SELECT name, description, industry, products FROM companies WHERE id = $1',
      [contact.company_id]
    );
    const company = companyRes.rows[0] || { name: '' };

    const originalRes = await pool.query(
      'SELECT subject, body, edited_body FROM email_threads WHERE id = $1',
      [originalThreadId]
    );

    if (originalRes.rows.length === 0) {
      console.log(`[followUpWorker] Original thread ${originalThreadId} not found. Skipping.`);
      return;
    }

    const originalEmail = {
      subject: originalRes.rows[0].subject,
      body: originalRes.rows[0].edited_body || originalRes.rows[0].body,
    };

    const aiResult = await aiService.generateFollowUp(
      contact,
      company,
      originalEmail,
      followUpNumber
    );

    const settingsRes = await pool.query(
      'SELECT auto_send_enabled FROM campaign_settings WHERE id = 1'
    );
    const settings = settingsRes.rows[0] || { auto_send_enabled: false };

    const isHighValue = contact.priority === 'high-value' ||
      config.highValueRoles.some(role => String(contact.role || '').toLowerCase().includes(role));

    const autoSend = settings.auto_send_enabled && !isHighValue;
    const threadStatus = autoSend ? 'approved' : 'pending_approval';
    const emailType = followUpNumber === 1 ? 'followup_1' : 'followup_2';

    const threadRes = await pool.query(
      `INSERT INTO email_threads (
        contact_id, subject, body, status, email_type, match_score, reason_for_outreach, created_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())
       RETURNING id`,
      [
        contactId,
        aiResult.subject,
        aiResult.body,
        threadStatus,
        emailType,
        70,
        `Follow-up #${followUpNumber} email to ${contact.name} at ${company.name}`,
      ]
    );

    const threadId = threadRes.rows[0].id;

    await pool.query(
      'UPDATE follow_ups SET thread_id = $1, status = $2 WHERE id = $3',
      [threadId, autoSend ? 'sent' : 'scheduled', followupId]
    );

    await pool.query(
      `INSERT INTO activity_log (event_type, contact_id, message)
       VALUES ($1, $2, $3)`,
      [
        autoSend ? 'email_approved_auto' : 'email_draft_created',
        contactId,
        autoSend
          ? `Follow-up #${followUpNumber} auto-approved for ${contact.name} at ${company.name}`
          : `Follow-up #${followUpNumber} draft created for ${contact.name} at ${company.name} (pending approval)`,
      ]
    );

    if (autoSend) {
      await addJob(QUEUE_NAMES.SEND, 'send-email', {
        threadId,
        contactId,
      });
      console.log(`[followUpWorker] Follow-up #${followUpNumber} auto-approved and queued in sendWorker.`);
    } else {
      console.log(`[followUpWorker] Follow-up #${followUpNumber} created and awaiting manual approval.`);
    }

  },
  {
    connection: redisConnection,
    concurrency: 2,
  }
);

followUpWorker.on('completed', (job) => {
  console.log(`[followUpWorker] Job ${job.id} completed successfully.`);
});

followUpWorker.on('failed', (job, err) => {
  console.error(`[followUpWorker] Job ${job?.id} failed:`, err.message);
});

module.exports = followUpWorker;