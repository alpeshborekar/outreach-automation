'use strict';

require('dotenv').config();

function required(name) {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

function optional(name, defaultValue = '') {
  return process.env[name] || defaultValue;
}

const AI_PROVIDER = optional('AI_PROVIDER', 'openai');
const EMAIL_PROVIDER = optional('EMAIL_PROVIDER', 'gmail');

if (AI_PROVIDER === 'openai' && !process.env.OPENAI_API_KEY) {
  throw new Error('OPENAI_API_KEY is required when AI_PROVIDER=openai');
}
if (AI_PROVIDER === 'gemini' && !process.env.GEMINI_API_KEY) {
  throw new Error('GEMINI_API_KEY is required when AI_PROVIDER=gemini');
}

if (EMAIL_PROVIDER === 'resend' && !process.env.RESEND_API_KEY) {
  throw new Error('RESEND_API_KEY is required when EMAIL_PROVIDER=resend');
}

const config = {
  port: parseInt(optional('PORT', '5000'), 10),

  database: {
    url: required('DATABASE_URL'),
  },

  redis: {
    url: optional('REDIS_URL', 'redis://localhost:6379'),
  },

  ai: {
    provider: AI_PROVIDER,
    openaiApiKey: optional('OPENAI_API_KEY'),
    geminiApiKey: optional('GEMINI_API_KEY'),
    openaiModel: optional('OPENAI_MODEL', 'gpt-4o'),
    geminiModel: optional('GEMINI_MODEL', 'gemini-1.5-flash'),
  },

  gmail: {
    clientId: optional('GMAIL_CLIENT_ID'),
    clientSecret: optional('GMAIL_CLIENT_SECRET'),
    refreshToken: optional('GMAIL_REFRESH_TOKEN'),
    user: optional('GMAIL_USER'),
    redirectUri: optional('GMAIL_REDIRECT_URI', 'http://localhost:5000/api/auth/gmail/callback'),
  },

  resend: {
    apiKey: optional('RESEND_API_KEY'),
  },

  email: {
    provider: EMAIL_PROVIDER,
  },

  frontend: {
    url: optional('FRONTEND_URL', 'http://localhost:3000'),
  },

  campaign: {
    dailySendLimit: parseInt(optional('DAILY_SEND_LIMIT', '30'), 10),
    replyPollIntervalMinutes: parseInt(optional('REPLY_POLL_INTERVAL_MINUTES', '5'), 10),
  },

  highValueRoles: [
    'founder',
    'ceo',
    'cto',
    'co-founder',
    'cofounder',
    'vp engineering',
    'engineering manager',
    'director',
    'team lead',
    'vp of engineering',
  ],
};

module.exports = config;