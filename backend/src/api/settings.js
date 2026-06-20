'use strict';

const express = require('express');
const router = express.Router();
const pool = require('../db/pool');

router.get('/', async (req, res) => {
  try {
    const result = await pool.query('SELECT * FROM campaign_settings WHERE id = 1');
    if (result.rows.length === 0) {
      const defaultSettings = await pool.query(
        `INSERT INTO campaign_settings (id, auto_send_enabled, daily_send_limit, emails_sent_today, campaign_paused, manual_review_high_value)
         VALUES (1, FALSE, 30, 0, FALSE, TRUE)
         RETURNING *`
      );
      return res.json(defaultSettings.rows[0]);
    }
    res.json(result.rows[0]);
  } catch (err) {
    console.error('[settingsApi] GET / failed:', err.message);
    res.status(500).json({ error: err.message });
  }
});

router.put('/', async (req, res) => {
  const { auto_send_enabled, daily_send_limit, campaign_paused } = req.body;

  try {
    const query = `
      INSERT INTO campaign_settings (id, auto_send_enabled, daily_send_limit, campaign_paused, updated_at)
      VALUES (1, $1, $2, $3, NOW())
      ON CONFLICT (id)
      DO UPDATE SET
        auto_send_enabled = COALESCE($1, campaign_settings.auto_send_enabled),
        daily_send_limit = COALESCE($2, campaign_settings.daily_send_limit),
        campaign_paused = COALESCE($3, campaign_settings.campaign_paused),
        updated_at = NOW()
      RETURNING *
    `;
    const result = await pool.query(query, [auto_send_enabled, daily_send_limit, campaign_paused]);

    await pool.query(
      "INSERT INTO activity_log (event_type, message) VALUES ('settings_updated', $1)",
      [`Campaign settings updated: Auto-send=${result.rows[0].auto_send_enabled}, Daily Limit=${result.rows[0].daily_send_limit}`]
    );

    res.json(result.rows[0]);
  } catch (err) {
    console.error('[settingsApi] PUT / failed:', err.message);
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;