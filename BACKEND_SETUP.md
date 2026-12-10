# SheFix.ai backend preview

The extension never receives the Tavus API key. Deploy this repository's `api/` routes to Vercel and set:

```text
TAVUS_API_KEY=your-server-side-tavus-key
TAVUS_PAL_ID=p6840003177e
TAVUS_FACE_ID=optional-if-the-pal-does-not-already-have-a-face
```

Then set VS Code `shefix.backendUrl` to the deployed Vercel URL. The routes create a Tavus conversation for a redacted error, validate the configured PAL and Face, and interrupt plus end the conversation when the user presses **Let me fix it**.

The extension joins Tavus's returned `conversation_url` with the Daily SDK. The `room_url` is retained only as a browser/manual-test URL and is not used as the programmatic call URL.

These preview routes are not a production billing/auth system. Before public deployment, add managed authentication, Neon-backed usage quotas, rate limiting, CORS/origin policy, and Stripe webhooks. Do not store Gmail/Google passwords; use Google OAuth or a managed auth provider. Do not generate or expose user-specific OpenAI/Groq keys from the extension—keep provider keys server-side and meter usage.
