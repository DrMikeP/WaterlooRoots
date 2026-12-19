# Waterloo Roots

A lightweight, invite-only social app that maps how Waterloo tech founders are connected:
who co-founded with whom, who hired whom, and which companies grew out of which.

- **Public front page:** an interactive graph of founders and their relationships.
- **Members area:** profiles, a member directory with contact emails, and one shared message board.
- **Stack:** Vite + React + TypeScript, hosted on Google Cloud via Firebase.

Planning documents live in [`docs/`](docs/).

## Repository layout

| Path | What |
|---|---|
| `web/` | Vite + React + TypeScript front end (Firebase web config in `web/src/lib/firebase.ts`) |
| `functions/` | Cloud Functions (Node 22, TypeScript), region `northamerica-northeast2` |
| `firebase.json`, `*.rules` | Hosting, rules, and emulator config for the `waterlooroots` project |
| `.github/workflows/` | `ci.yml` (lint, typecheck, build) and `deploy.yml` (production on `main`, preview URL per PR) |
| `docs/` | Product spec, architecture, build plan, setup guide |

## Local development

```bash
cd web && npm install && npm run dev            # front end at http://localhost:5173
cd functions && npm install && npm run build     # compile functions

# Full local stack (hosting + functions emulators); needs firebase-tools:
npx firebase-tools emulators:start --only hosting,functions
# then open http://localhost:5000 and http://localhost:5000/api/health
```
