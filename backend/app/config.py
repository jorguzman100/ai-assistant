# Read values supplied by Compose from the root .env file
import base64
import hashlib
import os
from pathlib import Path
from urllib.parse import quote, unquote, urlsplit, urlunsplit


APP_ENV = os.getenv("APP_ENV", "")
RUNNING_IN_DOCKER = os.getenv("WELLNESSAI_DOCKER", "").lower() == "true"
# Use the certificate generated for the active run mode
if RUNNING_IN_DOCKER:
    TLS_CERT_PATH = Path("/certs/localhost.crt")
else:
    TLS_CERT_PATH = Path(__file__).resolve().parents[2] / ".local" / "certs" / "localhost.crt"
DATABASE_URL = os.getenv("DATABASE_URL", "")
POSTGRES_PASSWORD = os.getenv("POSTGRES_PASSWORD", "")
# Use the Docker hostnames inside Compose and local hostnames when running in terminals
if DATABASE_URL:
    database_url = urlsplit(DATABASE_URL)
    hostname = database_url.hostname or "localhost"
    if hostname == "db" and not RUNNING_IN_DOCKER:
        hostname = "localhost"
    password_value = POSTGRES_PASSWORD or unquote(database_url.password or "")
    if POSTGRES_PASSWORD or hostname != database_url.hostname:
        username = quote(unquote(database_url.username or "postgres"), safe="")
        password = quote(password_value, safe="")
        port = f":{database_url.port}" if database_url.port else ""
        DATABASE_URL = urlunsplit((
            database_url.scheme,
            f"{username}:{password}@{hostname}{port}" if password else f"{username}@{hostname}{port}",
            database_url.path,
            database_url.query,
            database_url.fragment,
        ))
AUTH_SECRET = os.getenv("AUTH_SECRET", "")
DATA_ENCRYPTION_KEY = os.getenv("DATA_ENCRYPTION_KEY", "")
if not DATA_ENCRYPTION_KEY:
    if RUNNING_IN_DOCKER:
        with open("/secrets/data.key", encoding="utf-8") as key_file:
            DATA_ENCRYPTION_KEY = key_file.read().strip()
    else:
        local_key_path = Path(__file__).resolve().parents[2] / ".local" / "data.key"
        local_key_path.parent.mkdir(mode=0o700, exist_ok=True)
        if not local_key_path.exists():
            local_key_path.write_text(os.urandom(32).hex(), encoding="utf-8")
            local_key_path.chmod(0o600)
        DATA_ENCRYPTION_KEY = local_key_path.read_text(encoding="utf-8").strip()
# Convert existing hex-form local secrets into a valid URL-safe Fernet key
if len(DATA_ENCRYPTION_KEY) != 44:
    DATA_ENCRYPTION_KEY = base64.urlsafe_b64encode(hashlib.sha256(DATA_ENCRYPTION_KEY.encode()).digest()).decode()
FRONTEND_URL = os.getenv("FRONTEND_URL", "https://localhost:5173")
BACKEND_URL = os.getenv("BACKEND_URL", "https://localhost:8000")
GROQ_API_KEY = os.getenv("GROQ_API_KEY", "")
GROQ_MODEL = os.getenv("GROQ_MODEL", "openai/gpt-oss-20b")
OPENROUTER_API_KEY = os.getenv("OPENROUTER_API_KEY", "")
OPENROUTER_MODEL = os.getenv("OPENROUTER_MODEL", "openrouter/free")
GEMINI_API_KEY = os.getenv("GEMINI_API_KEY", "")
GEMINI_MODEL = os.getenv("GEMINI_MODEL", "gemini-3.5-flash-lite")
OPENAI_API_KEY = os.getenv("OPENAI_API_KEY", "")
OPENAI_MODEL = os.getenv("OPENAI_MODEL", "gpt-4o-mini")
PAID_AI_FALLBACK_ENABLED = os.getenv("PAID_AI_FALLBACK_ENABLED", "")
AI_REFRESH_LIMIT_COUNT = int(os.getenv("AI_REFRESH_LIMIT_COUNT", "3"))
AI_REFRESH_WINDOW_SECONDS = int(os.getenv("AI_REFRESH_WINDOW_SECONDS", "30"))
GOOGLE_CLIENT_ID = os.getenv("GOOGLE_CLIENT_ID", "")
GOOGLE_CLIENT_SECRET = os.getenv("GOOGLE_CLIENT_SECRET", "")
GITHUB_CLIENT_ID = os.getenv("GITHUB_CLIENT_ID", "")
GITHUB_CLIENT_SECRET = os.getenv("GITHUB_CLIENT_SECRET", "")
EMAIL_PREVIEW = os.getenv("EMAIL_PREVIEW", "")
SMTP_HOST = os.getenv("SMTP_HOST", "")
SMTP_PORT = os.getenv("SMTP_PORT", "")
SMTP_FROM = os.getenv("SMTP_FROM", "")
SMTP_USERNAME = os.getenv("SMTP_USERNAME", "")
SMTP_PASSWORD = os.getenv("SMTP_PASSWORD", "")
if not RUNNING_IN_DOCKER and SMTP_HOST == "mailpit":
    SMTP_HOST = ""
    SMTP_FROM = ""
    SMTP_USERNAME = ""
    SMTP_PASSWORD = ""
    EMAIL_PREVIEW = "true"
