# Exterior Renovation System

Pre-construction planning platform for exterior house renovation. This repository currently contains the runnable project structure: a React frontend, a FastAPI backend, and PostgreSQL. Projects, photo upload, component detection, material selection and a redesign preview work. quantity estimates, and cost reports are not implemented yet.

## Requirements

- Docker Desktop (or another Docker engine with Compose v2)
- Copy [.env.example](.env.example) to `.env` before a shared or public deployment, and replace the database password. Local Compose uses the same defaults when `.env` is absent.

If you change `POSTGRES_PASSWORD`, set `DATABASE_URL` to the same user, password, and database name. Inside Compose the host name is `db`.

## Photo analysis

Photos are analyzed with the Gemini API.

1. Create a key in [Google AI Studio](https://aistudio.google.com/).
2. Put it in `.env` as `GEMINI_API_KEY=...`. Never commit this file.
3. Run `docker compose up -d` again so the API picks it up.

`GEMINI_MODEL` selects the model (default `gemini-helium`).

**Privacy:** on the free tier, Google uses submitted data to improve its products. Use your own or sample photos only, and switch to a paid key before real users upload.

Uploads must be JPEG, PNG or WebP, at most 10 MB, at least 640×480 and at most 8000 px per side. The stored copy is rotated upright, limited to 2048 px and stripped of metadata such as GPS location. There is no login yet, so anyone who can reach the app can view the photos.

## Materials and designs

The catalog is `backend/app/data/materials.json`: each material lists the surface types it suits and its color choices. Restart the API after editing it. Durability and maintenance notes are general indications, not supplier data. Prices and coverage rates are not in the catalog yet.

In the Materials step, select detected surfaces, apply a material and color, and save the result as a named design. A photo can have several designs. The colored overlay is a preview only. A photo with saved designs cannot be re-analyzed until they are deleted, because a new analysis renumbers the surfaces.

## Redesign preview

A saved design is drawn onto the photo with OpenCV (`backend/app/services/overlay.py`). No image model is used: only the outlined surfaces change, the same design always gives the same picture, and it costs nothing.

Limits:

- It looks flatter than a photograph. Textures are not scaled to real dimensions or bent to the wall's perspective.
- Cladding, tiles and wall paint cover everything inside the outline, including wires or plants in front of the surface.
- Paint on windows, doors and gates only covers pixels that match the color found along the edge of the outline, so glass and dark openings stay. It can miss parts of a frame or catch a similarly colored object.
- Its accuracy depends on the detected outlines. Windows, doors, gates and railings are cut out of the surfaces behind them only when they were detected.

Run the backend tests with:

```bash
docker compose exec api sh -c "pip install --user -r requirements-dev.txt && python -m pytest"
```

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

Expected output includes `0004_designs (head)`.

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
