# SheFix.ai by SHAK

SheFix.ai is a native VS Code terminal companion. When a command fails, the right-side SheFix.ai view opens, shows the error summary, starts SHAK's Tavus Pal, and displays up to three precise beginner-friendly fixes.

- Repository: [SHAK-ai/SheFix.ai](https://github.com/SHAK-ai/SheFix.ai)
- Live React frontend and Vercel supervisor: [shefix-ai.vercel.app](https://shefix-ai.vercel.app)
- Extension Marketplace publisher: SHAK (package as VSIX for current local testing)

## Product flow

`Terminal error → SheFix.ai opens → error summary → SHAK Pal speaks in Roman Urdu + English → three simple fix steps`

The panel intentionally does not show the previous long documentation sections, captions, transcripts, flowcharts, source lists, or technical metadata. The **Let me fix it** button interrupts the Pal and ends the Tavus room through the backend.

## Native extension

- Extension identity is `SHAK.shefix-ai`.
- Marketplace branding is **SheFix.ai by SHAK**.
- The view is contributed through VS Code's official `secondarySidebar` container.
- Failed terminal commands are captured through shell integration and displayed automatically.
- Successful commands are ignored, duplicate events are suppressed, and output is redacted before display or network access.
- Commands remain copyable and any Run action requires explicit confirmation and validation.

## Tavus setup

The default Pal ID is `p6840003177e`. Tavus secrets are never placed in the extension. Deploy the Vercel routes in `api/` and follow the repository's `BACKEND_SETUP.md`, then set VS Code setting `shefix.backendUrl` to the deployed URL.

Tavus's documented backend flow creates a conversation with the Pal and returns a `conversation_url`. The extension joins that URL through the Daily SDK inside the SheFix.ai view, with the call UI handling microphone, camera, reconnect, and two-way audio/video. The backend keeps the API key private and ends rooms during normal cleanup.

## Settings

- `shefix.backendUrl`: deployed SheFix.ai Vercel backend URL.
- `shefix.tavus.enabled`: automatically start SHAK Pal on analyzed errors.
- `shefix.tavus.palId`: Tavus Pal ID; defaults to `p6840003177e`.
- `shefix.autoDetect`: automatic terminal error analysis.
- `shefix.autoReveal`: reveal the SheFix.ai panel on failure.
- `shefix.maxOutputChars`: captured terminal output limit.

## Author

SHAK is Syed Hashir Ali Kazmi, a Python developer and aspiring AI engineer from Pakistan focused on Python, AI engineering, LLM applications, LangChain, LangGraph, and multi-agent systems.

- [LinkedIn](https://www.linkedin.com/in/shak-ai/)
- [GitHub](https://github.com/SHAK-ai)

The panel includes SHAK's public GitHub avatar and these author links in its lowest section.

## Build and test

```bash
npm install
npm run typecheck
npm run build
npm run test:build
npm test
npm run test:e2e
npm run package
```

Install the packaged extension with:

```bash
code --install-extension shefix-ai-0.4.0.vsix --force
```

## Multi-agent web app

On Vercel, the React client and FastAPI LangGraph route share the same origin (`/api/chat`). Vercel also exposes `/api/health`, including non-sensitive Tavus configuration readiness flags.

The `backend/` directory contains the FastAPI + LangGraph service; `web/` contains its React/Vite client. Start locally with Python 3.11+, `pip install -r backend/requirements.txt`, `uvicorn backend.app.main:app --reload`, and `cd web; npm install; npm run dev`. Set `GROQ_API_KEY` in the backend environment. Local graph memory uses SQLite. The production Vercel function currently uses temporary instance-local SQLite, so checkpoints are not durable across cold starts; provision Neon Postgres, set `DATABASE_URL` as a Vercel Production secret, and redeploy to enable `AsyncPostgresSaver`. The VS Code extension separately uses Copilot's supported Language Model API, then calls the Vercel Groq supervisor endpoint.

See [Technical Requirements](TECHNICAL_REQUIREMENTS.md), [Product Requirements](PRODUCT_REQUIREMENTS.md), [UI/UX Brief](UI_UX_BRIEF.md), [Backend Schema](BACKEND_SCHEMA.md), [High-Level Design](HIGH_LEVEL_DESIGN.md), and [Low-Level Design](LOW_LEVEL_DESIGN.md). The public repository and live URL are ready. `output/pdf/SheFix.ai_Pitch_Draft.pdf` is a draft; add a genuine production screenshot and a recorded 2-3 minute walkthrough before final submission.

## Security boundary

The legacy `render.yaml` blueprint is not required for the Vercel + Neon deployment path. Use Neon Postgres for durable production checkpoints and review its current retention and free-tier limits before relying on it for long-term user data.

Do not store Gmail or Google passwords. Use Google OAuth or a managed auth provider. Do not generate or expose OpenAI/Groq keys for users from the extension; keep provider keys server-side, apply quotas, and meter usage. The current project does not include user registration, Neon account management, or Stripe billing. Tavus conversation minutes are account-managed; if Tavus returns HTTP 402, the Pal is unavailable while the guide remains usable.
