# High-Level Design

```mermaid
flowchart LR
  U[VS Code Extension / React Web UI] -->|redacted terminal context| API[FastAPI]
  API --> S[LangGraph Supervisor]
  S --> D[Diagnosis Agent · Groq]
  S --> R[Documentation Agent · official docs tool]
  D --> S
  R --> S
  S --> CP[(SQLite dev / Postgres production checkpointer)]
  S --> U
  U --> T[Tavus CVI · optional video Pal]
```

The extension uses VS Code Copilot models only through the supported Language Model API and VS Code consent. A separate Groq-backed supervisor reviews the draft on the SheFix backend. The FastAPI/LangGraph service is the standalone full-stack submission workflow. Both retain deterministic extension rules as offline fallback.
