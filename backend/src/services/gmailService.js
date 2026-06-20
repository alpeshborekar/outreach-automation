'use strict';

const { google } = require('googleapis');
const fs         = require('fs');
const path       = require('path');
const config     = require('../config');

const TOKEN_FILE = path.join(__dirname, '../../uploads/gmail-token.json');

function createOAuth2Client() {
  const oauth2Client = new google.auth.OAuth2(
    config.gmail.clientId,
    config.gmail.clientSecret,
    config.gmail.redirectUri,
  );

  let refreshToken = config.gmail.refreshToken;
  if (!refreshToken && fs.existsSync(TOKEN_FILE)) {
    try {
      const saved = JSON.parse(fs.readFileSync(TOKEN_FILE, 'utf8'));
      refreshToken = saved.refresh_token;
    } catch {
    }
  }

  if (refreshToken) {
    oauth2Client.setCredentials({ refresh_token: refreshToken });
  }

  oauth2Client.on('tokens', (tokens) => {
    if (tokens.refresh_token) {
      saveTokenToFile({ refresh_token: tokens.refresh_token });
      console.log('[gmailService] Refresh token updated and saved.');
    }
  });

  return oauth2Client;
}

function saveTokenToFile(tokens) {
  const dir = path.dirname(TOKEN_FILE);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(TOKEN_FILE, JSON.stringify(tokens, null, 2), 'utf8');
}

function toBase64Url(str) {
  return Buffer.from(str).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function buildRawMessage({ to, subject, body, fromAddress, inReplyTo, attachmentPath }) {
  const boundary = `----=_Part_${Date.now()}`;

  let raw = '';
  raw += `From: ${fromAddress}\r\n`;
  raw += `To: ${to}\r\n`;
  raw += `Subject: ${subject}\r\n`;
  raw += `MIME-Version: 1.0\r\n`;

  if (inReplyTo) {
    raw += `In-Reply-To: ${inReplyTo}\r\n`;
    raw += `References: ${inReplyTo}\r\n`;
  }

  if (attachmentPath && fs.existsSync(attachmentPath)) {
    const filename    = path.basename(attachmentPath);
    const fileContent = fs.readFileSync(attachmentPath).toString('base64');

    raw += `Content-Type: multipart/mixed; boundary="${boundary}"\r\n`;
    raw += `\r\n`;
    raw += `--${boundary}\r\n`;
    raw += `Content-Type: text/plain; charset="UTF-8"\r\n`;
    raw += `Content-Transfer-Encoding: 7bit\r\n`;
    raw += `\r\n`;
    raw += `${body}\r\n`;
    raw += `\r\n`;
    raw += `--${boundary}\r\n`;
    raw += `Content-Type: application/pdf; name="${filename}"\r\n`;
    raw += `Content-Disposition: attachment; filename="${filename}"\r\n`;
    raw += `Content-Transfer-Encoding: base64\r\n`;
    raw += `\r\n`;
    raw += fileContent + '\r\n';
    raw += `--${boundary}--`;
  } else {
    raw += `Content-Type: text/plain; charset="UTF-8"\r\n`;
    raw += `\r\n`;
    raw += body;
  }

  return toBase64Url(raw);
}

async function sendEmail(to, subject, body, attachmentPath) {
  console.log('================================================');
  console.log('GMAIL SEND CALLED');
  console.log('TO:', to);
  console.log('SUBJECT:', subject);
  console.log('TIME:', new Date().toISOString());
  console.log('================================================');

  const auth = createOAuth2Client();
  const gmail = google.gmail({ version: 'v1', auth });

  const rawMsg = buildRawMessage({
    to,
    subject,
    body,
    fromAddress: config.gmail.user,
    attachmentPath,
  });

  const response = await gmail.users.messages.send({
    userId: 'me',
    requestBody: {
      raw: rawMsg,
    },
  });

  console.log('================================================');
  console.log('GMAIL RESPONSE RECEIVED');
  console.log('MESSAGE ID:', response.data.id);
  console.log('THREAD ID:', response.data.threadId);
  console.log('================================================');

  return {
    messageId: response.data.id,
    threadId: response.data.threadId,
  };
}

async function sendReply(to, subject, body, gmailThreadId, gmailMessageId, attachmentPath) {
  const auth   = createOAuth2Client();
  const gmail  = google.gmail({ version: 'v1', auth });

  const rawMsg = buildRawMessage({
    to,
    subject,
    body,
    fromAddress: config.gmail.user,
    inReplyTo:  gmailMessageId,
    attachmentPath,
  });

  const response = await gmail.users.messages.send({
    userId: 'me',
    requestBody: {
      raw:      rawMsg,
      threadId: gmailThreadId,
    },
  });

  return {
    messageId: response.data.id,
    threadId:  response.data.threadId,
  };
}

async function listRecentMessages(sinceDate) {
  const auth  = createOAuth2Client();
  const gmail = google.gmail({ version: 'v1', auth });

  const afterTimestamp = Math.floor(new Date(sinceDate).getTime() / 1000);
  const query          = `in:inbox after:${afterTimestamp}`;

  const response = await gmail.users.messages.list({
    userId:   'me',
    q:        query,
    maxResults: 50,
  });

  return response.data.messages || [];
}

async function getMessage(messageId) {
  const auth  = createOAuth2Client();
  const gmail = google.gmail({ version: 'v1', auth });

  const response = await gmail.users.messages.get({
    userId: 'me',
    id:     messageId,
    format: 'full',
  });

  return response.data;
}

function extractBodyFromMessage(message) {
  const payload = message.payload;
  if (!payload) return '';

  if (payload.body && payload.body.data) {
    return Buffer.from(payload.body.data, 'base64').toString('utf8');
  }

  const parts = payload.parts || [];
  for (const part of parts) {
    if (part.mimeType === 'text/plain' && part.body && part.body.data) {
      return Buffer.from(part.body.data, 'base64').toString('utf8');
    }
    if (part.parts) {
      for (const subPart of part.parts) {
        if (subPart.mimeType === 'text/plain' && subPart.body && subPart.body.data) {
          return Buffer.from(subPart.body.data, 'base64').toString('utf8');
        }
      }
    }
  }

  return message.snippet || '';
}

function getAuthUrl() {
  const auth = createOAuth2Client();
  return auth.generateAuthUrl({
    access_type: 'offline',
    prompt:      'consent',
    scope: [
      'https://www.googleapis.com/auth/gmail.send',
      'https://www.googleapis.com/auth/gmail.readonly',
    ],
  });
}

async function exchangeCode(code) {
  const auth           = createOAuth2Client();
  const { tokens }     = await auth.getToken(code);
  auth.setCredentials(tokens);

  if (tokens.refresh_token) {
    saveTokenToFile({ refresh_token: tokens.refresh_token });
    console.log('[gmailService] Refresh token saved to:', TOKEN_FILE);
  }

  return tokens;
}

async function isAuthenticated() {
  try {
    const auth  = createOAuth2Client();
    if (!auth.credentials || !auth.credentials.refresh_token) {
      return false;
    }
    const gmail = google.gmail({ version: 'v1', auth });
    await gmail.users.getProfile({ userId: 'me' });
    return true;
  } catch {
    return false;
  }
}

module.exports = {
  createOAuth2Client,
  sendEmail,
  sendReply,
  listRecentMessages,
  getMessage,
  extractBodyFromMessage,
  getAuthUrl,
  exchangeCode,
  isAuthenticated,
};