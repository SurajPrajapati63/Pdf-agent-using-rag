# PDF RAG Chat App

A full-stack PDF question-answering app:
- `client`: Next.js frontend
- `server`: Express + LangChain backend with OpenAI embeddings/chat

## Prerequisites

- Node.js 18+
- npm
- An OpenAI API key with available quota

## Project Structure

- `client/` - UI for PDF upload and chat
- `server/` - API for indexing PDFs and answering questions

## Setup

### 1. Install dependencies

```bash
cd server
npm install

cd ../client
npm install
```

### 2. Configure environment variables

Create `server/.env`:

```env
OPENAI_API_KEY=your_real_openai_api_key
EMBEDDING_MODEL=text-embedding-3-small
CHAT_MODEL=gpt-4o-mini
```

Create `client/.env.local`:

```env
NEXT_PUBLIC_API_BASE_URL=http://localhost:8000
```

## Run the app

Open two terminals.

### Terminal 1: backend

```bash
cd server
npm run dev
```

Server runs on `http://localhost:8000`.

### Terminal 2: frontend

```bash
cd client
npm run dev
```

Client runs on `http://localhost:3000`.

## API Endpoints

- `GET /` - health check
- `POST /upload/pdf` - upload and index a PDF file (`form-data`, key: `pdf`)
- `GET /chat?message=...` - ask a question against indexed PDF chunks

## Notes

- Upload at least one PDF before using chat.
- If you see `401 invalid_api_key`, check `OPENAI_API_KEY` in `server/.env`.
- If you see `429 insufficient_quota`, add billing/credits or use another OpenAI key.
