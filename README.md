# Exterior Renovation System

Pre-construction planning platform for exterior house renovation. This repository currently contains the runnable project structure: a React frontend, a FastAPI backend, and PostgreSQL. Projects, photo upload, component detection, material selection, a redesign preview, cost estimates, design comparison and PDF reports work. Correcting detected surfaces is not implemented yet.

## Requirements

- Docker Desktop (or another Docker engine with Compose v2)
- Copy [.env.example](.env.example) to `.env` before a shared or public deployment, and replace the database password. Local Compose uses the same defaults when `.env` is absent.

If you change `POSTGRES_PASSWORD`, set `DATABASE_URL` to the same user, password, and database name. Inside Compose the host name is `db`.

## Accounts

People sign up with an email and password and see only their own projects. Projects made before accounts existed go to the first account created, so create yours before anyone else can reach the app.

A login lasts 30 days, in an HttpOnly cookie. On Vercel the cookie is sent over HTTPS only; set `COOKIE_SECURE=true` for any other HTTPS deployment. Passwords are stored as scrypt hashes. There is no email verification, password reset or limit on failed sign-ins yet.

## Guided flow

A project is planned in six steps, shown in a step bar: Photos, Surfaces, Materials, Estimate, Compare (optional) and Report. A step opens once the one before it has what it needs:

| Step | Opens when |
|---|---|
| Photos | always |
| Surfaces, Materials | the chosen photo has detected surfaces |
| Estimate, Compare | a design on that photo has a material |
| Report | the estimate can be calculated |

The order and these rules are defined only in `frontend/src/flow/steps.ts`. Each step has its own URL (`/projects/<id>/<step>`), and the chosen photo and design are kept in it. Surfaces is for review only.

## Photo analysis

Photos are analyzed with the Gemini API.

1. Create a key in [Google AI Studio](https://aistudio.google.com/).
2. Put it in `.env` as `GEMINI_API_KEY=...`. Never commit this file.
3. Run `docker compose up -d` again so the API picks it up.

`GEMINI_MODEL` selects the model (default `gemini-helium`).

**Privacy:** on the free tier, Google uses submitted data to improve its products. Use your own or sample photos only, and switch to a paid key before real users upload.

Drag up to 5 photos onto the Photos step at once, or browse for them. At most 2 are analyzed at a time.

Once its analysis has finished or failed, a photo can be deleted in the Photos step. This also removes its saved designs and the stored file.

Uploads must be JPEG, PNG or WebP, at most 10 MB, at least 640×480 and at most 8000 px per side. The stored copy is rotated upright, limited to 2048 px and stripped of metadata such as GPS location. Only the signed-in owner of a project can view its photos.

## Materials and designs

The catalog is `backend/app/data/materials.json`: each material lists the surface types it suits and its color choices. Restart the API after editing it. Durability and maintenance notes are general indications, not supplier data. It also holds each material's coverage, wastage, material rate and labor rate (see below).

In the Materials step, select detected surfaces, apply a material and color, and save the result as a named design. A photo can have several designs. The colored overlay is a preview only. A photo with saved designs cannot be re-analyzed until they are deleted, because a new analysis renumbers the surfaces.

## Redesign preview

A saved design is drawn onto the photo with OpenCV (`backend/app/services/overlay.py`). This preview uses no image model: only the outlined surfaces change, the same design always gives the same picture, and it costs nothing.

Limits:

- It looks flatter than a photograph. Textures are not scaled to real dimensions or bent to the wall's perspective.
- Cladding, tiles and wall paint cover everything inside the outline, including wires or plants in front of the surface.
- Paint on windows, doors and gates only covers pixels that match the color found along the edge of the outline, so glass and dark openings stay. It can miss parts of a frame or catch a similarly colored object.
- Its accuracy depends on the detected outlines. Windows, doors, gates and railings are cut out of the surfaces behind them only when they were detected.

## Estimates

In the Estimate step:

1. Drag four points to the corners of the front wall and enter its width and height in feet.
2. Choose a saved design. The app corrects the perspective and measures each surface that has a material.
3. Type over any size the photo gets wrong. Every detected part has a width, height and area, and balconies and pillars a depth.
4. Edit material rates, labor rates or wastage if needed. Edited rates are kept per project.

How it is calculated (`backend/app/services/estimate.py`):

- Gemini suggests the facade corners, facade size and the depth of balconies and pillars. You confirm or correct them; nothing is costed until you save. Photos analyzed earlier have no suggestions.
- Editing a width or height scales the outline's area in proportion. A larger window or door takes that area off the wall behind it. A typed area wins over width and height.
- Balconies and pillars add two side faces (depth × height).
- A surface's net area is its outline minus the windows, doors, gates, railings and smaller surfaces in front of it.
- Railing materials are measured by length (the width of the outline). Painted windows count 30% of their area and painted railings 50%, typed areas included.
- Quantity = size × coats ÷ coverage, plus wastage, rounded up to whole units. Each material and color is bought separately.
- Material cost = quantity × material rate. Labor cost = size without wastage × labor rate.

Limits:

- **The starting rates, coverage and wastage in the catalog are sample values in rupees, not supplier quotes.** Check them before relying on a total.
- The house is treated as one flat wall. Set-back walls are not seen, and balcony floors and undersides are not counted; type those areas.
- Accuracy depends on the detected outlines, the corner points and the dimensions you enter.
- Applying a railing material to both a balcony and the railing on it counts that railing twice.
- GST, transport and scaffolding are not included. Estimates are advisory.

## My projects, comparison and report

- **My projects** (the home screen): a card for each project with its photo and the total and date of its most recently changed design that can be estimated, or “Draft”. A card opens the project at the step that needs work.
- **Deleting a project:** the Delete button on its card removes it with all its photos, designs and stored files. It is refused while a photo is being analyzed.
- **Compare:** the original photo beside up to three designs, with their materials and costs. Designs may cover different surfaces, so check what each one includes.
- **Report:** a PDF with both photos, materials, quantities, the cost breakdown and the assumptions. It needs a complete estimate.

The "cost share" of a surface is its part of a material line, split by size. The PDF uses the DejaVu font in `backend/app/fonts`. Scripts that DejaVu lacks, such as Devanagari, do not show in the PDF. After pulling a change to the Dockerfile or `requirements.txt`, rebuild with `docker compose up --build`.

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

After a change to `frontend/package.json`, run `docker compose run --rm web npm install`. On Windows the running dev server may not notice edited files; `docker compose restart web` picks them up.

Stop the stack with `docker compose down`. Add `-v` only when you also want to delete the database volume.

Check the migration revision:

```bash
docker compose exec api alembic current
```

Expected output includes `0007_users (head)`.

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

## AI Enhance

**AI Enhance** on the Redesigned view turns the flat preview into a more realistic illustration, using FLUX.2 klein on Cloudflare Workers AI. Only the surfaces with a material are taken from the model; the rest is the original photo. It is an illustration only: estimates never use it.

1. Create a Cloudflare account. In the dashboard open Workers AI, choose to use the REST API, and create an API token.
2. Put the token and your account ID in `.env` as `CLOUDFLARE_API_TOKEN=...` and `CLOUDFLARE_ACCOUNT_ID=...`.
3. Run `docker compose up -d` again. On Vercel, set both in the backend project.

Cloudflare's free daily allowance is shared by all users of the app; there is no per-user limit. A picture is stored and reused until the design's materials change. The photo is sent to Cloudflare, so tell users before real photos are uploaded.

## Deploying to Vercel

The backend and frontend are two Vercel projects, deployed from their own folders. Anyone with the URL can create an account and use the Gemini quota.

1. `npx vercel login`, then `npx vercel link` in `backend/`.
2. In the backend project, connect a **private** Blob store (photos go there; without one they are written to a folder, which fails on Vercel) and a Postgres database such as Neon.
3. Set `DATABASE_URL`, `GEMINI_API_KEY` and `GEMINI_MODEL` in the project's environment variables. A `postgres://` URL works as given.
4. Create the tables from your machine, with that database's direct (unpooled) URL:
   `docker compose run --rm --no-deps -e DATABASE_URL="<url>" api alembic upgrade head`.
   Repeat this before deploying any change that adds a migration.
5. `npx vercel deploy --prod` in `backend/`.
6. Put the backend's domain into `frontend/vercel.json`, then run `npx vercel deploy --prod` in `frontend/`.

On Vercel a photo is analyzed during the upload request instead of afterwards, and the browser shrinks photos over 4 MB before sending them.

## Layout

- `frontend/` — Vite, React, and TypeScript. In `src/`: `app/` (routes and shell), `flow/` (step rules, shared project data, step bar), `steps/` (one screen per step), `ui/` (shared components), `styles/` (design tokens and base styles), `lib/` and `api/`
- `backend/` — FastAPI, SQLAlchemy, and Alembic
- `deploy/nginx.conf` — public edge proxy used by the production Compose file
- `docs/requirements.md` — product requirements
