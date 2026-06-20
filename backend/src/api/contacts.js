'use strict';

const express = require('express');
const router = express.Router();
const pool = require('../db/pool');

router.get('/', async (req, res) => {
  try {
    const query = `
      SELECT c.*, comp.name AS company_name, comp.website AS company_website,
             os.initial_sent_at, os.followup1_sent_at, os.followup2_sent_at,
             os.replied_at, os.is_complete, os.stop_reason
      FROM contacts c
      LEFT JOIN companies comp ON comp.id = c.company_id
      LEFT JOIN outreach_status os ON os.contact_id = c.id
      ORDER BY c.created_at DESC
    `;
    const result = await pool.query(query);
    res.json(result.rows);
  } catch (err) {
    console.error('[contactsApi] GET / failed:', err.message);
    res.status(500).json({ error: err.message });
  }
});

router.get('/:id', async (req, res) => {
  const { id } = req.params;

  try {
    const contactRes = await pool.query(
      `SELECT c.*, comp.name AS company_name, comp.website AS company_website
       FROM contacts c
       LEFT JOIN companies comp ON comp.id = c.company_id
       WHERE c.id = $1`,
      [id]
    );

    if (contactRes.rows.length === 0) {
      return res.status(404).json({ error: 'Contact not found' });
    }

    const threadsRes = await pool.query(
      'SELECT id, subject, status, email_type, sent_at FROM email_threads WHERE contact_id = $1 ORDER BY created_at ASC',
      [id]
    );

    const repliesRes = await pool.query(
      'SELECT id, snippet, sentiment, received_at FROM replies WHERE contact_id = $1 ORDER BY received_at DESC',
      [id]
    );

    const followupsRes = await pool.query(
      'SELECT id, follow_up_number, scheduled_for, status FROM follow_ups WHERE contact_id = $1 ORDER BY follow_up_number ASC',
      [id]
    );

    res.json({
      contact: contactRes.rows[0],
      threads: threadsRes.rows,
      replies: repliesRes.rows,
      followups: followupsRes.rows,
    });
  } catch (err) {
    console.error('[contactsApi] GET /:id failed:', err.message);
    res.status(500).json({ error: err.message });
  }
});

router.patch('/:id/status', async (req, res) => {
  const { id } = req.params;
  const { status } = req.body;

  const validStatuses = ['pending', 'approved', 'sent', 'replied', 'rejected', 'bounced', 'completed'];
  if (!validStatuses.includes(status)) {
    return res.status(400).json({ error: `Invalid status. Must be one of: ${validStatuses.join(', ')}` });
  }

  try {
    const result = await pool.query(
      'UPDATE contacts SET status = $1, updated_at = NOW() WHERE id = $2 RETURNING *',
      [status, id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Contact not found' });
    }

    if (['replied', 'rejected', 'bounced', 'completed'].includes(status)) {
      await pool.query(
        "UPDATE follow_ups SET status = 'cancelled' WHERE contact_id = $1 AND status = 'scheduled'",
        [id]
      );
    }

    await pool.query(
      'INSERT INTO activity_log (event_type, contact_id, message) VALUES ($1, $2, $3)',
      ['manual_status_change', id, `Manually updated status of ${result.rows[0].email} to '${status}'`]
    );

    res.json(result.rows[0]);
  } catch (err) {
    console.error('[contactsApi] PATCH /:id/status failed:', err.message);
    res.status(500).json({ error: err.message });
  }
});

router.delete('/:id', async (req, res) => {
  const { id } = req.params;

  try {
    await pool.query('DELETE FROM replies WHERE contact_id = $1', [id]);
    await pool.query('DELETE FROM follow_ups WHERE contact_id = $1', [id]);
    await pool.query('DELETE FROM email_threads WHERE contact_id = $1', [id]);
    await pool.query('DELETE FROM outreach_status WHERE contact_id = $1', [id]);
    await pool.query('DELETE FROM activity_log WHERE contact_id = $1', [id]);

    const result = await pool.query('DELETE FROM contacts WHERE id = $1 RETURNING *', [id]);

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Contact not found' });
    }

    res.json({ message: `Successfully deleted contact ${result.rows[0].email}` });
  } catch (err) {
    console.error('[contactsApi] DELETE /:id failed:', err.message);
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;