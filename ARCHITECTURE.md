# ServeOS Architecture

This document describes the architecture for the ServeOS workflow automation system.
It covers the full stack integration between Lovable, Gemini, Supabase, and n8n.

## Overview

ServeOS is a SaaS-style outreach automation platform for service businesses. It allows users to manage clients, generate AI-powered outreach drafts, and create automated follow-up workflows.

The system is built as a modern web application with a React/Tailwind frontend, Supabase backend, AI webhook orchestration through n8n, and optional deployment hooks via Lovable tooling.

## Core Components

- **Frontend**: React + Vite + TanStack Start
- **UI**: Tailwind CSS, Radix UI, Lucide icons, Sonner notifications
- **Data & Auth**: Supabase Auth, Database, Realtime
- **Workflow Orchestration**: n8n webhook flows for AI generation
- **AI**: Google Gemini via n8n LangChain nodes
- **Build / Deployment**: Lovable Vite plugin integration

## High-Level Architecture

```mermaid
flowchart TD
  A[User Browser] -->|HTTP/WS| B[Frontend App (Vite/React)]
  B -->|Supabase SDK| C[Supabase Auth + DB]
  B -->|Webhook POST| D[n8n Workflow]
  D -->|AI Prompt| E[Gemini / Google PaLM]
  D -->|Supabase REST| C
  C -->|Realtime events| B
  B -->|LocalStorage| F[Webhook URL config]
```

## Component Responsibilities

### Frontend App

- Authenticates users through Supabase
- Renders client dashboard, outreach drafts, and follow-up boards
- Stores configured n8n webhook URL in browser localStorage
- Initiates AI content generation via webhook calls
- Submits generated drafts to Supabase
- Displays realtime updates using Supabase realtime channels

### Supabase

- Handles user authentication and session management
- Stores clients, outreach drafts, follow-ups, and activity logs
- Provides secure database access with Row Level Security (RLS)
- Publishes realtime change notifications to browser clients

### n8n Workflow

The workflow export in `Backend/Workflow 1 - Generate_outreach_draft & Follow_Ups.json` contains:

1. `Webhook` node: receives client context from the frontend
2. `Fetch Client` node: reads client details from Supabase via REST
3. `Google Gemini Chat Model` node: generates outreach content
4. `Clean Draft` node: normalizes AI output
5. `Store Outreach Draft` node: writes the generated draft back to Supabase
6. `Generate Follow Up` node: generates follow-up suggestions from outreach content
7. `Store Follow Up` node: inserts follow-up tasks into Supabase

### Gemini / AI Layer

- The n8n workflow uses Google Gemini via `@n8n/n8n-nodes-langchain.lmChatGoogleGemini`
- Prompts are dynamically composed using client metadata and outreach context
- AI output is normalized and stored as structured outreach content

### Lovable Integration

- `Frontend/vite.config.ts` is based on `@lovable.dev/vite-tanstack-config`
- Lovable provides the Vite plugin chain for TanStack Start, Cloudflare compatibility, and environment injection
- This enables a smoother deployment path to platforms that support the Lovable ecosystem

## Data Flow

### Generate Outreach Draft

```mermaid
sequenceDiagram
  participant U as User
  participant F as Frontend
  participant S as Supabase
  participant N as n8n
  participant G as Gemini

  U->>F: Click "Generate Outreach"
  F->>F: read webhook URL from localStorage
  F->>N: POST /webhook with client + user context
  N->>S: GET client details via Supabase REST
  N->>G: AI prompt for outreach draft
  G-->>N: generated subject/body
  N->>N: normalize output
  N->>S: POST outreach_drafts record
  S-->>F: realtime update
  F-->>U: show draft created
```

### Generate Follow-Up

```mermaid
sequenceDiagram
  participant U as User
  participant F as Frontend
  participant S as Supabase
  participant N as n8n
  participant G as Gemini

  U->>F: Trigger follow-up generation
  F->>N: POST webhook with follow-up context
  N->>S: GET client metadata if needed
  N->>G: AI prompt for follow-up copy
  G-->>N: generated follow-up text
  N->>S: POST follow_ups record
  S-->>F: realtime follow-up list update
  F-->>U: show task created
```

## Workflow Details

### Dashboard / Utility Flow

- The dashboard page reads:
  - client list
  - follow-up queue
  - active outreach draft count
- It also exposes a webhook configuration panel to set the n8n endpoint
- When a user clicks a CTA like `Re-Engage`, the app sends request context to n8n

### Outreach Page Flow

- Shows current outreach drafts from Supabase
- Enables editing and archiving drafts
- Uses Supabase realtime channels to keep UI in sync

### Follow-Ups Page Flow

- Shows pending follow-up tasks and due dates
- Uses a browser-side webhook URL to generate follow-ups through n8n
- Stores webhook URL in localStorage for persistence per user environment

## Supabase Integration Points

### Client-Side SDK

- `Frontend/src/integrations/supabase/client.ts`
- Uses `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`
- Used for authenticated operations and realtime subscriptions

### Server-Side Admin SDK

- `Frontend/src/integrations/supabase/client.server.ts`
- Uses `SUPABASE_SERVICE_ROLE_KEY`
- Intended for privileged server-side operations only

## Environment Configuration

The architecture expects the following environment variables:

- `SUPABASE_URL`
- `SUPABASE_PUBLISHABLE_KEY`
- `SUPABASE_SERVICE_ROLE_KEY`
- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_PUBLISHABLE_KEY`
- `VITE_SUPABASE_PROJECT_ID`
- `GEMINI_API_KEY` (optional; used by n8n to authenticate AI calls)
- `N8N_WEBHOOK_URL` (if storing webhook config in env rather than browser)

## Security and Secrets

- Supabase service role key must only be used in server-side contexts
- The frontend only receives publishable Supabase keys
- n8n webhook URLs are stored in browser localStorage by default
- `.env.example` contains placeholders for all required keys
- `.gitignore` excludes `.env` and other local secrets

## Deployment Notes

- Lovable is used for Vite configuration and provides compatibility with Cloudflare-style server builds
- The frontend can be deployed as static assets or as a server-rendered app depending on the chosen host
- n8n can run as a separate automation service with the workflow import from `Backend/Workflow 1 - Generate_outreach_draft & Follow_Ups.json`
- Supabase is the single source of truth for auth, data, and realtime updates

## Diagram Summary

```mermaid
flowchart LR
  subgraph Browser
    U[User]
    F[React UI]
  end

  subgraph Backend
    S[Supabase]
    N[n8n]
    G[Gemini AI]
  end

  U --> F
  F --> S
  F --> N
  N --> G
  N --> S
  S --> F
```

## File Map

- `Frontend/vite.config.ts` — Lovable-enabled Vite configuration
- `Frontend/src/integrations/supabase/client.ts` — client-side Supabase SDK wrapper
- `Frontend/src/integrations/supabase/client.server.ts` — server-side admin Supabase client
- `Frontend/src/routes/_app.dashboard.tsx` — dashboard, webhook configuration, AI workflow entrypoint
- `Frontend/src/routes/_app.outreach.tsx` — outreach drafts page
- `Frontend/src/routes/_app.follow-ups.tsx` — follow-up generation page
- `Frontend/src/lib/outreach.ts` — webhook helper and AI context payload builder
- `Backend/Workflow 1 - Generate_outreach_draft & Follow_Ups.json` — n8n workflow definition

## Future Architecture Opportunities

- Add an API gateway layer for secure webhook management
- Move webhook storage from localStorage to a user profile setting in Supabase
- Add a server-side function to proxy AI calls and avoid client-exposed webhook URLs
- Add support for multiple AI providers (Gemini, OpenAI, Anthropic)
- Add a dedicated `n8n` service diagram and deployment guide

---

This architecture intentionally separates user-facing frontend, realtime database sync, and AI-driven workflow orchestration into distinct, composable layers. It is optimized for rapid iteration, security, and transparency in a portfolio-grade SaaS project.
