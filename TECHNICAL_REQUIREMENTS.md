# SheFix.ai Technical Requirements

## Objective
Help terminal users diagnose command failures with evidence-based, beginner-readable guidance and safe verification steps.

## Functional requirements
- Capture failed integrated-terminal commands and preserve deterministic offline rules.
- For unmatched errors, use VS Code's Copilot Language Model API when consented and available; pass only redacted context.
- Review Copilot's draft through a private Groq supervisor and return a bounded, structured guide.
- Keep a React web client and a FastAPI/LangGraph API with separate diagnosis and documentation agents, explicit supervisor routing, thread memory, checkpointer, validation, and actionable failures.
- Keep a real Tavus Pal call optional; show the guide if Tavus quota, credentials, or network are unavailable.
- Require explicit clicks to activate microphone and camera.

## Non-functional requirements
- No provider keys in extension, frontend bundle, git, or logs.
- Redact credentials and cap terminal payload sizes before network calls.
- Validate generated steps and mark risky commands; no automatic execution.
- HTTPS for production endpoints, CORS allow-list, request limits, structured non-secret logs.
- Support keyboard/screen-reader controls and narrow VS Code sidebars.

## Acceptance
Typecheck/build/unit/E2E pass; microphone and camera remain off until clicked; Groq secret remains server-side; successful real Tavus joins are ended; quota exhaustion keeps guide usable; FastAPI health/chat and thread checkpoint tests pass.
