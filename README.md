ringmini

Monorepo scaffolding for Ringmini — frontend (Vite + React + TS) and backend (Node + Express + TS).

Use yarn to install and run each package.

Environment variables (copy from `.env.example` and edit):

- `DB_HOST` (e.g. pi4:3306)
- `DB_USER` (ringmini)
- `DB_PASSWORD` (ringmini@123)
- `DB_NAME` (ringmini)
- `QDRANT_HOST` (e.g. http://pi4:6333)
- `OLLAMA_HOST` (e.g. http://pi4:11434)

Run backend:

```
cd backend
yarn
yarn dev
```

Run frontend:

```
cd frontend
yarn
yarn dev
```
