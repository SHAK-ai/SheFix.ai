# Backend Schema

## POST `/api/chat`
Request: `{thread_id, message, command?, output?, shell?, os?}`. Limits: 8 KB question/output, 2 KB command, 128-character thread ID. Response: `{answer, summary, steps[], active_agent, trace[], thread_id}`. Errors use HTTP 422 for invalid input, 503 for missing model key, 502 for provider/graph failure.

## Agent state
`messages` (LangGraph reducer/history), redacted command/output, shell/OS, supervisor route, specialist findings, docs references, final answer/summary/steps, agent trace.

## Persistence
LangGraph SQLite checkpointer is the local starter default. When `DATABASE_URL` is present, the service uses LangGraph's Postgres checkpointer and runs setup migrations at startup. The Render blueprint provisions a free Postgres database for demo memory; the provider's free database has a limited lifetime, so retain backups and configure a durable managed database before public launch.

## Security
Groq credentials are environment secrets. CORS is explicit. Never persist raw credentials; sanitize terminal data before API submission. Tool allow-list is read-only documentation lookup; no shell execution tool exists.
