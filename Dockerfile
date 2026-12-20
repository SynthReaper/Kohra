FROM node:24-bookworm-slim AS ui
WORKDIR /build/frontend
COPY frontend/package*.json ./
RUN npm ci
COPY frontend/ ./
COPY evidence/trials.json evidence/stack.json /build/evidence/
RUN npm run build

FROM python:3.12-slim
WORKDIR /app
COPY backend/infra/demo.txt ./
RUN pip install --no-cache-dir -r demo.txt && mkdir .local && chown 10001:10001 .local
COPY backend/ ./backend/
COPY --from=ui /build/frontend/dist ./frontend/dist
COPY frontend/public/ ./frontend/public/
ENV KOHRA_POLICY=embedded KOHRA_DEMO=1 PYTHONDONTWRITEBYTECODE=1
USER 10001:10001
EXPOSE 8765
HEALTHCHECK --interval=30s --timeout=5s CMD ["python", "-c", "import json,urllib.request; exit(json.load(urllib.request.urlopen('http://127.0.0.1:8765/api/health',timeout=3))['policy']!='ready')"]
CMD ["python","-m","uvicorn","replay.app:app","--app-dir","backend","--host","0.0.0.0","--port","8765","--workers","1","--no-access-log"]
