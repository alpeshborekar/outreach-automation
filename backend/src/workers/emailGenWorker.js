'use strict';

const { Worker } = require('bullmq');
const pool = require('../db/pool');
const aiService = require('../services/aiService');
const resumeParser = require('../services/resumeParser');
const config = require('../config');
const { redisConnection, QUEUE_NAMES, addJob } = require('../queues');

const emailGenWorker = new Worker(
  QUEUE_NAMES.EMAIL_GENERATION,
  async (job) => {
    const { contactId, companyId } = job.data;
    console.log(`[emailGenWorker] Generating email draft for contact ${contactId}`);

    try {
      const contactRes = await pool.query(
        'SELECT name, email, role, priority FROM contacts WHERE id = $1',
        [contactId]
      );
      if (contactRes.rows.length === 0) {
        throw new Error(`Contact not found: ${contactId}`);
      }
      const contact = contactRes.rows[0];

      const companyRes = await pool.query(
        `SELECT name, description, industry, products, recent_activity, hiring_signals
         FROM companies WHERE id = $1`,
        [companyId]
      );
      if (companyRes.rows.length === 0) {
        throw new Error(`Company not found: ${companyId}`);
      }
      const company = companyRes.rows[0];

      const candidateProfile = resumeParser.loadCachedProfile();

      const aiResult = await aiService.generateEmail(contact, company, candidateProfile);

      const settingsRes = await pool.query(
        'SELECT auto_send_enabled, manual_review_high_value FROM campaign_settings WHERE id = 1'
      );
      const settings = settingsRes.rows[0] || { auto_send_enabled: false, manual_review_high_value: true };

      const isHighValue = contact.priority === 'high-value' ||
        config.highValueRoles.some(role => String(contact.role || '').toLowerCase().includes(role));

      const autoSend = settings.auto_send_enabled && !isHighValue;
      const threadStatus = autoSend ? 'approved' : 'pending_approval';

      const threadRes = await pool.query(
        `INSERT INTO email_threads (
          contact_id, subject, body, status, email_type, match_score, reason_for_outreach, created_at
        ) VALUES ($1, $2, $3, $4, 'initial', $5, $6, NOW())
         RETURNING id`,
        [
          contactId,
          aiResult.subject,
          aiResult.body,
          threadStatus,
          aiResult.matchScore,
          aiResult.reasonForOutreach,
        ]
      );

      const threadId = threadRes.rows[0].id;

      await pool.query(
        `INSERT INTO activity_log (event_type, contact_id, message)
         VALUES ($1, $2, $3)`,
        [
          autoSend ? 'email_approved_auto' : 'email_draft_created',
          contactId,
          autoSend
            ? `Draft generated and auto-approved for ${contact.name} at ${company.name}`
            : `Draft generated for ${contact.name} at ${company.name} (pending approval)`,
        ]
      );

      if (autoSend) {
        const resumePath = '/uploads/resume.pdf';
        await addJob(QUEUE_NAMES.SEND, 'send-email', {
          threadId,
          contactId,
        });
        console.log(`[emailGenWorker] Auto-approved thread ${threadId}. Queued in sendWorker.`);
      } else {
        console.log(`[emailGenWorker] Thread ${threadId} placed in pending approval queue.`);
      }
    } catch (err) {
      console.error(`[emailGenWorker] Error in job ${job.id}:`, err.message);
      throw err;
    }
  },
  {
    connection: redisConnection,
    concurrency: 2,
  }
);

emailGenWorker.on('completed', (job) => {
  console.log(`[emailGenWorker] Job ${job.id} completed successfully.`);
});

emailGenWorker.on('failed', (job, err) => {
  console.error(`[emailGenWorker] Job ${job?.id} failed:`, err.message);
});

module.exports = emailGenWorker;