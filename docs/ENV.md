# Environment & API Key Guide

This document explains the internal API key behavior and recommended practices.

Overview
- The backend supports an `INTERNAL_API_KEY` (also accepted as `BACKEND_INTERNAL_API_KEY`).
- If no key is provided via environment, the server generates a random key on first start and writes it to `.internal_api_key` in the server working directory.
- The internal admin frontend may send this key in the `x-api-key` header when `VITE_INTERNAL_API_KEY` is set (see `frontend/.env.example`).
- Public frontends (for example, `frontend_chat`) must NOT include the internal key.

Files created
- `backend/.env.example` — example backend environment variables.
- `frontend/.env.example` — example internal frontend env (for admin UI).
- `frontend_chat/.env.example` — example public frontend env (explicitly empty `VITE_INTERNAL_API_KEY`).

Security guidance
- Never commit real secret keys to source control. Use CI/CD secret management or server environment variables for production keys.
- The generated `.internal_api_key` file is convenient for single-server setups, but for production consider storing keys in a secrets manager (Vault, AWS Secrets Manager, etc.).
- Rotate keys periodically: set a new `INTERNAL_API_KEY`, restart the backend, update the internal frontend build or runtime env with the new `VITE_INTERNAL_API_KEY`.
- When rotating, invalidate old sessions if applicable. If using a generated `.internal_api_key` file, remove/overwrite it to force regeneration.

How the server enforces keys
- Routes under `/api/public/*` and `/api/health` do not require the internal key.
- All other `/api/*` routes require a valid `x-api-key` header or `api_key` query parameter.

Deployment notes
- For the internal admin frontend (not public), you can set `VITE_INTERNAL_API_KEY` during local development in `.env.local` or in your container/host environment for production builds.
- For the public `frontend_chat`, ensure you do not supply `VITE_INTERNAL_API_KEY` and build/deploy without embedding it.

Quick rotate example (single server)
1. On the server: stop the backend.
2. Set `INTERNAL_API_KEY=newsecret` in your environment or remove `.internal_api_key` to force regeneration.
3. Start the backend.
4. Update `frontend` runtime/build env `VITE_INTERNAL_API_KEY` to `newsecret` and redeploy or restart the admin UI.

If you'd like, I can:
- Add an admin endpoint to rotate the key (requires authentication) or
- Implement optional key lookup from a file path configured in env (e.g., `INTERNAL_API_KEY_FILE`).

