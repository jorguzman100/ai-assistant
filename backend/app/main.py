# Start the database bootstrap and expose the scaffold health endpoint
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.bootstrap import bootstrap
from app.config import APP_ENV


# Finish the schema and seed transaction before accepting requests
@asynccontextmanager
async def lifespan(app):
    bootstrap()
    yield


app = FastAPI(title="WellnessAI", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173"],
    allow_methods=["*"],
    allow_headers=["*"],
)


# Report the runtime environment
@app.get("/api/health")
def health():
    return {"status": "ok", "env": APP_ENV}
