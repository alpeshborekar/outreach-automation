'use strict';

const express = require('express');
const router = express.Router();
const pool = require('../db/pool');
const config = require('../config');
const { addJob, QUEUE_NAMES, getQueueStats } = require('../queues');

router.post('/start', async (req, res) => {
  const { contacts } = req.body;

  if (!contacts || !Array.isArray(contacts) || contacts.length === 0) {
    return res.status(400).json({ error: 'No contacts provided to start campaign.' });
  }

  const client = await pool.connect();
  const addedContacts = [];
  const errors = [];

  try {
    await client.query('BEGIN');

    for (const c of contacts) {
      try {
        const name = String(c.name || '').trim();
        const email = String(c.email || '').toLowerCase().trim();
        const role = String(c.role || '').trim();
        const companyName = String(c.company || '').trim();
        const website = String(c.companyWebsite || '').trim();

        if (!email || !name) {
          errors.push({ email, error: 'Missing name or email' });
          continue;
        }

        let companyId;
        const compSelect = await client.query('SELECT id FROM companies WHERE LOWER(name) = LOWER($1)', [companyName]);

        if (compSelect.rows.length > 0) {
          companyId = compSelect.rows[0].id;
        } else {
          const compInsert = await client.query(
            'INSERT INTO companies (name, website, created_at) VALUES ($1, $2, NOW()) RETURNING id',
            [companyName, website]
          );
          companyId = compInsert.rows[0].id;
        }

        const isHighValue = config.highValueRoles.some(hvRole => role.toLowerCase().includes(hvRole));
        const priority = isHighValue ? 'high-value' : 'normal';

        let contactId;
        const contactSelect = await client.query('SELECT id FROM contacts WHERE email = $1', [email]);

        if (contactSelect.rows.length > 0) {
          contactId = contactSelect.rows[0].id;
          await client.query(
            "UPDATE contacts SET name = $1, role = $2, company_id = $3, status = 'pending', priority = $4, updated_at = NOW() WHERE id = $5",
            [name, role, companyId, priority, contactId]
          );
        } else {
          const contactInsert = await client.query(
            "INSERT INTO contacts (name, email, role, company_id, status, priority, created_at) VALUES ($1, $2, $3, $4, 'pending', $5, NOW()) RETURNING id",
            [name, email, role, companyId, priority]
          );
          contactId = contactInsert.rows[0].id;
        }

        await client.query(
          `INSERT INTO outreach_status (contact_id, is_complete)
           VALUES ($1, FALSE)
           ON CONFLICT (contact_id) DO UPDATE SET is_complete = FALSE, stop_reason = NULL, replied_at = NULL, updated_at = NOW()`,
          [contactId]
        );

        addedContacts.push({ contactId, companyId, name, email, companyName, website });

      } catch (err) {
        errors.push({ email: c.email, error: err.message });
      }
    }

    await client.query('COMMIT');

    for (const item of addedContacts) {
      await addJob(QUEUE_NAMES.RESEARCH, 'company-research', {
        contactId: item.contactId,
        companyId: item.companyId,
        companyName: item.companyName,
        website: item.website,
      });

      await pool.query(
        "INSERT INTO activity_log (event_type, contact_id, message) VALUES ('campaign_queued', $1, $2)",
        [item.contactId, `Outreach campaign initialized and research queued for ${item.name} (${item.email})`]
      );
    }

    res.json({
      message: `Successfully initialized outreach for ${addedContacts.length} contacts.`,
      addedCount: addedContacts.length,
      errors,
    });

  } catch (err) {
    await client.query('ROLLBACK');
    console.error('[campaignApi] Failed to start campaign:', err.message);
    res.status(500).json({ error: 'Failed to start campaign: ' + err.message });
  } finally {
    client.release();
  }
});

router.get('/status', async (req, res) => {
  try {
    const stats = await getQueueStats();
    res.json(stats);
  } catch (err) {
    console.error('[campaignApi] GET /status failed:', err.message);
    res.status(500).json({ error: err.message });
  }
});

router.post('/pause', async (req, res) => {
  try {
    await pool.query('UPDATE campaign_settings SET campaign_paused = TRUE WHERE id = 1');
    res.json({ message: 'Campaign execution paused successfully.' });
  } catch (err) {
    console.error('[campaignApi] POST /pause failed:', err.message);
    res.status(500).json({ error: err.message });
  }
});

router.post('/resume', async (req, res) => {
  try {
    await pool.query('UPDATE campaign_settings SET campaign_paused = FALSE WHERE id = 1');
    res.json({ message: 'Campaign execution resumed successfully.' });
  } catch (err) {
    console.error('[campaignApi] POST /resume failed:', err.message);
    res.status(500).json({ error: err.message });
  }
});

router.post('/reset-daily-limit', async (req, res) => {
  try {
    await pool.query('UPDATE campaign_settings SET emails_sent_today = 0 WHERE id = 1');
    res.json({ message: 'Daily email counter reset successfully.' });
  } catch (err) {
    console.error('[campaignApi] POST /reset-daily-limit failed:', err.message);
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;