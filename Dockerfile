# Saki: one container that serves the API and the React site.
# The live site runs on Cloudflare Workers (worker/); this Dockerfile is a fallback for Docker
# hosts such as Render or Fly.io. It listens on $PORT (default 7860).
#
# Stage 1 builds the frontend with Node; stage 2 is a slim Python image that runs FastAPI
# and serves the built files. Only stage 2 ends up in the final image.

# ---------- stage 1: build the React site ----------
FROM node:22-slim AS frontend
WORKDIR /build/frontend
# Copy the dependency list first: Docker caches this layer, so `npm ci` only
# re-runs when package.json / package-lock.json change, not on every code edit.
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
COPY data/heroes.json /build/data/heroes.json
# Official portraits (Moonton art, not in git). Never fails the build: falls back to initials.
RUN npm run portraits && npm run build

# ---------- stage 2: the Python server ----------
FROM python:3.14-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1

# Hugging Face runs Spaces as user id 1000, so create that user and own the app folder.
RUN useradd --create-home --uid 1000 user
WORKDIR /app

COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt

# Only what the server needs: code, clean data, and the built site. (No secrets, no raw scrapes.)
COPY --chown=user backend/ backend/
COPY --chown=user scraper/ scraper/
COPY --chown=user data/heroes.json data/pro_matches.json data/season_matches.json data/season_win_rates.json data/hero_tags.json data/
COPY --chown=user --from=frontend /build/frontend/dist frontend/dist

USER user

ENV PORT=7860
EXPOSE 7860
CMD ["sh", "-c", "uvicorn backend.main:app --host 0.0.0.0 --port ${PORT}"]
