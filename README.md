# Multimodal AI Knowledge Assistant

A full-stack AI workspace for uploading PDF documents, audio recordings, and video files, generating structured summaries, asking grounded questions with streaming responses, and jumping straight to cited pages or media timestamps.

---

## Project Overview

Technical documents, lectures, meetings, and recorded demos are often trapped in separate formats that are slow to skim or cross-reference. Multimodal AI Knowledge Assistant unifies document and multimedia workflows into a single workspace:

- Upload PDFs, audio, or video files through one interface.
- Extract page-level document text and timestamped speech transcripts automatically.
- Index chunks with source metadata inside a persistent vector database.
- Ask questions against a selected file and navigate directly to the cited PDF page or audio/video timestamp.

---

## Key Features

- **Multimodal File Ingestion:** Supports `.pdf`, `.mp3`, `.wav`, `.m4a`, `.mp4`, and `.webm` uploads with client and server validation (extensions, MIME types, header checks, empty-file rejection, size limits, and UUID filename sanitization).
- **Document Extraction & Speech Transcription:** Extracts page-numbered PDF text with `PyPDF` and transcribes audio/video using configurable local `faster-whisper` or hosted Whisper API while preserving segment start and end timestamps.
- **Vector Embeddings & Semantic Retrieval:** Chunks extracted text and transcript segments with page numbers or `[start_time, end_time]` metadata and stores per-document embeddings in ChromaDB (supporting local `sentence-transformers` or OpenAI embeddings).
- **Retrieval-Augmented Generation (RAG) & Grounded Citations:** Retrieves top matching document chunks alongside recent conversation turns and generates Groq LLM answers via LangChain with clickable `Page N` and `Play MM:SS` citations.
- **Streaming Responses:** Streams chat tokens over Server-Sent Events (SSE) with abort (`Stop`), error recovery (`Retry`), and automatic persistence in PostgreSQL or SQLite.
- **AI Summarization:** Generates full-content summaries (with map-reduce chunking for longer documents or transcripts), caches them in the database, and supports on-demand regeneration.
- **Timestamp-Based Media Search & Playback:** Combines keyword and semantic search to locate spoken topics and streams audio/video via HTTP `206 Partial Content` byte-range requests for accurate seeking.
- **Document Management:** Real-time ingestion status polling (`pending` → `processing` → `ready` / `failed`), confirmation dialog before deletion, and coordinated cleanup of database rows, ChromaDB vectors, and uploaded files.
- **Responsive Light-Theme Interface:** Clean SaaS-style workspace supporting desktop and mobile drawers, safe Markdown rendering (`react-markdown` + `remark-gfm`), copy actions, and a compact interactive **System Health** popover.
- **Dockerized Deployment:** Multi-container setup orchestrating PostgreSQL 16, FastAPI, and an Nginx-served React frontend with persistent volumes and health checks.

---

## Architecture

```mermaid
flowchart LR
    User["User Browser"] --> UI["React + TypeScript + Vite UI"]

    subgraph Frontend["Frontend"]
        UI -->|"REST + SSE /api/*"| API["FastAPI Backend"]
        UI -->|"HTTP 206 Range /api/media/{id}"| API
    end

    subgraph Ingestion["Ingestion and Embedding Pipeline"]
        API -->|"UUID Storage"| Storage["Upload Storage"]
        API -->|"PDF Text"| PyPDF["PyPDF Extractor"]
        API -->|"Audio / Video ASR"| Whisper["Whisper (Local or API)"]
        PyPDF --> Chunker["Chunker (Page / Timestamp Metadata)"]
        Whisper --> Chunker
        Chunker --> Embedder["Embedding Provider (Local / OpenAI)"]
        Embedder --> Chroma["ChromaDB Vector Store"]
    end

    subgraph Query["Persistence, RAG, and Citations"]
        API -->|"Metadata, History, Summaries"| DB["PostgreSQL / SQLite (SQLAlchemy)"]
        API -->|"Document-Scoped Retrieval"| Chroma
        Chroma -->|"Top Chunks + Metadata"| RAG["LangChain RAG + Groq LLM"]
        DB -->|"Recent Conversation History"| RAG
        RAG -->|"Streamed Answer + Citations"| API
    end
```

1. **Ingestion:** Uploaded files are validated, stored under UUID-prefixed names, recorded as `pending` in SQLAlchemy, and queued via FastAPI `BackgroundTasks`.
2. **Extraction & Indexing:** PDFs extract text page-by-page; audio and video files are transcribed into timestamped segments. Text chunks retain `page_number` or `start_time`/`end_time` metadata and are indexed into ChromaDB.
3. **Retrieval, Streaming & Playback:** Chat queries retrieve document-scoped chunks from ChromaDB, incorporate recent database chat history, stream Groq tokens over SSE, and return structured citation metadata linked to the PDF viewer or HTTP range media player.

---

## Technology Stack

- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS, `react-markdown`, `remark-gfm`
- **Backend:** Python 3.11, FastAPI, Uvicorn, SQLAlchemy 2.0, Pydantic Settings, PyPDF, `python-multipart`
- **AI / LLM:** LangChain, `langchain-groq`, Groq LLM API, `faster-whisper` / OpenAI Whisper API, `sentence-transformers` / OpenAI Embeddings
- **Database & Vector Store:** PostgreSQL 16 (production / Docker), SQLite (default local development), ChromaDB
- **Infrastructure:** Docker, Docker Compose, Nginx (`nginxinc/nginx-unprivileged`), GitHub Actions CI, Render (`render.yaml`) & Vercel (`frontend/vercel.json`) deployment configs
- **Testing:** Pytest, `pytest-cov`, `httpx`, Vitest, React Testing Library, `@vitest/coverage-v8`

---

## Project Structure

```text
ai-multimedia-qa/
├── .github/workflows/ci.yml        # CI pipeline (backend tests, frontend checks, Docker builds)
├── .env.example                    # Root Docker Compose environment template
├── docker-compose.yml              # Full-stack Compose definition (postgres, backend, frontend)
├── render.yaml                     # Render blueprint for API, PostgreSQL, and persistent disk
├── backend/
│   ├── app/
│   │   ├── api/routes/             # FastAPI endpoints (health, documents, chat, summaries, timestamps, media)
│   │   ├── core/                   # Settings and logging configuration
│   │   ├── db/                     # SQLAlchemy base, ORM models, session and health checks
│   │   ├── schemas/                # Pydantic request and response schemas
│   │   ├── services/               # Storage, PDF, Whisper, ChromaDB, vector, ingestion, and RAG services
│   │   └── main.py                 # FastAPI application entrypoint and CORS setup
│   ├── tests/
│   │   ├── integration/            # Route-level API and media streaming integration tests
│   │   └── unit/                   # Service, storage, schema, RAG, and config unit tests
│   ├── .env.example                # Backend environment template
│   ├── Dockerfile
│   ├── pyproject.toml              # Pytest and coverage configuration
│   └── requirements.txt
└── frontend/
    ├── src/
    │   ├── api/                    # Typed REST, XHR upload, and SSE streaming clients
    │   ├── components/             # Layout, upload, PDF viewer, media player, summary, chat, and common UI
    │   ├── hooks/                  # Document status polling and media seek hooks
    │   ├── types/                  # Shared API TypeScript definitions
    │   ├── utils/                  # Formatting helpers
    │   └── __tests__/              # Vitest API, component, and workspace workflow tests
    ├── .env.example                # Frontend environment template
    ├── Dockerfile
    ├── nginx.conf
    ├── package.json
    └── vercel.json                 # Vercel SPA rewrite configuration
```

---

## Installation and Local Development

### Prerequisites

- **Python** `3.11+`
- **Node.js** `20+` and `npm`
- **ffmpeg** installed on your system `PATH` (required when `WHISPER_MODE=local`)
- A **[Groq API key](https://console.groq.com/)** for chat Q&A and summarization
- Optional: **Docker Desktop / Docker Engine** (for PostgreSQL or full-stack Compose runs)

### 1. Clone the Repository

```bash
git clone https://github.com/pritt18/ai-multimedia-qa.git
cd ai-multimedia-qa
```

### 2. Backend Setup

#### Windows (PowerShell)

```powershell
cd backend
python -m venv venv
.\venv\Scripts\Activate.ps1
pip install -r requirements.txt
Copy-Item .env.example .env
```

#### Linux / macOS

```bash
cd backend
python3 -m venv venv
source venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
```

Edit `backend/.env` and set your `GROQ_API_KEY`. By default, `DATABASE_URL` in `backend/.env.example` uses local SQLite (`sqlite:///./data/assistant.db`), allowing local runs without a PostgreSQL server. To connect to PostgreSQL locally instead, set:

```env
DATABASE_URL=postgresql+psycopg2://postgres:postgres@localhost:5432/multimodal_assistant
```

Start the FastAPI development server from `backend/`:

```bash
uvicorn app.main:app --reload
```

Backend API runs at `http://localhost:8000`.

### 3. Frontend Setup

In a separate terminal from the repository root:

```bash
cd frontend
npm ci
cp .env.example .env   # Windows PowerShell: Copy-Item .env.example .env
npm run dev
```

Frontend runs at `http://localhost:5173`.

---

## Environment Configuration

Never commit `.env` files containing real credentials. Configure values from the provided `.env.example` templates.

### Backend (`backend/.env` from `backend/.env.example`)

| Variable | Default | Description |
| :--- | :--- | :--- |
| `APP_NAME` | `Multimodal AI Knowledge Assistant` | Application title exposed in OpenAPI and `/api/health` |
| `ENVIRONMENT` | `development` | `development`, `test`, or `production` |
| `DATABASE_URL` | `sqlite:///./data/assistant.db` | SQLAlchemy URL (`postgresql+psycopg2://...` for PostgreSQL) |
| `CHROMA_PERSIST_DIR` | `./chroma_data` | Directory path for persisted ChromaDB collections |
| `CHROMA_COLLECTION_NAME` | `knowledge_chunks` | ChromaDB collection name |
| `UPLOAD_DIR` | `./uploads` | Local directory for UUID-named uploaded files |
| `MAX_FILE_SIZE_MB` | `100` | Maximum allowed upload file size in megabytes |
| `CORS_ORIGINS` | `http://localhost:5173,http://127.0.0.1:5173,http://localhost:3000` | Comma-separated allowed origins (`*` is stripped in `production`) |
| `GROQ_API_KEY` | `your_groq_api_key` | Required Groq API key for LLM Q&A, streaming, and summarization |
| `GROQ_MODEL` | `openai/gpt-oss-20b` | Groq chat model ID |
| `WHISPER_MODE` | `local` | `local` (`faster-whisper`) or `api` (Groq / OpenAI Whisper API) |
| `WHISPER_MODEL` | `base` | Local Whisper model size (`tiny`, `base`, `small`, etc.) |
| `EMBEDDING_PROVIDER` | `local` | `local` (`sentence-transformers`) or `openai` |
| `EMBEDDING_MODEL` | `all-MiniLM-L6-v2` | SentenceTransformer model name when `EMBEDDING_PROVIDER=local` |
| `OPENAI_API_KEY` | `""` | Optional key required only when `EMBEDDING_PROVIDER=openai` or OpenAI Whisper API fallback is used |

### Frontend (`frontend/.env` from `frontend/.env.example`)

| Variable | Default | Description |
| :--- | :--- | :--- |
| `VITE_API_URL` | `http://localhost:8000` | Backend base URL reachable from the user's browser |
| `VITE_MAX_FILE_SIZE_MB` | `100` | Optional client-side upload size limit matching the backend |

### Docker Compose (Root `.env` from `.env.example` or `backend/.env`)

`docker-compose.yml` reads environment variables from `./backend/.env` and optional root `./.env`, overriding `DATABASE_URL` automatically to connect to the Compose `postgres` service (`POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`, plus `GROQ_API_KEY` and `VITE_API_URL`).

---

## Docker Setup

Docker Compose runs **PostgreSQL 16**, **FastAPI**, and an **Nginx-served React build** with persistent volumes (`postgres_data`, `uploads_data`, `chroma_data`).

1. Ensure `GROQ_API_KEY` is configured in `backend/.env` or root `.env` (copied from `.env.example`).
2. Start the full stack:

```bash
docker compose up -d --build
```

3. Check container health and logs:

```bash
docker compose ps
docker compose logs -f backend
```

4. Access running services:
   - **Frontend UI:** `http://localhost:3000`
   - **Backend API:** `http://localhost:8000`
   - **Swagger UI:** `http://localhost:8000/docs`
   - **PostgreSQL:** `localhost:5432`

5. Stop containers (add `-v` only if you want to remove persisted volumes):

```bash
docker compose down
```

> **Local model memory note:** With `WHISPER_MODE=local` and `EMBEDDING_PROVIDER=local`, the backend loads `faster-whisper` (`base`) and `all-MiniLM-L6-v2` in memory (~1–2 GB RAM) and downloads weights on first use. For constrained cloud instances (such as 512 MB RAM tiers), configure `WHISPER_MODE=api` and `EMBEDDING_PROVIDER=openai`.

---

## API Documentation

Interactive OpenAPI specifications are served directly by FastAPI when the backend is running:

- **Swagger UI:** `http://localhost:8000/docs`
- **ReDoc:** `http://localhost:8000/redoc`
- **OpenAPI JSON:** `http://localhost:8000/openapi.json`

Major API route groups under `/api`:

| Group | Endpoints | Purpose |
| :--- | :--- | :--- |
| **Health** | `GET /api/health` | Checks database and ChromaDB readiness (`200 ok` / `503 degraded`) |
| **Documents** | `POST /api/documents/upload`, `GET /api/documents`, `GET /api/documents/{id}`, `GET /api/documents/{id}/status`, `DELETE /api/documents/{id}` | File upload (`202 Accepted`), status polling, metadata/text retrieval, and full deletion cleanup |
| **Chat & Streaming** | `GET /api/documents/{id}/chat`, `POST /api/documents/{id}/chat`, `POST /api/documents/{id}/chat/stream` | Conversation history, grounded Q&A, and SSE token/citation streaming |
| **Summaries** | `POST /api/documents/{id}/summary` | Generates or returns cached summary (`{"refresh": true}` regenerates) |
| **Timestamps & Media** | `POST /api/documents/{id}/timestamps/search`, `GET /api/media/{id}` | Topic search across transcript segments and HTTP `206` byte-range audio/video streaming |

---

## Testing

### Backend (`pytest` + `pytest-cov`)

```bash
cd backend
pytest -v --cov=app --cov-report=term-missing
```

### Frontend (`tsc`, `vitest`, `vite build`)

```bash
cd frontend
npm run typecheck
npm run test:coverage
npm run build
```

---

## Limitations

- **In-Process Background Ingestion:** Document parsing and transcription run inside FastAPI `BackgroundTasks`; restarting the backend process mid-ingestion leaves that file in `processing` until re-uploaded.
- **No OCR for Scanned PDFs:** Text extraction reads embedded PDF text via `PyPDF`. Image-only or scanned PDFs without embedded text fail validation with `"No extractable text found in PDF."`.
- **Single Byte-Range Media Streaming:** `GET /api/media/{id}` supports standard single byte ranges (`bytes=start-end`) rather than `multipart/byteranges`.
- **Single-Workspace Access:** There is currently no authentication or multi-user document isolation layer.
- **Local ML Memory Footprint:** Local Whisper and SentenceTransformer models require roughly 1–2 GB RAM unless switched to API providers (`WHISPER_MODE=api`, `EMBEDDING_PROVIDER=openai`).

---

## Future Improvements

- Offload document ingestion and transcription to a dedicated durable worker queue (e.g., Celery or ARQ backed by Redis).
- Add OCR support (such as Tesseract or vision-based extraction) for scanned PDFs.
- Add user authentication and per-user document/collection isolation.
- Support cloud object storage (such as S3 or Cloudflare R2) alongside managed vector storage for horizontal backend scaling.

1. Upload PDF/audio/video
2. Backend extracts text/transcription
3. Text converted into embeddings
4. Embeddings stored in FAISS vector database
5. User asks questions
6. Relevant context retrieved using semantic similarity
7. LLM generates final answer

---

# AI Workflow

## PDF Pipeline

PDF → Text Extraction → Chunking → Embeddings → FAISS → LLM

## Multimedia Pipeline

Audio/Video → Whisper Transcription → Timestamp Extraction → FAISS → LLM

---

# Screenshots

## Dashboard

![alt text](Dashboard.png)

## Chatbot UI

![alt text](ChatbotUI.png)

## Timestamp Search

![alt text](TimestampSearch.png)

<img width="1115" height="636" alt="image" src="https://github.com/user-attachments/assets/41693cf5-6609-4ca6-af17-19c0804e3951" />



---

# Future Improvements

* User Authentication
* Streaming AI Responses
* MongoDB Integration
* Cloud Storage
* Multi-file Context Search
* Real-time Collaboration

---

# Demo Video

https://drive.google.com/file/d/1S2IXzugnJpjdB7DYgMg1KzWSwbuz0jQU/view?usp=sharing


---

# Live Deployment

Frontend:
https://ai-multimedia-qa-ochre.vercel.app

Backend:
https://ai-multimedia-qa-rbmk.onrender.com/docs


---

# Author

Pritam Gangurde

LinkedIn:
https://www.linkedin.com/in/pritam-gangurde-b51528249

GitHub:
https://github.com/pritt18

Email:
pritamgangurde18@gmail.com

---

# Conclusion

This project demonstrates practical implementation of:

* Retrieval-Augmented Generation (RAG)
* Vector Databases
* Large Language Models
* Multimedia AI Processing
* Full-Stack AI Development

The application provides an intelligent and interactive way to explore documents and multimedia content using AI.
