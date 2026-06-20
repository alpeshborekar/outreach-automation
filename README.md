# 🚀 Outreach OS — AI-Powered Internship Outreach System

**Fully automated, AI-driven internship outreach for Alpesh Borekar.**

---

## 📋 Features

- 📄 **Resume Parsing** — Upload PDF, AI extracts skills/projects/technologies
- 📊 **Contact Management** — Upload CSV/Excel with Name, Email, Role, Company, Website
- 🔍 **Company Research** — AI researches each company automatically
- 🤖 **AI Email Generation** — Personalized emails using OpenAI GPT-4o
- ✅ **Manual Approval Queue** — Review, edit, or reject every email before it sends
- 📬 **Gmail Integration** — Send with your Gmail account, track replies via inbox polling
- 🔄 **Follow-up Automation** — Day +3 and Day +7 follow-ups, auto-cancelled on reply
- 📈 **Live Dashboard** — Real-time stats, reply tracking, activity feed
- 🛡️ **Safety Controls** — Daily limits, bounce detection, duplicate prevention

---

## 🏗️ Tech Stack

| Layer | Technology |
|---|---|
| Backend | Node.js 20 + Express.js |
| Frontend | React 18 + Vite |
| Database | PostgreSQL 15 |
| Queue | Redis 7 + BullMQ |
| Email | Gmail API (OAuth2) |
| AI | OpenAI GPT-4o |
| Resume | pdf-parse |
| Contacts | papaparse + xlsx |

---

## ⚡ Quick Start

### 1. Prerequisites

- [Node.js 20+](https://nodejs.org/)
- [Docker Desktop](https://www.docker.com/products/docker-desktop/)
- Google Cloud Project with Gmail API enabled
- OpenAI API key

### 2. Start Database & Redis

```bash
docker-compose up -d
```

This starts:
- PostgreSQL on `localhost:5432`
- Redis on `localhost:6379`
- Redis Commander UI on `http://localhost:8081`

### 3. Configure Backend

```bash
cd backend
cp .env.example .env
```

Edit `.env` with your credentials:

```env
DATABASE_URL=postgresql://outreach_user:outreach_pass@localhost:5432/outreach_db
REDIS_URL=redis://localhost:6379
OPENAI_API_KEY=sk-...
GMAIL_CLIENT_ID=...
GMAIL_CLIENT_SECRET=...
GMAIL_USER=your.email@gmail.com
```

### 4. Install & Migrate

```bash
cd backend
npm install
npm run migrate
```

### 5. Start Backend

```bash
npm run dev
# Backend running on http://localhost:5000
```

### 6. Start Frontend

```bash
cd frontend
npm install
npm run dev
# Dashboard running on http://localhost:3000
```

---

## 🔐 Gmail API Setup

1. Go to [Google Cloud Console](https://console.cloud.google.com/)
2. Create a new project
3. Enable **Gmail API**
4. Create OAuth 2.0 credentials (Desktop app)
5. Download credentials JSON
6. Visit `http://localhost:5000/api/auth/gmail/url` in your browser
7. Authorize the app
8. Copy the `refresh_token` from the response into your `.env`

> **Scopes needed:**
> - `https://www.googleapis.com/auth/gmail.send`
> - `https://www.googleapis.com/auth/gmail.readonly`

---

## 📁 Folder Structure

```
outreach-system/
├── backend/
│   ├── src/
│   │   ├── api/          # Express route handlers
│   │   ├── workers/      # BullMQ job processors
│   │   ├── queues/       # Queue definitions
│   │   ├── services/     # Core business logic
│   │   ├── db/           # Schema + pool
│   │   ├── config/       # Environment config
│   │   └── app.js        # Entry point
│   ├── uploads/          # Resume + temp files
│   └── .env.example
├── frontend/
│   └── src/
│       ├── pages/        # Route pages
│       ├── components/   # Reusable UI
│       └── hooks/        # Custom React hooks
└── docker-compose.yml
```

---

## 📊 Database Tables

| Table | Purpose |
|---|---|
| `contacts` | All outreach targets |
| `companies` | Company research data |
| `email_threads` | Draft + sent emails |
| `follow_ups` | Scheduled follow-ups |
| `replies` | Received replies |
| `outreach_status` | Per-contact outreach summary |
| `campaign_settings` | Global campaign config |
| `activity_log` | Full audit trail |

---

## 🔄 Workflow

```
Upload Resume + CSV
       ↓
Research Companies (AI)
       ↓
Generate Personalized Emails (AI)
       ↓
Manual Approval Queue ← Review / Edit / Reject / Regenerate
       ↓ Approved
Gmail API → Send Email
       ↓
Schedule Follow-up (Day +3)
       ↓
Gmail Inbox Polling (every 5 min)
  ├── Reply detected → Cancel follow-ups, notify dashboard
  └── No reply → Send Follow-up #1 (Day +3), Follow-up #2 (Day +7)
```

---

## 🛡️ Safety Rules

- **High-value contacts** (Founders, CEOs, CTOs, etc.) → **ALWAYS** require manual approval
- **Daily limit**: 30 emails/day (configurable)
- **Max follow-ups**: 2 (Day +3, Day +7)
- **Duplicate prevention**: Unique email constraint
- **Bounce detection**: Gmail API error tracking
- **Pause/Resume**: Stop all queues instantly

---

## 🌐 API Endpoints

| Method | Path | Description |
|---|---|---|
| POST | /api/upload/resume | Upload PDF resume |
| POST | /api/upload/contacts | Upload CSV/Excel contacts |
| POST | /api/campaign/start | Start outreach campaign |
| GET | /api/approval/pending | Get emails awaiting approval |
| POST | /api/approval/:id/approve | Approve email |
| POST | /api/approval/:id/reject | Reject email |
| POST | /api/approval/:id/edit | Edit email |
| POST | /api/approval/:id/regenerate | Regenerate with AI |
| GET | /api/dashboard/stats | Dashboard statistics |
| GET | /api/dashboard/activity | Recent activity log |
| PUT | /api/settings | Update settings |
| GET | /api/auth/gmail/url | Get Gmail OAuth URL |

---

## 📧 Email Templates

### Initial Outreach
- **Subject**: `Software Engineering Internship Opportunity at [Company]`
- **Tone**: Adapted per role (Engineer / HR / Founder / Manager)

### Follow-up
- **Subject**: `Re: [Original Subject]`
- **Sent**: 3 days after initial (if no reply)
- **Final**: 7 days after follow-up #1 (if still no reply)

---

## 🚨 Environment Variables

See `backend/.env.example` for the full list of required variables.

---

## 📬 Contact

**Alpesh Borekar**
- Portfolio: https://portfolio-alpesh.vercel.app/
- GitHub: https://github.com/alpeshborekar
