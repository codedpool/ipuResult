"""IPU Result API — the single backend.

Serves every route the Next.js frontend calls (the client proxies /api/* here
via a rewrite, so requests arrive same-origin with cookies intact):

  public          GET  /api/result/{rollno}, GET /api/batch-info
  auth            POST /api/auth/login|logout, GET /api/auth/me
  admin-only      POST /api/admin/edit, GET /api/download-excel,
                  POST /api/ingest (+ status/publish)
"""
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.config import FRONTEND_ORIGIN
from app import auth
from app.routes import (admin_edit, batch_info, chat, excel, ingest, results,
                        admin_sections, simulator, stats)

app = FastAPI(title="IPU Result API")

# Only matters for direct browser calls to :8000 in development; production
# traffic comes through the Next.js rewrite proxy and is same-origin.
app.add_middleware(
    CORSMiddleware,
    allow_origins=[FRONTEND_ORIGIN],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth.router)
app.include_router(results.router)
app.include_router(batch_info.router)
app.include_router(excel.router)
app.include_router(admin_edit.router)
app.include_router(admin_sections.router)
app.include_router(ingest.router)
app.include_router(stats.router)
app.include_router(simulator.router)
app.include_router(chat.router)


@app.get("/")
def root():
    return {"status": "up"}
