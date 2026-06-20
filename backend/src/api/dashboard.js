'use strict';

const express = require('express');
const router = express.Router();
const pool = require('../db/pool');

router.get('/stats', async (req, res) => {
  try {
    const totalContactsRes = await pool.query('SELECT COUNT(*) FROM contacts');
    const totalContacts = parseInt(totalContactsRes.rows[0].count, 10);

    const sentCountRes = await pool.query("SELECT COUNT(*) FROM email_threads WHERE status = 'sent'");
    const emailsSent = parseInt(sentCountRes.rows[0].count, 10);

    const repliesCountRes = await pool.query('SELECT COUNT(*) FROM replies');
    const repliesReceived = parseInt(repliesCountRes.rows[0].count, 10);

    const pendingApprovalRes = await pool.query("SELECT COUNT(*) FROM email_threads WHERE status = 'pending_approval'");
    const pendingApproval = parseInt(pendingApprovalRes.rows[0].count, 10);

    const pendingFollowupsRes = await pool.query("SELECT COUNT(*) FROM follow_ups WHERE status = 'scheduled'");
    const pendingFollowups = parseInt(pendingFollowupsRes.rows[0].count, 10);

    const positiveCountRes = await pool.query(
      "SELECT COUNT(*) FROM replies WHERE sentiment IN ('positive', 'interview_request')"
    );
    const positiveResponses = parseInt(positiveCountRes.rows[0].count, 10);

    const interviewCountRes = await pool.query("SELECT COUNT(*) FROM replies WHERE sentiment = 'interview_request'");
    const interviewRequests = parseInt(interviewCountRes.rows[0].count, 10);

    const bouncedCountRes = await pool.query("SELECT COUNT(*) FROM contacts WHERE status = 'bounced'");
    const bouncedEmails = parseInt(bouncedCountRes.rows[0].count, 10);

    const settingsRes = await pool.query(
      'SELECT auto_send_enabled, daily_send_limit, emails_sent_today, campaign_paused FROM campaign_settings WHERE id = 1'
    );
    const settings = settingsRes.rows[0] || {
      auto_send_enabled: false,
      daily_send_limit: 30,
      emails_sent_today: 0,
      campaign_paused: false,
    };

    const replyRate = emailsSent > 0 ? Math.round((repliesReceived / emailsSent) * 100) : 0;

    res.json({
      totalContacts,
      emailsSent,
      repliesReceived,
      replyRate,
      pendingApproval,
      pendingFollowups,
      positiveResponses,
      interviewRequests,
      bouncedEmails,
      campaignPaused: settings.campaign_paused,
      emailsSentToday: settings.emails_sent_today,
      dailyLimit: settings.daily_send_limit,
      autoSendEnabled: settings.auto_send_enabled,
    });
  } catch (err) {
    console.error('[dashboardApi] GET /stats failed:', err.message);
    res.status(500).json({ error: err.message });
  }
});

router.get('/activity', async (req, res) => {
  try {
    const query = `
      SELECT al.*, c.name AS contact_name, c.email AS contact_email
      FROM activity_log al
      LEFT JOIN contacts c ON c.id = al.contact_id
      ORDER BY al.created_at DESC
      LIMIT 50
    `;
    const result = await pool.query(query);
    res.json(result.rows);
  } catch (err) {
    console.error('[dashboardApi] GET /activity failed:', err.message);
    res.status(500).json({ error: err.message });
  }
});

router.get('/replies', async (req, res) => {
  try {
    const query = `
      SELECT r.*, c.name AS contact_name, c.email AS contact_email, c.role AS contact_role,
             comp.name AS company_name
      FROM replies r
      JOIN contacts c ON c.id = r.contact_id
      LEFT JOIN companies comp ON comp.id = c.company_id
      ORDER BY r.received_at DESC
    `;
    const result = await pool.query(query);
    res.json(result.rows);
  } catch (err) {
    console.error('[dashboardApi] GET /replies failed:', err.message);
    res.status(500).json({ error: err.message });
  }
});

router.get('/follow-ups', async (req, res) => {
  try {
    const query = `
      SELECT fu.*, c.name AS contact_name, c.email AS contact_email,
             comp.name AS company_name
      FROM follow_ups fu
      JOIN contacts c ON c.id = fu.contact_id
      LEFT JOIN companies comp ON comp.id = c.company_id
      ORDER BY fu.scheduled_for ASC
    `;
    const result = await pool.query(query);
    res.json(result.rows);
  } catch (err) {
    console.error('[dashboardApi] GET /follow-ups failed:', err.message);
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;