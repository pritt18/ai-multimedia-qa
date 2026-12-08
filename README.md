# AI Document & Multimedia Q&A Web Application

An AI-powered workspace that unifies PDF documents, audio recordings, and video files into a single semantic knowledge base. Upload content to extract text or timestamped transcripts, generate cached summaries, ask grounded questions over streaming RAG, and jump directly to cited pages or playback timestamps.

## Key Features

- **Multimodal Ingestion:** Upload and validate `.pdf`, `.mp3`, `.wav`, `.m4a`, `.mp4`, and `.webm` files with background status tracking (`pending` → `processing` → `ready`).
- **Text Extraction & Transcription:** Extract page-indexed PDF text with `PyPDF` and transcribe audio/video with segment timestamps via `faster-whisper` or Whisper API.
- **Semantic Search & RAG:** Index chunks in ChromaDB and answer questions via LangChain + Groq using document-scoped context and recent chat history.
- **Grounded Citations:** Click `Page N` badges to highlight PDF sections or `Play MM:SS` badges to jump straight to exact audio/video playback positions.
- **Topic Timestamp Search & Media Streaming:** Search spoken topics across transcripts and stream media with HTTP `206` byte-range seeking.
- **AI Summarization:** Generate full-content summaries (with map-reduce for longer files), cached in the database with on-demand refresh.
- **Streaming Chat & Document Management:** Real-time SSE token streaming with cancel/retry support, confirmation-guarded deletion, and coordinated DB/vector/file cleanup.

## Tech Stack

- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS, `react-markdown`, `remark-gfm`
- **Backend:** Python 3.11, FastAPI, Uvicorn, SQLAlchemy 2.0, Pydantic Settings, PyPDF
- **AI / ML:** LangChain, `langchain-groq`, Groq LLM API, `faster-whisper` / Whisper API, `sentence-transformers` / OpenAI Embeddings
- **Database & Vector Store:** PostgreSQL 16 (Docker / production), SQLite (default local dev), ChromaDB
- **Infrastructure & Testing:** Docker, Docker Compose, Nginx, GitHub Actions, Pytest, `pytest-cov`, Vitest, React Testing Library

## Architecture

```mermaid
flowchart LR
    UI["React + TypeScript UI"] -->|"REST, SSE & HTTP 206"| API["FastAPI Backend"]
    API -->|"PDF / Audio / Video"| Proc["PyPDF & Whisper"]
    Proc -->|"Chunks + Page / Time Metadata"| Embed["Embeddings (Local / OpenAI)"]
    Embed --> Chroma["ChromaDB"]
    API -->|"Docs, History & Summaries"| DB["PostgreSQL / SQLite"]
    Chroma -->|"Top Chunks"| RAG["LangChain + Groq LLM"]
    DB -->|"Chat History"| RAG
    RAG -->|"Streamed Answer + Citations"| API
```

## Getting Started

### Prerequisites

Python `3.11+`, Node.js `20+`, `ffmpeg` (for `WHISPER_MODE=local`), and a [Groq API key](https://console.groq.com/).

### Local Setup

```bash
git clone https://github.com/pritt18/ai-multimedia-qa.git
cd ai-multimedia-qa
```

**Backend** (`http://localhost:8000` — uses local SQLite by default unless `DATABASE_URL` points to PostgreSQL):

```bash
cd backend
python -m venv venv
# Windows: .\venv\Scripts\Activate.ps1 | Linux/macOS: source venv/bin/activate
pip install -r requirements.txt
cp .env.example .env   # Windows: Copy-Item .env.example .env (then set GROQ_API_KEY)
uvicorn app.main:app --reload
```

**Frontend** (`http://localhost:5173`):

```bash
cd frontend
npm ci
cp .env.example .env   # Windows: Copy-Item .env.example .env
npm run dev
```

## Environment Variables

Place backend settings in `backend/.env`, frontend settings in `frontend/.env`, and optional Compose overrides in root `.env`. See `backend/.env.example`, `frontend/.env.example`, and `.env.example` for the complete configuration reference:

| Variable | Default | Purpose |
| :--- | :--- | :--- |
| `GROQ_API_KEY` | `your_groq_api_key` | Required Groq API key for RAG chat and summarization |
| `GROQ_MODEL` | `openai/gpt-oss-20b` | Groq chat completion model |
| `DATABASE_URL` | `sqlite:///./data/assistant.db` | Database connection URL (`postgresql+psycopg2://...` for PostgreSQL) |
| `WHISPER_MODE` | `local` | Transcription mode (`local` or `api`) |
| `WHISPER_MODEL` | `base` | Local `faster-whisper` model size |
| `EMBEDDING_PROVIDER` | `local` | Embedding backend (`local` or `openai`) |
| `EMBEDDING_MODEL` | `all-MiniLM-L6-v2` | SentenceTransformer model for local embeddings |
| `OPENAI_API_KEY` | `""` | Optional key when `EMBEDDING_PROVIDER=openai` or OpenAI Whisper API is used |
| `VITE_API_URL` | `http://localhost:8000` | Backend API base URL used by the Vite frontend |

## Docker Setup

Configure `GROQ_API_KEY` in `backend/.env` or root `.env`, then start PostgreSQL (`localhost:5432`), FastAPI (`http://localhost:8000`), and the React UI (`http://localhost:3000`):

```bash
docker compose up -d --build
docker compose down
```

## API Documentation

When the backend is running locally, interactive OpenAPI documentation is available at:

- **Swagger UI:** `http://localhost:8000/docs`
- **ReDoc:** `http://localhost:8000/redoc`

## Testing

```bash
# Backend
cd backend && pytest -v --cov=app --cov-report=term-missing

# Frontend
cd frontend && npm run typecheck && npm run test:coverage && npm run build
```

## Future Improvements

- Durable background task queue (Celery or ARQ with Redis) for large ingestion jobs.
- OCR pipeline for scanned, image-only PDF documents.
- User authentication and per-user document isolation.
- Cloud object storage (S3/R2) for uploaded media files.
