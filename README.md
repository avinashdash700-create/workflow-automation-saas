# ServeOS

> AI-powered outreach automation for service businesses.

## Product Overview

ServeOS is a SaaS portfolio project built to automate client outreach, follow-ups, and CRM workflows with AI-driven drafts and Supabase-backed persistence. It combines a polished React/Tailwind frontend with Supabase authentication, real-time data sync, and webhook-based AI generation for outreach and follow-up content.

## Problem Solved

Many service founders lose momentum because client follow-ups are manual, repetitive, and hard to track. ServeOS solves:

- stale or forgotten follow-ups
- inconsistent outreach quality
- slow client segmentation
- manual CRM entry and draft creation

## Solution Architecture

ServeOS is designed as a modern, full-stack SaaS MVP:

- React + Vite frontend for fast UI and interaction
- Supabase for auth, database, and realtime data
- n8n workflow configuration for AI webhook generation
- AI content generation via webhook integration

### Architecture Diagram

```mermaid
flowchart LR
  UI[React + TanStack Start UI]
  UI -->|Supabase JS| DB[Supabase Database & Auth]
  UI -->|Webhook calls| WEB[n8n Webhook]
  WEB -->|AI prompt| AI[Google Gemini / AI Model]
  DB -->|Realtime updates| UI
  UI -->|Track clients| DB
  UI -->|Generate drafts| WEB
  UI -->|Record activity| DB
```

## Features

- 🔐 Email/password authentication with Supabase
- 👥 Client management with tags, notes, and contact history
- ✉️ AI-generated outreach drafts for faster prospect communication
- 📝 Follow-up workflow generation via webhook integration
- 📈 Real-time dashboards and client activity tracking
- 📁 Archiving and status updates for outreach drafts
- ⚡ Local webhook configuration for n8n integration

## Workflow Explanation

1. **Sign in / sign up** using Supabase auth.
2. **Add and manage clients** in the Clients dashboard.
3. **Generate outreach drafts** from client context in the Outreach page.
4. **Configure a webhook** for `n8n`/AI integration.
5. **Create follow-up tasks** and generate follow-up copy automatically.
6. **Archive or mark drafts as sent**, log actions to Supabase activity history.

## Tech Stack

- Frontend: React 19, Vite, TypeScript, Tailwind CSS
- UI: Radix UI, Lucide, Sonner notifications, TanStack React Router
- Data: Supabase Auth, Database, Realtime channels
- Workflow: `Backend/Workflow 1 - Generate_outreach_draft & Follow_Ups.json` (n8n)
- AI: webhook-driven AI prompt generation
- Deployment support: Cloudflare/Vercel-ready frontend setup

## Installation Steps

```bash
git clone https://github.com/avinashdash700-create/workflow-automation-saas.git
cd ServeOS/Frontend
npm install
npm run dev
```

> If you use Bun:

```bash
cd ServeOS/Frontend
bun install
bun run dev
```

## Environment Variables

Copy `.env.example` to `.env` and fill your own values.

```env
SUPABASE_URL=https://YOUR_SUPABASE_PROJECT.supabase.co
SUPABASE_PUBLISHABLE_KEY=YOUR_SUPABASE_PUBLISHABLE_KEY
SUPABASE_SERVICE_ROLE_KEY=YOUR_SUPABASE_SERVICE_ROLE_KEY
VITE_SUPABASE_URL=https://YOUR_SUPABASE_PROJECT.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=YOUR_SUPABASE_PUBLISHABLE_KEY
VITE_SUPABASE_PROJECT_ID=YOUR_SUPABASE_PROJECT_ID
GEMINI_API_KEY=YOUR_GEMINI_API_KEY
N8N_WEBHOOK_URL=https://YOUR_N8N_WEBHOOK_URL
```

## Screenshots

![Dashboard](Screenshots/ServeOS - Dashboard.png)

![Clients](Screenshots/ServeOS - ClientsPage.png)

![Outreach Drafts](Screenshots/ServeOS - Outreach_Drafts_Page.png)

> GIF demo files can be added under a `docs/gifs/` folder for richer portfolio presentation.

## Future Roadmap

- ✅ Core outreach + follow-up automation
- 🚀 Deploy as a production SaaS with Cloudflare Pages / Vercel
- 🤝 Team collaboration and shared workspaces
- 📊 Customer engagement analytics and revenue insights
- 🤖 Multi-model AI provider support (OpenAI, Gemini, Anthropic)
- 📩 Email/SMS channel automation and scheduled follow-ups

## Creator Information

**Avinash Dash**

- GitHub: https://github.com/avinashdash700-create
- Project: Workflow Automation SaaS

## License

MIT License
