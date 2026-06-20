'use strict';

const express = require('express');
const router = express.Router();
const gmailService = require('../services/gmailService');
const config = require('../config');

router.get('/gmail/url', (req, res) => {
  try {
    const url = gmailService.getAuthUrl();
    res.json({ url });
  } catch (err) {
    console.error('[authApi] GET /gmail/url failed:', err.message);
    res.status(500).json({ error: err.message });
  }
});

router.get('/gmail/callback', async (req, res) => {
  const { code } = req.query;

  if (!code) {
    return res.status(400).send('Missing authorization code');
  }

  try {
    const tokens = await gmailService.exchangeCode(code);
    console.log('[authApi] Gmail Authentication successful!');

    res.redirect(`${config.frontend.url}/settings?auth=success`);
  } catch (err) {
    console.error('[authApi] OAuth Callback failed:', err.message);
    res.redirect(`${config.frontend.url}/settings?auth=failed&error=${encodeURIComponent(err.message)}`);
  }
});

router.get('/gmail/status', async (req, res) => {
  try {
    const authenticated = await gmailService.isAuthenticated();
    res.json({ authenticated });
  } catch (err) {
    console.error('[authApi] GET /gmail/status failed:', err.message);
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;