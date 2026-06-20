'use strict';

const express = require('express');
const router = express.Router();
const pool = require('../db/pool');
const { addJob, QUEUE_NAMES } = require('../queues');

router.get('/pending', async (req, res) => {
  try {
    const query = `
      SELECT et.*, c.name AS contact_name, c.email AS contact_email, c.role AS contact_role, c.priority AS contact_priority,
             comp.name AS company_name, comp.website AS company_website
      FROM email_threads et
      JOIN contacts c ON c.id = et.contact_id
      LEFT JOIN companies comp ON comp.id = c.company_id
      WHERE et.status = 'pending_approval'
      ORDER BY et.created_at ASC
    `;
    const result = await pool.query(query);
    res.json(result.rows);
  } catch (err) {
    console.error('[approvalApi] GET /pending failed:', err.message);
    res.status(500).json({ error: err.message });
  }
});

router.post('/:id/approve', async (req, res) => {
  const { id } = req.params;

  try {
    const threadRes = await pool.query(
      'SELECT contact_id, status, email_type FROM email_threads WHERE id = $1',
      [id]
    );

    if (threadRes.rows.length === 0) {
      return res.status(404).json({ error: 'Email thread not found.' });
    }

    const thread = threadRes.rows[0];

    if (thread.status !== 'pending_approval') {
      return res.status(400).json({ error: `Cannot approve thread with status '${thread.status}'` });
    }

    await pool.query(
      "UPDATE email_threads SET status = 'approved', approved_at = NOW() WHERE id = $1",
      [id]
    );

    await pool.query(
      "UPDATE contacts SET status = 'approved', updated_at = NOW() WHERE id = $1",
      [thread.contact_id]
    );

    if (thread.email_type !== 'initial') {
      await pool.query(
        "UPDATE follow_ups SET status = 'sent' WHERE thread_id = $1",
        [id]
      );
    }

    await addJob(QUEUE_NAMES.SEND, 'send-email', {
      threadId: id,
      contactId: thread.contact_id,
    });

    await pool.query(
      'INSERT INTO activity_log (event_type, contact_id, message) VALUES ($1, $2, $3)',
      ['email_approved_manual', thread.contact_id, `Manually approved and queued ${thread.email_type} email`]
    );

    res.json({ message: 'Email approved and queued for delivery successfully.', threadId: id });
  } catch (err) {
    console.error('[approvalApi] POST /:id/approve failed:', err.message);
    res.status(500).json({ error: err.message });
  }
});

router.post('/:id/reject', async (req, res) => {
  const { id } = req.params;

  try {
    const threadRes = await pool.query(
      'SELECT contact_id, email_type FROM email_threads WHERE id = $1',
      [id]
    );

    if (threadRes.rows.length === 0) {
      return res.status(404).json({ error: 'Email thread not found.' });
    }

    const thread = threadRes.rows[0];

    await pool.query(
      "UPDATE email_threads SET status = 'rejected' WHERE id = $1",
      [id]
    );

    await pool.query(
      "UPDATE contacts SET status = 'rejected', updated_at = NOW() WHERE id = $1",
      [thread.contact_id]
    );

    await pool.query(
      "UPDATE follow_ups SET status = 'cancelled' WHERE contact_id = $1",
      [thread.contact_id]
    );

    await pool.query(
      'INSERT INTO activity_log (event_type, contact_id, message) VALUES ($1, $2, $3)',
      ['email_rejected_manual', thread.contact_id, `Manually rejected ${thread.email_type} email draft.`]
    );

    res.json({ message: 'Email draft rejected and outreach cancelled for contact.' });
  } catch (err) {
    console.error('[approvalApi] POST /:id/reject failed:', err.message);
    res.status(500).json({ error: err.message });
  }
});

router.post('/:id/edit', async (req, res) => {
  const { id } = req.params;
  const { subject, body } = req.body;

  if (!subject && !body) {
    return res.status(400).json({ error: 'Subject or body is required for edit.' });
  }

  try {
    const threadRes = await pool.query(
      'SELECT contact_id, status FROM email_threads WHERE id = $1',
      [id]
    );

    if (threadRes.rows.length === 0) {
      return res.status(404).json({ error: 'Email thread not found.' });
    }

    const thread = threadRes.rows[0];

    if (thread.status !== 'pending_approval') {
      return res.status(400).json({ error: `Cannot edit email with status '${thread.status}'` });
    }

    await pool.query(
      `UPDATE email_threads
       SET subject = COALESCE($1, subject),
           edited_body = $2,
           created_at = NOW()
       WHERE id = $3`,
      [subject, body, id]
    );

    await pool.query(
      'INSERT INTO activity_log (event_type, contact_id, message) VALUES ($1, $2, $3)',
      ['email_edited_manual', thread.contact_id, 'Email draft edited manually by user']
    );

    res.json({ message: 'Email draft updated successfully.' });
  } catch (err) {
    console.error('[approvalApi] POST /:id/edit failed:', err.message);
    res.status(500).json({ error: err.message });
  }
});

router.post('/:id/regenerate', async (req, res) => {
  const { id } = req.params;

  try {
    const threadRes = await pool.query(
      'SELECT contact_id, status, email_type FROM email_threads WHERE id = $1',
      [id]
    );

    if (threadRes.rows.length === 0) {
      return res.status(404).json({ error: 'Email thread not found.' });
    }

    const thread = threadRes.rows[0];

    if (thread.status !== 'pending_approval') {
      return res.status(400).json({ error: `Cannot regenerate email with status '${thread.status}'` });
    }

    const contactRes = await pool.query(
      'SELECT company_id FROM contacts WHERE id = $1',
      [thread.contact_id]
    );

    const contact = contactRes.rows[0];

    await pool.query('DELETE FROM email_threads WHERE id = $1', [id]);

    await addJob(QUEUE_NAMES.EMAIL_GENERATION, 'generate-email', {
      contactId: thread.contact_id,
      companyId: contact.company_id,
    });

    await pool.query(
      'INSERT INTO activity_log (event_type, contact_id, message) VALUES ($1, $2, $3)',
      ['email_regenerating', thread.contact_id, `Triggered AI regeneration of ${thread.email_type} email`]
    );

    res.json({ message: 'AI email regeneration task queued successfully.' });
  } catch (err) {
    console.error('[approvalApi] POST /:id/regenerate failed:', err.message);
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;