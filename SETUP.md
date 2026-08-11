# Setup

Get the project running locally: clone, add the `.env` files, install, start.

## Prerequisites

- Node.js 18.18+
- Python 3.12
- Git

## 1. Clone

```powershell
git clone <repo-url>
cd ipuResult
```

## 2. Add the env files

You'll be given two files — place them exactly here (they're gitignored):

- `client/.env` — just `API_URL` (where the FastAPI server runs)
- `server/.env` — database URL, admin credentials, `AUTH_SECRET`

Don't edit them.

## 3. Start the server (FastAPI)

```powershell
cd server
python -m venv venv
venv\Scripts\activate          # PowerShell; use `source venv/bin/activate` on macOS/Linux
pip install -r requirements.txt
uvicorn app.main:app --port 8000
```

Check it's up: <http://localhost:8000> should return `{"status": "up"}`.

## 4. Start the client (Next.js)

In a second terminal:

```powershell
cd client
npm install
npm run dev
```

- Student lookup: <http://localhost:3000>
- Admin console: <http://localhost:3000/admin> — sign in with the admin
  credentials from `server/.env`

Keep both terminals running; the client proxies all `/api/*` requests to the
server on port 8000.

## Troubleshooting

- **Bounced straight back to `/admin/login`** — the server isn't running or
  the `.env` files are missing. Start the server, re-copy both files, and
  restart both processes.
- **`DATABASE_URL is not set` when starting the server** — `server/.env` is
  missing or in the wrong place. It must be directly inside `server/`.
- **API calls fail from the app** — the server isn't running. Start step 3
  first and leave it running.
- **First request is slow after being idle** — the database (Neon) wakes up
  from sleep; just retry.
