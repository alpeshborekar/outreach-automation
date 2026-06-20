'use strict';

const { Worker } = require('bullmq');
const fs = require('fs');
const path = require('path');
const pool = require('../db/pool');
const gmailService = require('../services/gmailService');
const config = require('../config');
const { redisConnection, QUEUE_NAMES, addJob } = require('../queues');

const RESUME_PATH = path.join(__dirname, '../../uploads/resume.pdf');

const sendWorker = new Worker(
  QUEUE_NAMES.SEND,
  async (job) => {
    const { threadId, contactId } = job.data;
    console.log(`[sendWorker] Processing email send for thread ${threadId}, contact ${contactId}`);

    const settingsRes = await pool.query(
      'SELECT daily_send_limit, emails_sent_today, last_reset_date, campaign_paused FROM campaign_settings WHERE id = 1'
    );
    const settings = settingsRes.rows[0] || {
      daily_send_limit: 30,
      emails_sent_today: 0,
      last_reset_date: new Date(),
      campaign_paused: false,
    };

    if (settings.campaign_paused) {
      console.log(`[sendWorker] Campaign is paused. Delaying job ${job.id}.`);
      throw new Error('Campaign is currently paused.');
    }

    const todayStr = new Date().toISOString().split('T')[0];
    const dbResetStr = settings.last_reset_date
      ? new Date(settings.last_reset_date).toISOString().split('T')[0]
      : '';

    let sentToday = settings.emails_sent_today;
    if (todayStr !== dbResetStr) {
      await pool.query(
        'UPDATE campaign_settings SET emails_sent_today = 0, last_reset_date = CURRENT_DATE WHERE id = 1'
      );
      sentToday = 0;
    }

    if (sentToday >= settings.daily_send_limit) {
      console.log(`[sendWorker] Daily sending limit of ${settings.daily_send_limit} reached. Delaying job.`);
      await job.updateProgress(0);
      throw new Error('Daily sending limit reached.');
    }

    const contactRes = await pool.query(
      'SELECT name, email, status FROM contacts WHERE id = $1',
      [contactId]
    );
    if (contactRes.rows.length === 0) {
      console.log(`[sendWorker] Contact ${contactId} not found. Skipping.`);
      return;
    }
    const contact = contactRes.rows[0];

    if (['replied', 'rejected', 'bounced'].includes(contact.status)) {
      console.log(`[sendWorker] Skipping contact ${contact.email} because status is '${contact.status}'`);
      return;
    }

    const threadRes = await pool.query(
      'SELECT subject, body, edited_body, email_type, status FROM email_threads WHERE id = $1',
      [threadId]
    );
    if (threadRes.rows.length === 0) {
      console.log(`[sendWorker] Thread ${threadId} not found. Skipping.`);
      return;
    }
    const thread = threadRes.rows[0];

    if (thread.status === 'sent') {
      console.log(`[sendWorker] Thread ${threadId} already sent. Skipping.`);
      return;
    }

    const emailBody = thread.edited_body || thread.body;
    const emailSubject = thread.subject;

    const hasAttachment = fs.existsSync(RESUME_PATH);
    const attachmentFile = hasAttachment ? RESUME_PATH : null;
    if (!hasAttachment) {
      console.warn(`[sendWorker] Resume PDF not found at ${RESUME_PATH}. Sending email without attachment.`);
    }



    let sendResult;
    try {
      if (thread.email_type === 'initial') {
        sendResult = await gmailService.sendEmail(
          contact.email,
          emailSubject,
          emailBody,
          attachmentFile
        );
      } else {
        const originalThreadRes = await pool.query(
          `SELECT gmail_thread_id, gmail_message_id
           FROM email_threads
           WHERE contact_id = $1 AND email_type = 'initial' AND status = 'sent'
           LIMIT 1`,
          [contactId]
        );
        console.log("ACTUALLY SENDING EMAIL NOW");
        if (originalThreadRes.rows.length > 0) {
          const original = originalThreadRes.rows[0];
          sendResult = await gmailService.sendReply(
            contact.email,
            emailSubject,
            emailBody,
            original.gmail_thread_id,
            original.gmail_message_id,
            attachmentFile
          );
        } else {
          sendResult = await gmailService.sendEmail(
            contact.email,
            emailSubject,
            emailBody,
            attachmentFile
          );
        }
      }
    } catch (err) {
      console.error(`[sendWorker] Failed to send email via Gmail API:`, err.message);

      const isBounce = err.message.toLowerCase().includes('recipient address rejected') ||
                       err.message.toLowerCase().includes('bounce') ||
                       err.code === 400 || err.code === 404;

      if (isBounce) {
        await pool.query(
          `UPDATE contacts SET status = 'bounced', updated_at = NOW() WHERE id = $1`,
          [contactId]
        );
        await pool.query(
          `INSERT INTO activity_log (event_type, contact_id, message)
           VALUES ('email_bounced', $1, $2)`,
          [contactId, `Email to ${contact.email} bounced: ${err.message}`]
        );
      }
      throw err;
    }

    await pool.query(
      `UPDATE email_threads
       SET status = 'sent',
           gmail_message_id = $1,
           gmail_thread_id = $2,
           sent_at = NOW()
       WHERE id = $3`,
      [sendResult.messageId, sendResult.threadId, threadId]
    );

    await pool.query(
      `UPDATE contacts SET status = 'sent', updated_at = NOW() WHERE id = $1`,
      [contactId]
    );

    await pool.query(
      `INSERT INTO activity_log (event_type, contact_id, message)
       VALUES ('email_sent', $1, $2)`,
      [contactId, `Sent ${thread.email_type} email to ${contact.name} (${contact.email})`]
    );

    await pool.query(
      'UPDATE campaign_settings SET emails_sent_today = emails_sent_today + 1 WHERE id = 1'
    );

    if (thread.email_type === 'initial') {
      await pool.query(
        `INSERT INTO outreach_status (contact_id, initial_sent_at, is_complete)
         VALUES ($1, NOW(), FALSE)
         ON CONFLICT (contact_id)
         DO UPDATE SET initial_sent_at = NOW(), updated_at = NOW()`,
        [contactId]
      );

      const scheduledFor = new Date();
      scheduledFor.setDate(scheduledFor.getDate() + 3);

      const followupRes = await pool.query(
        `INSERT INTO follow_ups (contact_id, thread_id, follow_up_number, scheduled_for, status)
         VALUES ($1, $2, 1, $3, 'scheduled')
         RETURNING id`,
        [contactId, threadId, scheduledFor]
      );

      const followupId = followupRes.rows[0].id;

      const delayMs = 3 * 24 * 60 * 60 * 1000;
      await addJob(
        QUEUE_NAMES.FOLLOW_UP,
        'send-followup',
        {
          followupId,
          contactId,
          followUpNumber: 1,
          originalThreadId: threadId,
        },
        { delay: delayMs }
      );

      console.log(`[sendWorker] Scheduled Follow-up #1 for contact ${contact.email} in 3 days.`);

    } else if (thread.email_type === 'followup_1') {
      await pool.query(
        `UPDATE outreach_status
         SET followup1_sent_at = NOW(), updated_at = NOW()
         WHERE contact_id = $1`,
        [contactId]
      );

      const scheduledFor = new Date();
      scheduledFor.setDate(scheduledFor.getDate() + 7);

      const followupRes = await pool.query(
        `INSERT INTO follow_ups (contact_id, thread_id, follow_up_number, scheduled_for, status)
         VALUES ($1, $2, 2, $3, 'scheduled')
         RETURNING id`,
        [contactId, threadId, scheduledFor]
      );

      const followupId = followupRes.rows[0].id;

      const delayMs = 7 * 24 * 60 * 60 * 1000;
      await addJob(
        QUEUE_NAMES.FOLLOW_UP,
        'send-followup',
        {
          followupId,
          contactId,
          followUpNumber: 2,
          originalThreadId: threadId,
        },
        { delay: delayMs }
      );

      console.log(`[sendWorker] Scheduled Follow-up #2 for contact ${contact.email} in 7 days.`);

    } else if (thread.email_type === 'followup_2') {
      await pool.query(
        `UPDATE outreach_status
         SET followup2_sent_at = NOW(),
             is_complete = TRUE,
             stop_reason = 'max_followups',
             updated_at = NOW()
         WHERE contact_id = $1`,
        [contactId]
      );

      console.log(`[sendWorker] Finished outreach cycle (Follow-up #2 sent) for contact ${contact.email}.`);
    }

  },
  {
    connection: redisConnection,
    concurrency: 1,
  }
);

sendWorker.on('completed', (job) => {
  console.log(`[sendWorker] Job ${job.id} completed successfully.`);
});

sendWorker.on('failed', (job, err) => {
  console.error(`[sendWorker] Job ${job?.id} failed:`, err.message);
});

module.exports = sendWorker;