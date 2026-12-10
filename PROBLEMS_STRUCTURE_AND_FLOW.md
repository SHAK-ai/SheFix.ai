# SheFix.ai: Problems, Structure, and Flow

## Current status

The extension is packaged as version `0.4.0` and uses the real Tavus CVI path:

1. VS Code captures a failed integrated-terminal command.
2. SheFix.ai builds a deterministic beginner-friendly fix guide.
3. The backend creates a Tavus conversation using the configured PAL and Face.
4. The webview joins Tavus using the returned `conversation_url` through Daily.
5. The user sees the Pal video, hears its explanation, and can speak through the microphone.
6. **Let me fix it** interrupts and leaves the active call.

When Tavus returns HTTP `402`, the extension keeps the guide visible and shows a typed quota message. This is a provider quota issue, not an extension or Vercel runtime issue.

## High-level structure

```text
SheFix.ai
├── VS Code extension
│   ├── Terminal capture and shell integration
│   ├── Deterministic error rules
│   ├── Optional LLM fallback
│   ├── Fix-guide webview
│   └── Tavus/Daily interactive call client
│
├── Vercel backend
│   ├── POST /api/tavus/conversation
│   └── POST /api/tavus/interrupt
│
└── Tavus
    ├── API key
    ├── PAL ID
    ├── Face ID
    └── Conversational-video quota
```

## Repository structure

| Path | Responsibility |
|---|---|
| `src/extension.ts` | Activates SheFix.ai, captures commands, builds guides, and starts/stops the Pal. |
| `src/capture/terminalCapture.ts` | Reads VS Code shell-integration events and detects failed commands. |
| `src/rules/` | Deterministic error knowledge base and rule engine. |
| `src/llm/` | Optional structured LLM fallback and response validation. |
| `src/security/` | Redacts secrets, tokens, emails, and local paths before external requests. |
| `src/ui/shefixViewProvider.ts` | Owns the native SheFix.ai side-panel webview. |
| `src/ui/webviewHtml.ts` | Generates the panel HTML, CSS, CSP, and author footer. |
| `src/ui/webviewScript.ts` | Renders the guide and joins the interactive Daily/Tavus call. |
| `src/tavus/shefixPalClient.ts` | Calls the private Vercel backend, validates returned URLs, and maps provider failures. |
| `src/tavus/tavusErrors.ts` | Classifies Tavus quota, credential, resource, rate-limit, and provider failures. |
| `src/observability/logger.ts` | Emits structured, non-secret extension diagnostics. |
| `api/tavus/conversation.ts` | Validates the PAL and Face, creates a Tavus conversation, cleans up SheFix.ai rooms, and returns typed errors. |
| `api/tavus/interrupt.ts` | Interrupts and ends the Tavus room when the user stops the Pal. |
| `vercel.json` | Vercel function configuration. |
| `package.json` | Extension manifest, commands, settings, and build scripts. |
| `test/unit/` | Unit tests for rules, redaction, manifest, and guide behavior. |

## Runtime flow

```mermaid
flowchart TD
    A[User runs a terminal command] --> B[VS Code shell integration captures exit event]
    B --> C{Known safe error rule?}
    C -->|Yes| D[Build deterministic fix guide]
    C -->|No| E[Optional redacted LLM fallback]
    E --> D
    D --> F[Open SheFix.ai side panel]
    F --> G[POST redacted guide to Vercel]
    G --> H[Validate PAL and Face with Tavus]
    H --> I[Create Tavus conversation]
    I --> J{Tavus response}
    J -->|200| K[Join conversation_url with Daily call client]
    K --> L[Two-way video, microphone, and audio]
    L --> M[Let me fix it: interrupt, leave, and end room]
    J -->|402| N[Keep guide and show typed quota message]
    J -->|Other error| O[Show actionable Pal error]
```

## Important URL distinction

Tavus returns two URLs:

- `room_url`: a browser-hosted Tavus room for manual testing or sharing.
- `conversation_url`: the programmatic Daily call URL.

The VS Code extension must join `conversation_url` through Daily. It must not treat `room_url` as the interactive SDK call URL.

## Required production variables

These values are stored only in Vercel Production variables:

```text
TAVUS_API_KEY   Secret
TAVUS_PAL_ID    p6840003177e
TAVUS_FACE_ID   r4b03c679d42
```

The API key, PAL, and Face must belong to the same Tavus account. Never commit the API key or place it in the VS Code extension.

## Deployment flow

From the repository root:

```powershell
npm run typecheck
npm run build
npm run test:build
npm test
npm run package
code --install-extension .\shefix-ai-0.4.0.vsix --force
npx vercel --prod
```

After installing a new VSIX, reload VS Code with:

```text
Ctrl+Shift+P → Developer: Reload Window
```

## Troubleshooting map

| Symptom | Meaning | Action |
|---|---|---|
| Panel does not open | Shell integration or auto-open setting is unavailable. | Create a new integrated terminal, enable shell integration, and run a failing command. |
| No captured terminal command | The command ran before the extension was reloaded or outside the integrated terminal. | Run a fresh command inside the VS Code terminal. |
| `Invalid persona_id` | PAL ID is invalid or belongs to another Tavus account. | Confirm the PAL ID and API key belong to the same account. |
| `maximum concurrent conversations` | Another Tavus room is still active. | The backend ends abandoned active rooms and retries once. |
| `402: out of conversational credits` | Tavus has denied live conversation creation because the account quota is exhausted. | Wait for the free allowance to reset or use an account with available included minutes. |
| Live call does not show video/audio | The Daily call did not join or browser permissions were denied. | Allow microphone/camera access; the client retries joining three times and displays reconnect/permission state. |
| Vercel deployment succeeds but behavior is unchanged | Production variables or the extension process are stale. | Redeploy after changing variables, then reload VS Code. |

## Free-plan testing rule

Do not repeatedly create live Tavus conversations for diagnostics. A live conversation can consume included usage even when a participant does not join. Use Tavus's documented test mode for API-only checks when appropriate; test mode does not produce a live Pal call.

## Security boundaries

- Terminal output is redacted before any backend or LLM request.
- CLI flag secrets, cookies, authorization values, JWTs, and high-entropy tokens are redacted.
- Tavus and LLM keys remain server-side.
- User passwords must never be stored in plaintext.
- The extension only accepts HTTPS Tavus room/call URLs.
- Risky suggested commands require explicit user confirmation.
