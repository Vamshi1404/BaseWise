# BaseWise — UI structure and product context

This brief is for an AI or designer working on BaseWise. It describes the product, expected screens, content, and user journeys.

## Olive & Clay references

- Use deep olive for primary actions and the account side panel, warm off-white for the workspace, white for results and forms, and lime and clay as accents.
- Sign-in and registration use a split screen with an olive information panel and a centered form. On small screens, keep the form and brand in one column.
- The top bar has database navigation, settings, and sign-out. Keep the schema on the left and the notebook on the right. Place user questions in right-aligned olive bubbles with extra room between turns. Place the explanation and collapsible SQL beside the chart and table. Stack these sections when space is limited, and keep the composer at the bottom.
- Use larger text by default. Settings offer Olive & Clay, Dark, or Follow system, plus three text sizes. The composer offers Simple and Detailed explanations.
- Show only controls and data supplied by the app. The active connectors are Supabase and manual PostgreSQL. The mockup's follow-up chips, SLA targets, database version, and sample freight data are illustrative.

## Product

BaseWise is a web application for exploring a user's own relational database in plain English. A user signs in, connects a database, and asks questions about its data. The notebook routes each request to SQL or computational analysis and can present an explanation, table, or interactive chart.

The intended audience includes people who understand their business data but may not know SQL, as well as technical users who want to inspect the generated SQL and database schema. The interface should make both the answer and its underlying data understandable.

## Main journey

1. Sign in or create an account.
2. View connected databases or add one.
3. Choose a database and enter its workspace.
4. Browse its schema and ask a question or request an analysis from the same notebook.
5. Read answers, inspect SQL and results, explore charts, and ask follow-up questions.
6. Return to the database list, connect another database, or sign out.

## Screens and required content

### 1. Sign in

- BaseWise identity and a brief explanation of the product.
- Email and password fields, sign-in action, and link to account creation.
- Clear loading, validation, invalid-credentials, and server-connection feedback.

### 2. Create account

- Email and password fields, account-creation action, and link back to sign in.
- Clear validation, loading, and error feedback.

### 3. Database dashboard

- List of the current user's linked databases, with a recognizable name and database type.
- An action to open a database workspace, an action to add a database, and an unlink action for each connection.
- Account identity and sign-out access.
- Useful loading, empty-list, and connection-list error states.

### 4. Connect database dialog / flow

The Connect action opens a focused dialog or equivalent contained flow. It should be straightforward for a non-technical user and include a small help control with short, context-specific steps at each stage.

- **Provider selection:** show the Supabase name and logo, plus a secondary **Connect with a URL** option near the lower-right area.
- **Supabase:** open Supabase authorization, return to BaseWise, show the accessible projects, and let the user choose one. Ask for the database password to finish connecting; Supabase OAuth does not supply this password. Explain what to do if project or session-pooler details are unavailable, including reconnecting or using the manual option.
- **Manual connection:** collect a display name and a PostgreSQL connection string, explain where to find it and where the password belongs, and provide an action to connect.
- In both paths, show connection progress, actionable errors, and success. Keep credentials masked and communicate that connection details are encrypted at rest.

### 5. Database workspace

- Persistent context identifying the selected database, a way back to the database list, appearance settings, and sign-out.
- A schema explorer alongside the main conversation: searchable tables, expandable table details such as columns and types, and a refresh action. Include loading, empty, and error states. On smaller screens, make the explorer accessible without crowding the conversation.
- A main conversation area with message history and a text composer. Show progress while work is running and clear, actionable errors when it fails.
- The left toolbar switches between searchable conversation history and the schema explorer. History shows topic titles and orders conversations by recent activity. Users can reopen earlier threads, load earlier messages, or start a new conversation. Each thread can contain both SQL and analysis results.

### 6. Notebook responses

- Let users ask a database question or a follow-up in natural language.
- Show the user's message and the assistant's plain-English response.
- When available, make the generated SQL inspectable and copyable; show confidence information where provided.
- Display query results as a readable table with filtering, sorting, row count, and CSV export. Show execution time where available. Handle empty results and write/DDL outcomes, including rows affected.
- Render an interactive chart within the response when the result calls for one. Keep chart labels, values, legends, and tooltips understandable.
- Queries may perform reads or change data, subject to the connected database credentials. Do not present the application as read-only or suggest that a confirmation step is already enforced.

- Present computational analysis in the same thread with a plain-English interpretation and relevant interactive visualization or structured result.
- Support common chart forms such as bar, line, area, pie, scatter, funnel, and treemap when returned by the application. Charts should make categories, values, and relationships legible.
- Show progress and meaningful empty, unavailable, or failed analysis states.

## Boundaries for the next AI

- Design the information architecture and UI around the screens and workflows above; do not assume a marketing website, administration console, or extra pages are required.
- Keep the interface useful for real database work, with accessible controls, responsive layouts, and clear feedback.
- Supabase authorization and manual PostgreSQL connection exist today. Other database-provider integrations are aspirations, not completed OAuth features.
- A chart preview exists for development/testing; it is not a required end-user destination.
- The existing product scope and technical detail are in `project.md` and `README.md`; this file is the concise UI handoff.
