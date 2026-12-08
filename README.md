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

1. **Engine-aware database connections.** SQLAlchemy reflects linked database schemas and runs generated SQL through a shared executor. By default SQL runs in E2B. The computational analysis path runs generated Python only in E2B.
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

- [Frontend](http://localhost:5173/) — create an account or sign in. Use **Add database** to discover a cloud endpoint or connect by database engine.
- [API docs](http://localhost:8001/docs) and [health check](http://localhost:8001/health).

In local development, the browser uses same-origin `/api/v1` requests. Vite forwards them to the backend on `127.0.0.1:8001`. The Windows launcher checks `/api/ready` through Vite, which includes a connection check to the account database. If the launcher reports an account database error, check outbound access from the backend process to the PostgreSQL host and port in `backend/.env`. The frontend can load while that connection is unavailable.

For a production frontend hosted separately, set `VITE_API_BASE_URL` to its deployed backend API URL before building and include the exact frontend origin in the backend's `ALLOWED_ORIGINS`.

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
| `LINKED_DATABASE_SQL_RUNTIME` | `sandbox` by default. Use `backend` for SQL on a trusted private-network installation. |
| `AWS_DISCOVERY_ENABLED` | Enables the RDS picker when the backend has a suitable AWS IAM identity. Defaults to `false`. |
| `ALLOWED_ORIGINS` | Comma-separated CORS origins, e.g. `http://localhost:5173` |
| `QUERY_ROUTER_ESCALATION` | `true` to spend one small LLM call when the intent classifier is ambiguous |

> Note: model names and free-tier limits change frequently. Verify current availability with `python scripts/test_models.py` before relying on a specific model.

## Connect a database

Open **Add database**, select PostgreSQL, MySQL, or Oracle Database, and enter connection details or paste a URL. **Test connection** checks schema access and connectivity from the configured SQL execution environment. **Save database** repeats verification and stores the link with encrypted credentials.

| Engine | Example URL | Integration fixture |
| --- | --- | --- |
| PostgreSQL | `postgresql://user:password@host:5432/database?sslmode=require` | PostgreSQL 16 |
| MySQL | `mysql://user:password@host:3306/database?ssl_check_hostname=true` | MySQL 8.4 |
| Oracle Database | `oracle://user:password@host:1521/?service_name=FREEPDB1` | Oracle Database Free 23 |

Use percent-encoding for credentials in pasted URLs. PostgreSQL supports TLS through `sslmode`. MySQL uses PyMySQL and can verify the server hostname. Oracle uses python-oracledb Thin mode with a service name or SID and supports direct TCP or TCPS endpoints. Oracle wallet uploads and Thick-mode authentication are outside this release.

### Cloud discovery

- **Supabase** uses the OAuth project picker below.
- **Neon** uses an API key to list projects and compute endpoints. Select an endpoint, then enter the database name and database role credentials. The API key is used for discovery only.
- **AWS RDS** uses a cross-account IAM role to list PostgreSQL, MySQL, and Oracle instances. Enable `AWS_DISCOVERY_ENABLED` and give the BaseWise backend's AWS identity `sts:AssumeRole` access to the customer role. The customer role should trust that identity with the external ID shown in BaseWise and grant `rds:DescribeDBInstances`. Select the region and an instance, then provide SQL credentials. The discovery role provides metadata access. RDS IAM database-token authentication is outside this release.
- **Other hosts** use the engine card with their database endpoint. Their account login is independent of SQL connectivity.

### Private deployments

Both schema inspection and SQL execution need a route to the database. In the default sandbox configuration, the database must be reachable from the backend and E2B. For a trusted self-hosted installation, deploy the backend inside the private network and set `LINKED_DATABASE_SQL_RUNTIME=backend`. That setting runs the SQL executor over the backend's network. The notebook accepts plain-English requests in either configuration. Generated Python analysis requires the sandbox configuration.

### Connect with Supabase (optional)

Create an OAuth app in your Supabase organization's OAuth Apps settings and register `http://localhost:5173/` as its redirect URI for local use. Set `SUPABASE_OAUTH_CLIENT_ID`, `SUPABASE_OAUTH_CLIENT_SECRET`, and `SUPABASE_OAUTH_REDIRECT_URI` in `backend/.env`, then restart the backend. Configure project-read and database-read access where available and review the permissions shown on Supabase's consent screen. See the [Supabase integration guide](https://supabase.com/docs/guides/integrations/build-a-supabase-oauth-integration) for publication and permission requirements.

After authorization, select a project and enter its database password. Supabase does not return existing database passwords via OAuth. BaseWise uses the project's shared session-pooler endpoint when Supabase supplies its details. If those details are unavailable, grant Database read access and authorize again, or use the manual connection option. Supabase management tokens are not persisted.

## How the NL→SQL Pipeline Works

For every message in a query conversation:

1. **Route** — a heuristic intent classifier (with optional LLM escalation) decides whether this turn is a real data question or chit-chat.
2. **Schema context** — the cached schema (tables, columns, foreign keys, stats) for the linked DB is loaded. For small schemas the full metadata fits; larger schemas escalate to keyword matching and embedding-based retrieval.
3. **Generate** — the LLM produces candidate SQL **and** a first-pass confidence signal, given the question plus the relevant schema slice.
4. **Self-recheck (pass 2)** — a second LLM pass critiques the SQL against the schema and question **only** — no row data ever enters this prompt (prompt-injection hygiene). A heuristic `sqlglot` validation can early-exit on obvious SQL/schema mismatches without spending an LLM call.
5. **Execute** — checked SQL runs against the linked database through the configured executor. The connected role controls which reads, writes, DDL, and administrative statements can execute.
6. **Score & respond** — confidence is combined from the LLM's self-report and real execution signals (ran cleanly, sane row/rows-affected count). The response includes SQL, explanation, confidence label + trace, results, and a structured `chart_data` payload when a chart is appropriate.
7. **Audit** — the statement is logged to `query_runs` regardless of outcome.

Progress and result tokens stream to the frontend over **Server-Sent Events** (`status`, `token`, `result` events), so the UI shows each stage live.

## Notebook Routing

The notebook sends turns to `POST /conversations/{conv_id}/messages` with an `explanation_style` of `simple` or `detailed`. SQL handles typical lookups, aggregations, and chart requests. Explicit statistical or specialized chart requests use the sandboxed analysis pipeline. Both paths receive recent context from the active thread and return the same streamed response format.

Ask questions and request changes in the same plain-English composer. BaseWise generates the SQL and runs it with the linked database role's permissions. Describe any data or schema change explicitly. Use **Show SQL** on a reply to inspect the generated statement. The activity button next to each saved database checks schema access and connectivity to the SQL executor.

Ask checks unique keys and required credential fields before using statistics to fill a new row. Use a fresh value for a unique identifier and the application's signup or provisioning flow for credentials. On a repairable read error, Ask can try up to two distinct SQL corrections. Writes and DDL require a new request after a failure.

Open **History** in the vertical toolbar to find conversations by a word from their messages. Threads are named from the first question and listed by recent activity. The notebook opens the same database and thread when you reload its URL. In longer conversations, use **Load earlier messages** to browse beyond the latest page. Unsent drafts are kept in the current browser tab.

New successful query tables are saved as encrypted, size-limited snapshots in the application database. Older messages still show their saved explanation, SQL, and charts where available. A result table can be restored only if its rows were saved.

## Security Model

- **Passwords** — bcrypt-hashed (never stored in plaintext).
- **Sessions** — short-lived JWT access tokens (30 min default) with a refresh-token flow; frontend auto-refreshes on 401.
- **Credentials at rest** — DB connection strings encrypted with Fernet before persistence; plaintext never written to the database. Deleting a linked database hard-deletes the encrypted credentials and cascades through schema cache and conversations.
- **Prompt context** — system messages carry instructions. JSON user messages keep the current question separate from earlier turns, schema profiles, result rows and execution errors. SQL review and repair use metadata without sample rows. Recognized credential fields are redacted from structured evidence, and LLM request logs record model names and payload size. The analysis prompt requests read-only access. Use a read-only database role when the database must enforce that restriction.
- **Sandbox isolation** — generated Python runs in E2B, scoped to one connection. The optional private-network mode executes SQL through the database driver on the backend.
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

The live engine suite uses disposable databases bound to loopback ports. From the repository root in PowerShell:

```powershell
docker compose -p basewise-connectors-test -f backend/tests/compose.databases.yml up -d
# Wait for all three databases to finish initialising.
Set-Location backend
$env:BASEWISE_RUN_DB_INTEGRATION = '1'
.\.venv\Scripts\python.exe -m pytest tests/test_database_integration.py -q
```

The live suite covers each engine through the driver and the authenticated notebook API. It checks connection setup, encrypted credential storage, schema refresh after DDL, reads, writes, rollback on failed DML, audit records, and restored statement history. It also runs PostgreSQL `VACUUM` and an Oracle PL/SQL block. Provider discovery is covered with fixture responses. Live account permissions and private routing depend on deployment configuration.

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
7. ✓ Linked PostgreSQL, MySQL, and Oracle databases
8. Python SDK — `pip install`-able client on the same internal interfaces
9. (Future) MCP server built on the same internals

## License

Proprietary. All rights reserved.
