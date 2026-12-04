# BaseWise — AI-Powered Database Intelligence Platform

Query, understand, and analyze relational databases in **plain English**. Ask in one notebook and BaseWise chooses between the SQL pipeline and computational analysis. Results can include an explanation, inspectable SQL, a table, and an interactive chart.

## What It Does

- **Natural Language → SQL** — ask questions like *"show me revenue by region for the last quarter"* and get back SQL, a plain-English explanation, a confidence score, and the results.
- **Self-Rechecking** — every query goes through a second LLM pass that critiques the generated SQL against the schema and the original question before it executes (misjoins, wrong filters, misread intent are caught early).
- **Confidence Scoring** — each answer carries a `high` / `medium` / `low` confidence label derived from the LLM's own self-assessment *plus* real execution signals (did it run cleanly, does the result shape look sane).
- **Computational analysis** — ask for forecasts, regressions, or specialized charts in the same notebook. The backend runs the computation in a sandbox and returns an explanation and structured results.
- **Multi-Turn Conversations** — follow up naturally ("now filter that by region"). Each database has searchable conversation history for SQL questions and analyses.
- **Olive & Clay workspace** — browse the schema beside the notebook, expand and copy generated SQL, and filter, sort, or export tabular results. Choose **Simple** or **Detailed** per request. Use **Settings** to adjust the theme and text size. See the [UI brief](UI_CONTEXT.md).
- **Audit Trail** — every executed statement (reads, writes, and DDL) is logged to `query_runs`, including rows affected and execution time.

## Architecture

```
┌─────────────┐      HTTPS/SSE       ┌──────────────┐
│  Frontend   │ ───────────────────▶ │   Backend    │
│ React + Vite│ ◀─────────────────── │ FastAPI      │
└─────────────┘  structured JSON     └──────┬───────┘
                                            │
          ┌────────────┬────────────────────┼─────────────────┬──────────────┐
          ▼            ▼                    ▼                 ▼              ▼
   ┌───────────┐ ┌───────────┐      ┌─────────────┐    ┌────────────┐ ┌───────────┐
   │ LLM (Groq │ │ LLM (Gemini│      │ E2B Sandbox │    │ Supabase   │ │ Linked    │
   │ gpt-oss-  │ │ fallback)  │      │ executes    │    │ Postgres   │ │ Databases │
   │ 120b)     │ │            │      │ LLM-written │    │ (BaseWise  │ │ (user-    │
   └───────────┘ └───────────┘      │ Python code │    │  own data) │ │ supplied) │
                                     └─────────────┘    └────────────┘ └───────────┘
```

### Core design decisions

1. **Hardcoded connection, sandboxed everything else.** Connecting to a database and extracting its schema (tables, columns, foreign keys) is deterministic code built once with SQLAlchemy. Everything downstream — running queries, generating plots, analyzing data — runs as **LLM-written Python code inside an E2B sandbox** (e2b.dev), which is what lets the platform generalize to new database types without a combinatorial explosion of per-database code.
2. **Hand-rolled agent loop, not LangChain.** The NL→SQL pipeline is a small set of custom steps with explicit retry/fallback logic, tuned for free-tier LLM rate limits. No framework abstraction layer to fight.
3. **Credential encryption at rest.** Database connection strings are encrypted with Fernet (symmetric, server-held key) before storage — a completely separate mechanism from the JWT session tokens. Decrypted credentials exist only transiently in memory, scoped to a single sandbox invocation, and are never logged or sent to the LLM.
4. **Interactive charts.** The sandbox returns structured data, which the notebook renders with Bklit UI and Recharts. BaseWise supports 23 chart types, including stacked bars, step lines, range bands, funnels, bubbles, treemaps, radar charts, and heatmaps.

With the frontend running, open [the chart gallery](http://localhost:5173/#/chart-preview) to see working examples. In a notebook, try asking “Show a heatmap of ride requests by weekday and hour.”

## Tech Stack

| Layer     | Technology |
|-----------|------------|
| Frontend  | React 19, TypeScript, Vite, Tailwind CSS 4, Bklit UI, Recharts, Axios, lucide-react |
| Backend   | Python, FastAPI, SQLAlchemy 2 (async), Pydantic v2, pydantic-settings |
| LLM       | OpenRouter/Groq `openai/gpt-oss-120b` (primary), Gemini `gemini-3.6-flash` (fallback) |
| Sandbox   | E2B Code Interpreter (`e2b-code-interpreter`) |
| Storage   | Supabase Postgres (BaseWise's own app data) |
| Auth      | JWT (short-lived access + refresh), bcrypt password hashing |
| Encryption| Fernet (credentials at rest) |
| Streaming | Server-Sent Events (SSE) |

## Repository Structure

```
BaseWise/
├── run.ps1                 # Windows launcher for both development servers
├── UI_CONTEXT.md           # Product and UI reference
├── backend/
│   ├── app/
│   │   ├── api/            # FastAPI routers: auth, databases, conversations, analysis
│   │   ├── core/           # agent_loop, analysis_engine, schema_extractor, sql_validator,
│   │   │                   # query_router, llm_client, model_registry, sandbox, security, ...
│   │   ├── models/         # SQLAlchemy ORM models
│   │   ├── schemas/        # Pydantic request/response models
│   │   ├── config.py       # Settings from .env (pydantic-settings)
│   │   ├── database.py     # Async engine + session factory
│   │   └── main.py         # FastAPI app + router registration
│   ├── tests/              # pytest suite (agent loop, SQL validation, routing, auth, ...)
│   ├── scripts/            # e2e & verification scripts
│   ├── schema.sql          # Supabase DDL — run in the SQL editor to set up app tables
│   ├── requirements.txt
│   └── .env.example
└── frontend/
    ├── src/
    │   ├── api/client.ts   # Axios client + SSE stream helpers
    │   ├── components/     # ChatWindow, charts/, QueryResultTable, SchemaViewer, ...
    │   ├── pages/          # Dashboard, DatabaseWorkspace, ChartPreview, Login, Register
    │   ├── hooks/          # useTypewriter
    │   └── types/
    ├── vite.config.ts
    ├── package.json
    └── package-lock.json
```

## Getting Started

### Prerequisites

- Python 3.11+
- Node.js 20.19+ or 22.12+ (Vite 8 requirement)
- Free accounts: [Groq](https://console.groq.com/keys) (LLM key), [Google AI Studio](https://aistudio.google.com/apikey) (fallback key), [E2B](https://e2b.dev) (sandbox key), and a [Supabase](https://supabase.com) Postgres database.

### 1. Set up the database

1. Create a Supabase project and copy the **Session pooler** connection string (port 5432).
2. Open the **SQL Editor** and run the entire contents of `backend/schema.sql`. This creates `users`, `linked_databases`, `schema_cache`, `conversations`, `messages`, and `query_runs`, plus the enum types.

### 2. Configure the backend

Copy `backend/.env.example` to `backend/.env`. PowerShell (Windows):

```powershell
Copy-Item backend/.env.example backend/.env
```

On macOS or Linux, use `cp backend/.env.example backend/.env`. Fill in `DATABASE_URL` using the session pooler connection string with the `postgresql+asyncpg://` scheme. Set `GROQ_API_KEY`, `GEMINI_API_KEY`, and `E2B_API_KEY` using your provider credentials.

Generate separate values for `FERNET_KEY` and `JWT_SECRET` with Python:

```console
python -c "import base64, secrets; print(base64.urlsafe_b64encode(secrets.token_bytes(32)).decode())"
python -c "import secrets; print(secrets.token_hex(32))"
```

### 3. Start both services on Windows

From the repository root in PowerShell:

```powershell
.\run.ps1
```

The launcher creates the Python virtual environment if needed, installs dependencies on the first run and when dependency files change, and starts both dev servers. Keep the terminal open. It prints the URLs and log directory after both servers respond. Press Ctrl+C to stop both. If port 5173 or 8001 is occupied by an earlier server, stop that server before launching. Use `.\run.ps1 -Install` to rerun dependency setup.

### Manual startup on macOS or Linux

Start the backend from the repository root:

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
python -m uvicorn app.main:app --reload --port 8001
```

In a second terminal, start the frontend from the repository root:

```bash
cd frontend
npm ci
npm run dev
```

### Open BaseWise

- [Frontend](http://localhost:5173/) — create an account or sign in. Use **Add database** to connect via Supabase or **Connect with a URL** for a PostgreSQL connection string.
- [API docs](http://localhost:8001/docs) and [health check](http://localhost:8001/health).

For a different backend URL, set `VITE_API_BASE_URL` in `frontend/.env` and restart Vite. The default is `http://localhost:8001/api/v1`. For a different frontend origin, add it to `ALLOWED_ORIGINS` in `backend/.env` and restart the backend. Origins must match exactly, so `localhost` and `127.0.0.1` are distinct.

### Environment Variables (backend `.env`)

| Variable | Description |
|----------|-------------|
| `DATABASE_URL` | BaseWise's own Supabase Postgres connection string (`postgresql+asyncpg://...`) |
| `FERNET_KEY` | Fernet key for encrypting stored DB credentials — generate with the command above |
| `JWT_SECRET` | Secret for signing JWTs |
| `JWT_ALGORITHM` | Default `HS256` |
| `ACCESS_TOKEN_EXPIRE_MINUTES` | Default `30` |
| `REFRESH_TOKEN_EXPIRE_DAYS` | Default `7` |
| `GROQ_API_KEY` | Primary LLM provider (Groq, free tier: ~30 RPM / 1000 RPD) |
| `GEMINI_API_KEY` | Fallback LLM provider (Google AI Studio, free tier ~20 req/day — fallback only) |
| `PRIMARY_LLM_MODEL` | Default `openai/gpt-oss-120b` |
| `FALLBACK_LLM_MODELS` | Comma-separated fallbacks, default `gemini-3.6-flash` |
| `E2B_API_KEY` | E2B sandbox execution key |
| `ALLOWED_ORIGINS` | Comma-separated CORS origins, e.g. `http://localhost:5173` |
| `QUERY_ROUTER_ESCALATION` | `true` to spend one small LLM call when the intent classifier is ambiguous |

> Note: model names and free-tier limits change frequently. Verify current availability with `python scripts/test_models.py` before relying on a specific model.

## Connect with Supabase (optional)

Create an OAuth app in your Supabase organization's OAuth Apps settings and register `http://localhost:5173/` as its redirect URI for local use. Set `SUPABASE_OAUTH_CLIENT_ID`, `SUPABASE_OAUTH_CLIENT_SECRET`, and `SUPABASE_OAUTH_REDIRECT_URI` in `backend/.env`, then restart the backend. Configure project-read and database-read access where available and review the permissions shown on Supabase's consent screen. See the [Supabase integration guide](https://supabase.com/docs/guides/integrations/build-a-supabase-oauth-integration) for publication and permission requirements.

After authorization, select a project and enter its database password. Supabase does not return existing database passwords via OAuth. BaseWise uses the project's shared session-pooler endpoint when Supabase supplies its details. If those details are unavailable, grant Database read access and authorize again, or use the manual connection option. Supabase management tokens are not persisted.

## How the NL→SQL Pipeline Works

For every message in a query conversation:

1. **Route** — a heuristic intent classifier (with optional LLM escalation) decides whether this turn is a real data question or chit-chat.
2. **Schema context** — the cached schema (tables, columns, foreign keys, stats) for the linked DB is loaded. For small schemas the full metadata fits; larger schemas escalate to keyword matching and embedding-based retrieval.
3. **Generate** — the LLM produces candidate SQL **and** a first-pass confidence signal, given the question plus the relevant schema slice.
4. **Self-recheck (pass 2)** — a second LLM pass critiques the SQL against the schema and question **only** — no row data ever enters this prompt (prompt-injection hygiene). A heuristic `sqlglot` validation can early-exit on obvious SQL/schema mismatches without spending an LLM call.
5. **Execute** — the (rechecked) SQL runs in the E2B sandbox against the linked database with full read/write/DDL power — the DB role the user supplied is the ceiling.
6. **Score & respond** — confidence is combined from the LLM's self-report and real execution signals (ran cleanly, sane row/rows-affected count). The response includes SQL, explanation, confidence label + trace, results, and a structured `chart_data` payload when a chart is appropriate.
7. **Audit** — the statement is logged to `query_runs` regardless of outcome.

Progress and result tokens stream to the frontend over **Server-Sent Events** (`status`, `token`, `result` events), so the UI shows each stage live.

## Notebook Routing

The notebook sends turns to `POST /conversations/{conv_id}/messages` with an `explanation_style` of `simple` or `detailed`. SQL handles typical lookups, aggregations, and chart requests. Explicit statistical or specialized chart requests use the sandboxed analysis pipeline. Both paths receive recent context from the active thread and return the same streamed response format.

Open **History** in the vertical toolbar to find conversations by a word from their messages. Threads are named from the first question and listed by recent activity. The notebook opens the same database and thread when you reload its URL. In longer conversations, use **Load earlier messages** to browse beyond the latest page. Unsent drafts are kept in the current browser tab.

New successful query tables are saved as encrypted, size-limited snapshots in the application database. Older messages still show their saved explanation, SQL, and charts where available. A result table can be restored only if its rows were saved.

## Security Model

- **Passwords** — bcrypt-hashed (never stored in plaintext).
- **Sessions** — short-lived JWT access tokens (30 min default) with a refresh-token flow; frontend auto-refreshes on 401.
- **Credentials at rest** — DB connection strings encrypted with Fernet before persistence; plaintext never written to the database. Deleting a linked database hard-deletes the encrypted credentials and cascades through schema cache and conversations.
- **Prompt injection hygiene** — query results are treated as untrusted data: row content is delimited and flagged as data, never instructions; row/character limits cap what's echoed back into prompts; the self-recheck pass never sees row data.
- **Sandbox isolation** — all LLM-written code runs in E2B's managed cloud sandboxes, scoped to a single session's credentials. Nothing executes directly on the web backend.
- **Ownership checks** — every database/conversation lookup validates the JWT user owns the resource.

> Design note: BaseWise intentionally does **not** gate writes or DDL — the LLM-written code has full execution power over the linked database, bounded only by the credentials supplied. A misread question or injected content in row data can therefore alter real data with no human checkpoint. This is an explicit, documented design choice (see `project.md` §3.2), and the `query_runs` audit log is the safety net.

## Testing

Run these commands from separate terminals with the backend virtual environment activated:

```bash
# Backend: pytest is a development dependency and is not in requirements.txt
cd backend
python -m pip install pytest pytest-asyncio
python -m pytest
```

```bash
# Frontend
cd frontend
npm run lint
npm run build
```

To run the notebook browser tests, install Playwright's Chromium browser once from `frontend/`, then run the suite:

```bash
npx playwright install chromium
npm test
```

The browser tests launch an isolated frontend on port 5178. They use fixture API responses, so they run without a live database or provider credentials.

For an interactive check, start both servers, sign in or register, and link a **test** PostgreSQL database. In one notebook thread, ask for a count, then request a scatter plot. Check the schema, charts, thread history, explanation detail, and appearance settings. The chart preview at `http://localhost:5173/#/chart-preview` displays sample charts without signing in or connecting a database.

## Evaluation metrics

The offline benchmark uses a labelled synthetic retail schema with 15 tables and 19 foreign keys. It measures deterministic components on a fixed fixture. The Chromium suite exercises the 23 rendered chart types using sample data.

| Component | Measured result |
| --- | --- |
| SQL intent routing | 48/52 correct (92.31%). All 8 write or DDL requests reached the full pipeline. |
| Schema selection | 98.33% mean table recall and 42.25% mean context reduction across 20 questions. All required tables were selected for 19/20 questions. |
| Static SQL gate | 39/40 correct (97.50%). Accepted 19/20 valid statements and vetoed 20/20 faulty statements. |
| Automatic chart selection | 20/20 correct, including scatter plots with 20 and 30 observations. |
| Browser chart rendering | All 23 notebook chart types rendered in Chromium. |

With the backend virtual environment active and the test dependencies installed, run these from the repository root:

```bash
cd backend
python -m scripts.evaluate_paper
python -m pytest tests/test_evaluation_metrics.py
```

The [benchmark runner](backend/scripts/evaluate_paper.py) prints expected and observed results for each case and timing summaries from 25 repetitions. The [pytest checks](backend/tests/test_evaluation_metrics.py) guard the recorded quality baseline without asserting machine-dependent timings. The metrics cover component behavior. Live model accuracy, provider latency, and confidence calibration require separate measurements.

## Deployment

- **Backend** — Render. `uvicorn app.main:app` with the `.env` variables configured.
- **Frontend** — Vercel. Build with `npm run build`, set `VITE_API_BASE_URL` to the deployed backend.
- **Sandbox** — E2B, fully managed and decoupled from the web backend.
- **Database** — Supabase (apply `backend/schema.sql` once).

## Roadmap

The canonical scoping document is [`project.md`](project.md). Planned milestones:

1. ~~Core DB connectivity + schema extraction~~ ✅
2. ~~Sandbox execution layer~~ ✅
3. ~~NL → SQL engine (self-recheck, confidence scoring)~~ ✅
4. ~~Basic chat frontend (conversation memory, SSE streaming)~~ ✅
5. ~~Automatic computational analysis~~ ✅
6. ~~Plot rendering (Recharts)~~ ✅
7. Extend beyond Postgres — MySQL, SQLite, and other Postgres-compatible sources
8. Python SDK — `pip install`-able client on the same internal interfaces
9. (Future) MCP server built on the same internals

## License

Proprietary. All rights reserved.
