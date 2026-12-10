# SheFix.ai by SHAK — Progress Report

**Project:** SheFix.ai (`SHAK.shefix-ai`)
**Status:** Native VS Code extension with automatic terminal capture and interactive Tavus/Daily Pal call

## Current experience

SheFix.ai opens its Secondary Side Bar view when a terminal command fails. The compact panel shows the error summary, joins SHAK's Tavus conversation through the Daily SDK when the backend creates one, and displays up to three simple remediation steps. The live call supports microphone/camera permissions, reconnect handling, and can be interrupted and ended with **Let me fix it**.

## Technical foundation

- VS Code Terminal Shell Integration API with output streaming and duplicate-event protection.
- 34 deterministic error rules retained offline.
- Optional schema-validated LLM fallback with SecretStorage and redaction.
- Native `secondarySidebar` view container.
- Vercel-ready `api/tavus/conversation.ts` and `api/tavus/interrupt.ts` routes.
- No plaintext passwords and no provider API keys in the extension.

## Verification

- Typecheck passed.
- Production build passed.
- Unit test suite passed.
- Extension Development Host E2E passed with live automatic terminal failure capture.
- VSIX packaging passed.
