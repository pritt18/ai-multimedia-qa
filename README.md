# Multimodal AI Knowledge Assistant

A full-stack AI web application for uploading PDF documents, audio recordings, and video files, generating full-content summaries, asking grounded questions through a streaming chatbot, and jumping straight to cited timestamps in audio or video playback.

---

## Core Features

- **Multimodal Ingestion:** Upload `.pdf`, `.mp3`, `.wav`, `.m4a`, `.mp4`, and `.webm` files with extension, MIME type, header, and file-size validation.
- **Asynchronous Processing Pipeline:** Tracks ingestion states (`pending` → `processing` → `ready` / `failed`) while extracting page-numbered PDF text or transcribing audio/video with start/end timestamps.
- **Persistent Vector Retrieval:** Preserves page numbers for PDFs and `[start_time, end_time]` bounds for media chunks in ChromaDB, scoped per document.
- **Grounded Conversational Q&A:** LangChain + Groq LLM responses using retrieved context and recent conversation history, streamed over Server-Sent Events (SSE) with abort support and persisted in PostgreSQL/SQLite.
- **Actionable Citations:** Clickable `Page N` chips highlight and scroll to cited PDF sections; clickable `Play MM:SS` chips seek and play the exact media segment.
- **Full-Content Summarization:** Summarizes the complete extracted document or transcript (using a map-reduce pass for long files), cached in the database with on-demand refresh.
- **Topic Timestamp Search & Media Streaming:** Hybrid keyword + semantic topic search across transcript segments paired with HTTP `206 Partial Content` byte-range audio/video streaming.

---

## Architecture & Data Flow

```text
React + TypeScript + Vite UI
   │
   ├── REST + SSE (/api/documents, /summary, /chat/stream, /timestamps/search)
   ├── HTTP Range Stream (/api/media/{id})
   ▼
FastAPI Backend
   ├── Storage & Validation ──► Local / Persistent Volume (UPLOAD_DIR)
   ├── Ingestion Worker     ──► PyPDF / Whisper ──► Chunker ──► ChromaDB (CHROMA_PERSIST_DIR)
   ├── SQLAlchemy ORM       ──► PostgreSQL (or SQLite for local dev)
   └── LangChain RAG        ──► ChromaDB Retrieval + History ──► Groq LLM API
```

1. **Upload:** Files are sanitized, validated, saved with UUID filenames, and queued for background ingestion (`202 Accepted`).
2. **Indexing:** PDFs are extracted page-by-page; audio/video files are transcribed via local `faster-whisper` or hosted Whisper API (`WHISPER_MODE=local|api`). Chunks retain page numbers or timestamp spans and are indexed in ChromaDB.
3. **Query & Playback:** Chat queries retrieve document-scoped chunks, stream tokens over SSE, persist turns, and emit clickable page or timestamp citations. Media playback requests use HTTP byte ranges (`206 Partial Content`) for reliable browser seeking.

---

## Tech Stack

- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS, Vitest, React Testing Library
- **Backend:** Python 3.11, FastAPI, SQLAlchemy 2.0, Pydantic Settings, LangChain, Groq LLM API, Faster Whisper / Whisper API, PyPDF, ChromaDB, PostgreSQL (with SQLite local dev option)
- **Infrastructure & CI:** Docker, Docker Compose, Nginx (unprivileged), GitHub Actions

---

## Screenshots

> Screenshots for the current interface are pending capture.

- *Workspace & Library Sidebar* — `[Placeholder: add screenshot of PDF/media sidebar and upload dropzone]`
- *PDF Q&A with Page Citations* — `[Placeholder: add screenshot of summary, extracted text viewer, and page citation jump]`
- *Audio/Video Player & Timestamp Search* — `[Placeholder: add screenshot of media player, topic search results, and Play citation chips]`

---

## Local Setup

### Prerequisites

- Python `3.11+`
- Node.js `20+` and npm
- `ffmpeg` installed on your system path (required if using `WHISPER_MODE=local`)
- A [Groq API key](https://console.groq.com/) for LLM Q&A and summarization

### 1. Backend Setup

#### Windows (PowerShell)

```powershell
cd backend
python -m venv venv
.\venv\Scripts\Activate.ps1
pip install -r requirements.txt
Copy-Item .env.example .env
```

Edit `backend/.env` and set `GROQ_API_KEY`. By default, `DATABASE_URL` uses local SQLite (`./data/assistant.db`) so you can run locally without a PostgreSQL server, or point `DATABASE_URL` to a local PostgreSQL instance.

Start the API server:

```powershell
uvicorn app.main:app --reload
```

#### Linux / macOS

```bash
cd backend
python3 -m venv venv
source venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
```

Edit `backend/.env` with your `GROQ_API_KEY`, then run:

```bash
uvicorn app.main:app --reload
```

Backend runs at `http://localhost:8000`.

### 2. Frontend Setup

```bash
cd frontend
npm ci
cp .env.example .env   # Windows: Copy-Item .env.example .env
npm run dev
```

Frontend runs at `http://localhost:5173`.

---

## Docker Compose Setup

Docker Compose runs **PostgreSQL 16**, the **FastAPI backend**, and the **Nginx-served React frontend** together with persistent volumes (`postgres_data`, `uploads_data`, `chroma_data`).

1. Create a root `.env` from `.env.example` (or export `GROQ_API_KEY` in your shell):

   ```bash
   cp .env.example .env   # Windows: Copy-Item .env.example .env
   ```

2. Build and start the stack:

   ```bash
   docker compose up --build
   ```

3. Access the services:
   - **Frontend UI:** `http://localhost:3000`
   - **Backend API & Docs:** `http://localhost:8000/docs`
   - **PostgreSQL:** `localhost:5432` (configured automatically via `DATABASE_URL` in `docker-compose.yml`)

> **Local resource note:** When `WHISPER_MODE=local` and `EMBEDDING_PROVIDER=local` are enabled, the backend loads `faster-whisper` (`base`) and `sentence-transformers` (`all-MiniLM-L6-v2`) in memory, which requires roughly **1–2 GB of RAM** and downloads model weights on first use.

---

## Environment Variables

### Backend (`backend/.env`)

| Variable | Default | Description |
| :--- | :--- | :--- |
| `ENVIRONMENT` | `development` | `development`, `test`, or `production` |
| `DATABASE_URL` | `sqlite:///./data/assistant.db` | SQLAlchemy connection URL (`postgresql+psycopg2://...` in Compose/prod) |
| `CHROMA_PERSIST_DIR` | `./chroma_data` | Persistent ChromaDB directory |
| `CHROMA_COLLECTION_NAME` | `knowledge_chunks` | ChromaDB collection name |
| `UPLOAD_DIR` | `./uploads` | Directory for uploaded files |
| `MAX_FILE_SIZE_MB` | `100` | Maximum allowed upload size in MB |
| `CORS_ORIGINS` | `http://localhost:5173,...` | Comma-separated allowed frontend origins (`*` is stripped in `production`) |
| `GROQ_API_KEY` | `""` | Groq API key for LLM Q&A / summarization (and Whisper API mode) |
| `GROQ_MODEL` | `llama-3.1-8b-instant` | Groq chat model name |
| `WHISPER_MODE` | `local` | `local` (`faster-whisper`) or `api` (Groq/OpenAI Whisper API) |
| `WHISPER_MODEL` | `base` | Local Whisper model size (`tiny`, `base`, `small`, etc.) |
| `EMBEDDING_PROVIDER` | `local` | `local` (`sentence-transformers`) or `openai` |
| `EMBEDDING_MODEL` | `all-MiniLM-L6-v2` | Local SentenceTransformer model name |
| `OPENAI_API_KEY` | `""` | Required if `EMBEDDING_PROVIDER=openai` or using OpenAI Whisper fallback |

### Frontend (`frontend/.env`)

| Variable | Default | Description |
| :--- | :--- | :--- |
| `VITE_API_URL` | `http://localhost:8000` | Backend base URL reachable from the user's browser |
| `VITE_MAX_FILE_SIZE_MB` | `100` | Client-side upload size limit matching backend |

---

## API Overview

Interactive OpenAPI documentation is available locally when the backend is running:
- **Swagger UI:** `http://localhost:8000/docs`
- **ReDoc:** `http://localhost:8000/redoc`

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/health` | Database and ChromaDB readiness status |
| `POST` | `/api/documents/upload` | Upload PDF, audio, or video (`202 Accepted`, background ingestion) |
| `GET` | `/api/documents` | List uploaded documents and metadata |
| `GET` | `/api/documents/{id}` | Retrieve document details, extracted text, and transcript segments |
| `GET` | `/api/documents/{id}/status` | Poll ingestion status (`pending`, `processing`, `ready`, `failed`) |
| `DELETE` | `/api/documents/{id}` | Delete database records, ChromaDB vectors, and stored file |
| `POST` | `/api/documents/{id}/summary` | Generate or retrieve cached summary (`{"refresh": true}` to regenerate) |
| `GET` | `/api/documents/{id}/chat` | Retrieve conversation history |
| `POST` | `/api/documents/{id}/chat` | Ask a question and receive grounded answer + citations |
| `POST` | `/api/documents/{id}/chat/stream` | Stream SSE `token` and `done` events with citations |
| `POST` | `/api/documents/{id}/timestamps/search` | Search audio/video segments by topic |
| `GET` | `/api/media/{id}` | Stream audio/video with HTTP `206` byte-range support |

---

## Testing & Coverage

### Backend (`pytest` + `pytest-cov`)

```bash
cd backend
pytest -v --cov=app --cov-report=term-missing
```

### Frontend (`vitest` + React Testing Library)

```bash
cd frontend
npm run typecheck
npm run test:coverage
npm run build
```

---

## Deployment Notes (Vercel + Render)

Reference configuration files are included in [frontend/vercel.json](frontend/vercel.json) and [render.yaml](render.yaml).

- **Frontend (Vercel):**
  - Set the Vercel Root Directory to `frontend`.
  - Configure `VITE_API_URL` to your deployed backend URL (e.g., `https://<your-backend-service>.onrender.com`).
  - `frontend/vercel.json` handles client-side SPA routing rewrites.
- **Backend & Database (Render):**
  - `render.yaml` provisions a Python web service (`rootDir: backend`), a managed PostgreSQL database (`DATABASE_URL`), and a persistent disk mounted at `/app/storage` (`UPLOAD_DIR=/app/storage/uploads`, `CHROMA_PERSIST_DIR=/app/storage/chroma_data`).
  - **Persistent Storage Warning:** Local file uploads and ChromaDB indices require a mounted persistent disk in hosted environments. On ephemeral container filesystems without a persistent disk, files and vectors are lost on redeploy or restart; production scale-out would require object storage (e.g., S3/R2) and a managed vector database or Chroma server.
  - **Memory & Provider Selection:** On smaller cloud instances (such as 512 MB RAM tiers), set `WHISPER_MODE=api` (uses Groq/OpenAI Whisper API) and `EMBEDDING_PROVIDER=openai` instead of loading local PyTorch/Whisper models in memory.
  - **CORS:** Set `CORS_ORIGINS` to your exact frontend origin (e.g., `https://<your-app>.vercel.app`). Wildcard `*` origins are stripped when `ENVIRONMENT=production`.

---

## Limitations & Future Improvements

- **Background Ingestion:** Ingestion uses FastAPI `BackgroundTasks` inside the API process; an unexpected worker restart mid-job leaves a document in `processing` until re-uploaded. Moving ingestion to a dedicated task queue (e.g., Celery/ARQ + Redis) would improve durability.
- **OCR Support:** Scanned/image-only PDFs without embedded text return a validation error (`No extractable text found in PDF.`).
- **Single-Range Media Streaming:** `GET /api/media/{id}` handles standard single byte ranges (`bytes=start-end`) rather than `multipart/byteranges`.
- **Multi-User Auth:** Adding user authentication and per-user document isolation is straightforward on top of the current SQLAlchemy schema.
