# Low-Level Design

1. Terminal capture normalizes shell integration events and redacts secrets locally.
2. Deterministic rules run first. If unmatched and user consent/privacy settings permit, SheFix requests a Copilot model through `vscode.lm.selectChatModels`.
3. The extension posts the redacted evidence plus Copilot draft to `/api/guide/supervise`; the Groq route returns a bounded JSON guide. Existing schema and command-safety validation run before rendering.
4. Standalone web requests use Pydantic validation, then LangGraph's supervisor routes to diagnosis or documentation agent. Diagnosis may invoke the read-only official documentation tool. Supervisor produces final beginner steps.
5. LangGraph stores short conversation history under caller-supplied `thread_id` via SQLite in local development. Production should switch to managed Postgres before multi-instance launch.
6. The VS Code webview joins Daily/Tavus with audio/video off. Each media control invokes its individual Daily local-track method from the click handler. Stop interrupts and ends the conversation.
7. Provider errors are typed and logged without secrets; 402 keeps the guide visible and does not retry automatically.
