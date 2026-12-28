# Exterior Renovation System

Pre-construction planning platform for exterior house renovation. This repository currently contains the runnable project structure: a React frontend, a FastAPI backend, and PostgreSQL. Image upload, material visualization, quantity estimates, and cost reports are not implemented yet.

## Requirements

- Docker Desktop (or another Docker engine with Compose v2)
- Copy [.env.example](.env.example) to `.env` before a shared or public deployment, and replace the database password. Local Compose uses the same defaults when `.env` is absent.

If you change `POSTGRES_PASSWORD`, set `DATABASE_URL` to the same user, password, and database name. Inside Compose the host name is `db`.

## Local development

From the repository root:

```bash
docker compose up --build
```

- App: http://localhost:5173
- API health: http://localhost:8000/api/health
- API readiness: http://localhost:8000/api/ready
- Postgres: `localhost:5432`

The Vite server proxies `/api` to the API container. The API container applies Alembic migrations on startup, then runs Uvicorn with reload. Source directories are mounted, so backend and frontend edits apply without rebuilding the image.

Stop the stack with `docker compose down`. Add `-v` only when you also want to delete the database volume.

Check the migration revision:

```bash
docker compose exec api alembic current
```

Expected output includes `0001_baseline (head)`.

## Production-style run

Stop the development stack first. Both files use the same Compose project name, so they should not run together.

```bash
docker compose down
docker compose -f docker-compose.prod.yml up --build
```

Open http://localhost. Only port 80 is published. Nginx serves the built frontend and forwards `/api` to the API container. Postgres and the API stay on the internal network.

```bash
docker compose -f docker-compose.prod.yml exec api alembic current
```

## Layout

- `frontend/` — Vite, React, and TypeScript
- `backend/` — FastAPI, SQLAlchemy, and Alembic
- `deploy/nginx.conf` — public edge proxy used by the production Compose file
- `docs/requirements.md` — product requirements
