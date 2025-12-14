# frontend_chat

A minimal public-facing chat UI cloned from the main frontend. It only contains the chat page and a small safe API wrapper.

Run locally:

```bash
cd frontend_chat
yarn install
yarn dev
```

Notes:
- The client only calls `/api/chat` and `/api/chat/settings` and sends only minimal fields.
- Basic client-side anti-spam: 1 message per 1.5s and 20 messages per minute cap.
- This app is read-only for content editing (no CRUD, no sidebar).
