# Run the schema bootstrap and expose the health and authentication API
import base64
import hashlib
import hmac
import json
import re
import secrets
import smtplib
import ssl
import struct
import time
import uuid
from typing import Literal
import urllib.error
import urllib.parse
import urllib.request
from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone
from email.message import EmailMessage

from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError
from psycopg.types.json import Jsonb
from fastapi import FastAPI, Header, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from starlette.responses import RedirectResponse

from app.database.bootstrap import bootstrap
from app.config import APP_ENV, AUTH_SECRET, EMAIL_PREVIEW, FRONTEND_URL, BACKEND_URL, GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GITHUB_CLIENT_ID, GITHUB_CLIENT_SECRET, SMTP_FROM, SMTP_HOST, SMTP_PASSWORD, SMTP_PORT, SMTP_USERNAME
from app.database.db import get_conn

password_hasher = PasswordHasher()
access_seconds = 15 * 60
refresh_days = 7
verification_hours = 24
reset_minutes = 30


# Check the basic email shape using Python's built-in regular expressions
def valid_email(value):
    return bool(re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", value.strip()))


# Finish the schema and seed transaction before accepting requests
@asynccontextmanager
async def lifespan(app):
    bootstrap()
    print("\033[96mWellnessAI services\033[0m", flush=True)
    print(f"\033[92mFrontend  {FRONTEND_URL or 'http://localhost:5173'}\033[0m", flush=True)
    print(f"\033[94mBackend   {BACKEND_URL or 'http://localhost:8000'}\033[0m", flush=True)
    print("\033[95mMailpit   http://localhost:8025\033[0m", flush=True)
    print("\033[90mPostgreSQL localhost:5432\033[0m", flush=True)
    yield


app = FastAPI(title="WellnessAI", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173"],
    allow_methods=["*"],
    allow_headers=["*"],
)


class RegisterInput(BaseModel):
    display_name: str = Field(min_length=1, max_length=120)
    email: str = Field(min_length=3, max_length=320)
    password: str = Field(min_length=8, max_length=256)
    totp_enabled: bool = False


class LoginInput(BaseModel):
    email: str = Field(min_length=3, max_length=320)
    password: str
    totp_code: str | None = None


class TokenInput(BaseModel):
    token: str


class ResetInput(BaseModel):
    token: str
    password: str = Field(min_length=8, max_length=256)


class EmailInput(BaseModel):
    email: str = Field(min_length=3, max_length=320)


class TotpConfirmInput(BaseModel):
    setup_token: str
    code: str = Field(min_length=6, max_length=6)


class TotpLoginInput(BaseModel):
    challenge_token: str
    code: str = Field(min_length=6, max_length=6)


# Keep onboarding values inside the fields and ranges supported by the schema
class ProfileInput(BaseModel):
    age: int = Field(ge=13, le=120)
    gender: Literal["female", "male", "other", "prefer_not_to_say"]
    height_cm: float = Field(gt=0, le=300)
    weight_kg: float = Field(gt=0, le=700)
    occupation_type: Literal["desk_job", "active_job", "mixed", "student", "retired", "other"] | None = None
    activity_level: Literal["sedentary", "light", "moderate", "active", "very_active"] | None = None
    weekly_activity_sessions: int | None = Field(default=None, ge=0, le=7)
    avg_session_length: Literal["15_30", "30_60", "60_plus"] | None = None
    fitness_level: Literal["beginner", "intermediate", "advanced"] | None = None
    endurance_run_minutes: int = Field(ge=0, le=32767)
    endurance_walk_minutes: int = Field(ge=0, le=32767)
    strength_pushups: int = Field(ge=0, le=32767)
    strength_squats: int = Field(ge=0, le=32767)
    preferred_environment: Literal["home", "gym", "outdoors", "mixed"] | None = None
    preferred_time_of_day: Literal["morning", "afternoon", "evening", "flexible"] | None = None
    exercise_types: list[Literal["cardio", "strength", "flexibility", "sports"]] = Field(default_factory=list)
    avg_sleep_hours: float | None = Field(default=None, ge=0, le=24)
    water_goal_glasses: int | None = Field(default=None, ge=1, le=32767)
    meditation_minutes: int | None = Field(default=None, ge=0, le=32767)
    outdoor_walking_minutes: int | None = Field(default=None, ge=0, le=32767)
    dietary_preferences: list[str] = Field(default_factory=list)
    dietary_restrictions: list[str] = Field(default_factory=list)
    health_limitations: list[str] = Field(default_factory=list)
    unit_preference: Literal["metric", "imperial"] = "metric"


class ConsentInput(BaseModel):
    terms_of_service: bool
    health_data: bool
    ai_processing: bool = False


class GoalInput(BaseModel):
    topic: str = Field(min_length=1, max_length=40)
    metric: str = Field(min_length=1, max_length=40)
    direction: Literal["increase", "decrease"]
    start_value: float = Field(ge=0, le=999999.99)
    target_value: float = Field(ge=0, le=999999.99)
    goal_key: Literal["weight_loss", "muscle_gain", "endurance", "activity_level", "habits"] | None = None
    component_key: str | None = Field(default=None, max_length=40)
    enabled: bool = True


class ProfileUpdateInput(BaseModel):
    consents: ConsentInput | None = None
    profile: ProfileInput | None = None
    goals: list[GoalInput] | None = None
    onboarding: bool = False


class WeightLogInput(BaseModel):
    weight_kg: float = Field(gt=0, le=500)
    recorded_at: datetime | None = None
    note: str | None = Field(default=None, max_length=1000)


class ActivityLogInput(BaseModel):
    activity_type: Literal["walk", "run", "cycle", "strength", "yoga", "swim", "sport", "other"]
    intensity: Literal["light", "moderate", "vigorous"]
    duration_minutes: int = Field(ge=1, le=600)
    performed_at: datetime | None = None
    note: str | None = Field(default=None, max_length=1000)
    strength_pushups: int | None = Field(default=None, ge=0, le=32767)
    strength_squats: int | None = Field(default=None, ge=0, le=32767)
    endurance_run_minutes: int | None = Field(default=None, ge=0, le=32767)
    endurance_walk_minutes: int | None = Field(default=None, ge=0, le=32767)
    custom_activity: str | None = Field(default=None, max_length=80)


class HabitLogInput(BaseModel):
    habit_type: Literal["sleep_hours", "meditation_minutes", "water_glasses", "outdoor_minutes"]
    value: float = Field(ge=0, le=9999.99)
    unit: str = Field(min_length=1, max_length=40)
    logged_at: datetime | None = None
    note: str | None = Field(default=None, max_length=1000)


# Hash one-time tokens before storing or looking them up
def token_hash(value):
    return hashlib.sha256(value.encode()).hexdigest()


# Encode JWT parts with URL-safe base64 without padding
def encode_part(value):
    raw = json.dumps(value, separators=(",", ":")).encode()
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode()


# Sign a short-lived access token with the configured application secret
def create_access_token(user):
    now = int(datetime.now(timezone.utc).timestamp())
    header = encode_part({"alg": "HS256", "typ": "JWT"})
    payload = encode_part({"sub": str(user["id"]), "email": user["email"], "iat": now, "exp": now + access_seconds})
    unsigned = f"{header}.{payload}"
    signature = hmac.new(AUTH_SECRET.encode(), unsigned.encode(), hashlib.sha256).digest()
    return f"{unsigned}.{base64.urlsafe_b64encode(signature).rstrip(b'=').decode()}"


# Verify access token signature and expiration before loading its account
def get_authenticated_user(authorization):
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Sign in to continue.")
    token = authorization[7:]
    try:
        header, payload, signature = token.split(".")
        unsigned = f"{header}.{payload}"
        expected = base64.urlsafe_b64encode(hmac.new(AUTH_SECRET.encode(), unsigned.encode(), hashlib.sha256).digest()).rstrip(b"=").decode()
        if not hmac.compare_digest(signature, expected):
            raise ValueError("bad signature")
        data = json.loads(base64.urlsafe_b64decode(payload + "=" * (-len(payload) % 4)))
        if data["exp"] <= int(datetime.now(timezone.utc).timestamp()):
            raise ValueError("expired token")
    except (ValueError, KeyError, json.JSONDecodeError):
        raise HTTPException(status_code=401, detail="Your session has expired. Sign in again.")
    with get_conn() as conn:
        user = conn.execute("SELECT id, email, email_verified, display_name, totp_enabled FROM users WHERE id = %s", (data["sub"],)).fetchone()
    if not user or not user["email_verified"]:
        raise HTTPException(status_code=403, detail="Verify your email before continuing.")
    return user


# Create an opaque rotating refresh token and a short-lived access token
def issue_session(conn, user):
    refresh_token = secrets.token_urlsafe(48)
    expires_at = datetime.now(timezone.utc) + timedelta(days=refresh_days)
    conn.execute(
        "INSERT INTO refresh_tokens (id, user_id, token_hash, expires_at) VALUES (%s, %s, %s, %s)",
        (uuid.uuid4(), user["id"], token_hash(refresh_token), expires_at),
    )
    return {"access_token": create_access_token(user), "refresh_token": refresh_token, "token_type": "bearer", "expires_in": access_seconds, "user": {"id": str(user["id"]), "email": user["email"], "display_name": user["display_name"], "email_verified": user["email_verified"], "totp_enabled": user["totp_enabled"]}}


# Store an expiring, single-use email verification or reset token
def create_email_token(conn, user_id, purpose, expires_at):
    raw_token = secrets.token_urlsafe(32)
    conn.execute(
        "INSERT INTO auth_tokens (id, user_id, purpose, token_hash, expires_at) VALUES (%s, %s, %s, %s, %s)",
        (uuid.uuid4(), user_id, purpose, token_hash(raw_token), expires_at),
    )
    return raw_token


# Make a six-digit TOTP value for the current thirty-second time window
def totp_value(secret, timestamp=None):
    timestamp = timestamp or time.time()
    key = base64.b32decode(secret + "=" * (-len(secret) % 8))
    counter = int(timestamp // 30)
    digest = hmac.new(key, struct.pack(">Q", counter), hashlib.sha1).digest()
    offset = digest[-1] & 15
    number = struct.unpack(">I", digest[offset:offset + 4])[0] & 0x7fffffff
    return str(number % 1_000_000).zfill(6)


# Accept a TOTP value within one thirty-second window of the current time
def valid_totp(secret, code):
    if not code or not code.isdigit() or len(code) != 6:
        return False
    now = time.time()
    return any(hmac.compare_digest(totp_value(secret, now + offset * 30), code) for offset in (-1, 0, 1))


# Save the authenticator secret encrypted by PostgreSQL's built-in pgcrypto extension
def encrypt_totp_secret(conn, secret):
    return conn.execute("SELECT pgp_sym_encrypt(%s, %s) AS secret", (secret, AUTH_SECRET)).fetchone()["secret"]


# Read the encrypted authenticator secret only for a verified setup or login flow
def decrypt_totp_secret(conn, encrypted):
    return conn.execute("SELECT pgp_sym_decrypt(%s, %s) AS secret", (encrypted, AUTH_SECRET)).fetchone()["secret"]


# Send a token link through configured SMTP or return it in local email preview
def send_auth_email(address, subject, message, path, token):
    link = f"{FRONTEND_URL.rstrip('/')}{path}?token={token}"
    if (SMTP_HOST or SMTP_FROM or SMTP_USERNAME or SMTP_PASSWORD) and not (SMTP_HOST and SMTP_FROM):
        raise HTTPException(status_code=503, detail="SMTP_HOST and SMTP_FROM are both required in .env to send email.")
    if SMTP_HOST and SMTP_FROM:
        email = EmailMessage()
        email["Subject"] = subject
        email["From"] = SMTP_FROM
        email["To"] = address
        email.set_content(f"{message}\n\n{link}\n")
        try:
            port = int(SMTP_PORT or 587)
        except ValueError as error:
            raise HTTPException(status_code=503, detail="SMTP_PORT must be a number, usually 587.") from error
        try:
            if SMTP_HOST == "mailpit":
                with smtplib.SMTP(SMTP_HOST, port) as server:
                    server.send_message(email)
            elif port == 465:
                with smtplib.SMTP_SSL(SMTP_HOST, port, context=ssl.create_default_context()) as server:
                    if SMTP_USERNAME:
                        server.login(SMTP_USERNAME, SMTP_PASSWORD)
                    server.send_message(email)
            else:
                with smtplib.SMTP(SMTP_HOST, port) as server:
                    server.starttls(context=ssl.create_default_context())
                    if SMTP_USERNAME:
                        server.login(SMTP_USERNAME, SMTP_PASSWORD)
                    server.send_message(email)
            return {"delivery": "email", "link": None}
        except (OSError, smtplib.SMTPException) as error:
            raise HTTPException(status_code=502, detail="Email could not be sent. Check the SMTP settings in .env.") from error
    if APP_ENV != "production" and EMAIL_PREVIEW.lower() == "true":
        return {"delivery": "preview", "link": link}
    raise HTTPException(status_code=503, detail="Email delivery is not configured.")


# Call a trusted HTTPS JSON endpoint for OAuth code exchange and profile lookup
def oauth_request(url, data=None, headers=None):
    request_headers = {"Accept": "application/json", **(headers or {})}
    body = None
    if data is not None:
        body = urllib.parse.urlencode(data).encode()
        request_headers["Content-Type"] = "application/x-www-form-urlencoded"
    request = urllib.request.Request(url, data=body, headers=request_headers)
    try:
        with urllib.request.urlopen(request, timeout=15) as response:
            return json.loads(response.read().decode())
    except (urllib.error.URLError, TimeoutError, json.JSONDecodeError) as error:
        raise HTTPException(status_code=502, detail="The sign-in provider could not be reached. Try again.") from error


# Sign short-lived OAuth state data into a secure, HTTP-only browser cookie
def sign_oauth_state(payload):
    encoded = base64.urlsafe_b64encode(json.dumps(payload, separators=(",", ":")).encode()).rstrip(b"=").decode()
    signature = hmac.new(AUTH_SECRET.encode(), encoded.encode(), hashlib.sha256).digest()
    return f"{encoded}.{base64.urlsafe_b64encode(signature).rstrip(b'=').decode()}"


# Verify the signed state cookie and its short expiration
def read_oauth_state(value):
    try:
        encoded, signature = value.split(".")
        expected = base64.urlsafe_b64encode(hmac.new(AUTH_SECRET.encode(), encoded.encode(), hashlib.sha256).digest()).rstrip(b"=").decode()
        if not hmac.compare_digest(signature, expected):
            raise ValueError("bad signature")
        payload = json.loads(base64.urlsafe_b64decode(encoded + "=" * (-len(encoded) % 4)))
        if payload["expires"] < int(time.time()):
            raise ValueError("expired state")
        return payload
    except (ValueError, KeyError, json.JSONDecodeError):
        raise HTTPException(status_code=400, detail="Sign-in expired. Please try again.")


# Report the runtime environment
@app.get("/api/health")
def health():
    return {"status": "ok", "env": APP_ENV}


# Create an account and send or preview its verification link
@app.post("/api/auth/register")
def register(data: RegisterInput):
    if not valid_email(data.email):
        raise HTTPException(status_code=422, detail="Enter a valid email address.")
    email = str(data.email).lower()
    with get_conn() as conn:
        exists = conn.execute("SELECT id FROM users WHERE email = %s", (email,)).fetchone()
        if exists:
            raise HTTPException(status_code=409, detail="An account with this email already exists.")
        if not data.display_name.strip():
            raise HTTPException(status_code=422, detail="Tell us how to address you.")
        user_id = uuid.uuid4()
        totp_secret = base64.b32encode(secrets.token_bytes(20)).decode().rstrip("=") if data.totp_enabled else None
        encrypted_secret = encrypt_totp_secret(conn, totp_secret) if totp_secret else None
        user = conn.execute(
            "INSERT INTO users (id, email, password_hash, display_name, totp_secret_enc, totp_enabled) VALUES (%s, %s, %s, %s, %s, false) RETURNING id, email, email_verified, display_name, totp_enabled",
            (user_id, email, password_hasher.hash(data.password), data.display_name.strip(), encrypted_secret),
        ).fetchone()
        token = create_email_token(conn, user_id, "email_verification", datetime.now(timezone.utc) + timedelta(hours=verification_hours))
        delivery = send_auth_email(user["email"], "Verify your WellnessAI email", "Use this link to verify your email address. The link expires in 24 hours.", "/verify", token)
    message = "Verification email sent. Check your inbox." if delivery["delivery"] == "email" else "Local email preview only. No email was sent. Open the link below to verify your account."
    return {"message": message, "email": user["email"], "delivery": delivery["delivery"], "verification_link": delivery["link"]}


# Verify the email address with a valid, unused token
@app.post("/api/auth/verify-email")
def verify_email(data: TokenInput):
    with get_conn() as conn:
        row = conn.execute("SELECT id, user_id FROM auth_tokens WHERE purpose = 'email_verification' AND token_hash = %s AND used_at IS NULL AND expires_at > now()", (token_hash(data.token),)).fetchone()
        if not row:
            raise HTTPException(status_code=400, detail="This verification link is invalid or expired.")
        conn.execute("UPDATE auth_tokens SET used_at = now() WHERE id = %s", (row["id"],))
        user = conn.execute("UPDATE users SET email_verified = true WHERE id = %s RETURNING id, email, email_verified, display_name, totp_enabled, totp_secret_enc", (row["user_id"],)).fetchone()
        if user["totp_secret_enc"] and not user["totp_enabled"]:
            setup_token = create_email_token(conn, user["id"], "totp_setup", datetime.now(timezone.utc) + timedelta(minutes=10))
            secret = decrypt_totp_secret(conn, user["totp_secret_enc"])
            label = urllib.parse.quote(f"WellnessAI:{user['email']}")
            uri = f"otpauth://totp/{label}?secret={secret}&issuer=WellnessAI&algorithm=SHA1&digits=6&period=30"
            return {"totp_setup_required": True, "setup_token": setup_token, "secret": secret, "otpauth_uri": uri}
        session = issue_session(conn, user)
    return session


# Enable two-factor only after the user confirms a real authenticator code
@app.post("/api/auth/totp/confirm")
def confirm_totp(data: TotpConfirmInput):
    with get_conn() as conn:
        row = conn.execute("SELECT id, user_id FROM auth_tokens WHERE purpose = 'totp_setup' AND token_hash = %s AND used_at IS NULL AND expires_at > now()", (token_hash(data.setup_token),)).fetchone()
        if not row:
            raise HTTPException(status_code=400, detail="Two-factor setup expired. Verify your email again.")
        user = conn.execute("SELECT id, email, email_verified, display_name, totp_enabled, totp_secret_enc FROM users WHERE id = %s", (row["user_id"],)).fetchone()
        if not user or not user["email_verified"] or not user["totp_secret_enc"]:
            raise HTTPException(status_code=400, detail="Two-factor setup is not available for this account.")
        secret = decrypt_totp_secret(conn, user["totp_secret_enc"])
        if not valid_totp(secret, data.code):
            raise HTTPException(status_code=400, detail="That authenticator code is not correct. Try the current six-digit code.")
        conn.execute("UPDATE auth_tokens SET used_at = now() WHERE id = %s", (row["id"],))
        user = conn.execute("UPDATE users SET totp_enabled = true WHERE id = %s RETURNING id, email, email_verified, display_name, totp_enabled", (user["id"],)).fetchone()
        session = issue_session(conn, user)
    return session


# Let the user skip optional two-factor setup and discard its pending secret
@app.post("/api/auth/totp/skip")
def skip_totp(data: TokenInput):
    with get_conn() as conn:
        row = conn.execute("SELECT id, user_id FROM auth_tokens WHERE purpose = 'totp_setup' AND token_hash = %s AND used_at IS NULL AND expires_at > now()", (token_hash(data.token),)).fetchone()
        if not row:
            raise HTTPException(status_code=400, detail="Two-factor setup expired. Verify your email again.")
        conn.execute("UPDATE auth_tokens SET used_at = now() WHERE id = %s", (row["id"],))
        user = conn.execute("UPDATE users SET totp_secret_enc = NULL, totp_enabled = false WHERE id = %s RETURNING id, email, email_verified, display_name, totp_enabled", (row["user_id"],)).fetchone()
        session = issue_session(conn, user)
    return session


# Resend verification while invalidating older unused links
@app.post("/api/auth/resend-verification")
def resend_verification(data: EmailInput):
    if not valid_email(data.email):
        raise HTTPException(status_code=422, detail="Enter a valid email address.")
    with get_conn() as conn:
        user = conn.execute("SELECT id, email_verified FROM users WHERE email = %s", (str(data.email).lower(),)).fetchone()
        if not user or user["email_verified"]:
            return {"message": "If the account needs verification, a new link has been sent.", "verification_link": None}
        conn.execute("UPDATE auth_tokens SET used_at = now() WHERE user_id = %s AND purpose = 'email_verification' AND used_at IS NULL", (user["id"],))
        token = create_email_token(conn, user["id"], "email_verification", datetime.now(timezone.utc) + timedelta(hours=verification_hours))
        delivery = send_auth_email(str(data.email), "Verify your WellnessAI email", "Use this link to verify your email address. The link expires in 24 hours.", "/verify", token)
    message = "Verification email sent. Check your inbox." if delivery["delivery"] == "email" else "Local email preview only. No email was sent. Open the link below to verify your account."
    return {"message": message, "delivery": delivery["delivery"], "verification_link": delivery["link"]}


# Check password and the demo TOTP code shape before issuing a session
@app.post("/api/auth/login")
def login(data: LoginInput):
    if not valid_email(data.email):
        raise HTTPException(status_code=422, detail="Enter a valid email address.")
    with get_conn() as conn:
        user = conn.execute("SELECT id, email, email_verified, password_hash, display_name, totp_enabled, totp_secret_enc FROM users WHERE email = %s", (str(data.email).lower(),)).fetchone()
        valid_password = False
        if user and user["password_hash"]:
            try:
                valid_password = password_hasher.verify(user["password_hash"], data.password)
            except VerifyMismatchError:
                pass
        if not valid_password:
            raise HTTPException(status_code=401, detail="Email or password is incorrect.")
        if user["totp_enabled"] and not user["totp_secret_enc"] and APP_ENV != "production":
            # Clear the broken pre-enrollment state from development accounts created by the old stub
            user = conn.execute("UPDATE users SET totp_enabled = false WHERE id = %s RETURNING id, email, email_verified, password_hash, display_name, totp_enabled, totp_secret_enc", (user["id"],)).fetchone()
        if user["totp_enabled"]:
            if not data.totp_code:
                raise HTTPException(status_code=401, detail="Enter the 6-digit code from your authenticator.")
            secret = decrypt_totp_secret(conn, user["totp_secret_enc"])
            if not valid_totp(secret, data.totp_code):
                raise HTTPException(status_code=401, detail="That authenticator code is not correct.")
        if not user["email_verified"]:
            raise HTTPException(status_code=403, detail="Verify your email before signing in.")
        conn.execute("UPDATE users SET last_login_at = now() WHERE id = %s", (user["id"],))
        return issue_session(conn, user)


# Rotate the refresh token after invalidating the presented one
@app.post("/api/auth/refresh")
def refresh(data: TokenInput):
    with get_conn() as conn:
        row = conn.execute("SELECT id, user_id FROM refresh_tokens WHERE token_hash = %s AND revoked_at IS NULL AND expires_at > now()", (token_hash(data.token),)).fetchone()
        if not row:
            raise HTTPException(status_code=401, detail="Your session has expired. Sign in again.")
        conn.execute("UPDATE refresh_tokens SET revoked_at = now() WHERE id = %s", (row["id"],))
        user = conn.execute("SELECT id, email, email_verified, display_name, totp_enabled FROM users WHERE id = %s", (row["user_id"],)).fetchone()
        if not user or not user["email_verified"]:
            raise HTTPException(status_code=401, detail="Your session has expired. Sign in again.")
        return issue_session(conn, user)


# Revoke the current refresh token at sign out
@app.post("/api/auth/logout")
def logout(data: TokenInput):
    with get_conn() as conn:
        conn.execute("UPDATE refresh_tokens SET revoked_at = now() WHERE token_hash = %s AND revoked_at IS NULL", (token_hash(data.token),))
    return {"message": "Signed out."}


# Create a password reset link without revealing whether an email is registered
@app.post("/api/auth/forgot-password")
def forgot_password(data: EmailInput):
    if not valid_email(data.email):
        raise HTTPException(status_code=422, detail="Enter a valid email address.")
    with get_conn() as conn:
        user = conn.execute("SELECT id FROM users WHERE email = %s", (str(data.email).lower(),)).fetchone()
        if not user:
            return {"message": "If an account exists, a reset link has been sent.", "reset_link": None}
        conn.execute("UPDATE auth_tokens SET used_at = now() WHERE user_id = %s AND purpose = 'password_reset' AND used_at IS NULL", (user["id"],))
        token = create_email_token(conn, user["id"], "password_reset", datetime.now(timezone.utc) + timedelta(minutes=reset_minutes))
        delivery = send_auth_email(str(data.email), "Reset your WellnessAI password", "Use this link to reset your password. The link expires in 30 minutes.", "/reset", token)
    message = "If an account exists, a reset email has been sent." if delivery["delivery"] == "email" else "Local email preview only. No email was sent. Open the link below to reset your password."
    return {"message": message, "delivery": delivery["delivery"], "reset_link": delivery["link"]}


# Set a new password once using an unexpired reset token and revoke sessions
@app.post("/api/auth/reset-password")
def reset_password(data: ResetInput):
    with get_conn() as conn:
        row = conn.execute("SELECT id, user_id FROM auth_tokens WHERE purpose = 'password_reset' AND token_hash = %s AND used_at IS NULL AND expires_at > now()", (token_hash(data.token),)).fetchone()
        if not row:
            raise HTTPException(status_code=400, detail="This reset link is invalid or expired.")
        conn.execute("UPDATE auth_tokens SET used_at = now() WHERE id = %s", (row["id"],))
        conn.execute("UPDATE users SET password_hash = %s WHERE id = %s", (password_hasher.hash(data.password), row["user_id"]))
        conn.execute("UPDATE refresh_tokens SET revoked_at = now() WHERE user_id = %s AND revoked_at IS NULL", (row["user_id"],))
    return {"message": "Password updated. Please sign in."}


# Read the configured client details for one of the two supported providers
def oauth_settings(provider):
    if provider == "google":
        return GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET
    return GITHUB_CLIENT_ID, GITHUB_CLIENT_SECRET


# Start the provider's authorization-code flow with state and PKCE protection
@app.get("/api/auth/oauth/{provider}/start")
def start_oauth(provider: str):
    if provider not in {"google", "github"}:
        raise HTTPException(status_code=404, detail="Choose Google or GitHub.")
    client_id, client_secret = oauth_settings(provider)
    if not client_id or not client_secret:
        url = f"{FRONTEND_URL}/?oauth_error={urllib.parse.quote(provider.title() + ' sign-in is not configured. Add its client ID and secret to .env.') }"
        return RedirectResponse(url)

    state = secrets.token_urlsafe(32)
    verifier = secrets.token_urlsafe(48)
    nonce = secrets.token_urlsafe(32)
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b"=").decode()
    callback_url = f"{BACKEND_URL.rstrip('/')}/api/auth/oauth/{provider}/callback"
    if provider == "google":
        authorize_url = "https://accounts.google.com/o/oauth2/v2/auth"
        parameters = {"client_id": client_id, "redirect_uri": callback_url, "response_type": "code", "scope": "openid email profile", "state": state, "nonce": nonce, "code_challenge": challenge, "code_challenge_method": "S256", "prompt": "select_account"}
    else:
        authorize_url = "https://github.com/login/oauth/authorize"
        parameters = {"client_id": client_id, "redirect_uri": callback_url, "scope": "read:user user:email", "state": state, "code_challenge": challenge, "code_challenge_method": "S256"}

    response = RedirectResponse(f"{authorize_url}?{urllib.parse.urlencode(parameters)}")
    response.set_cookie("oauth_flow", sign_oauth_state({"provider": provider, "state": state, "verifier": verifier, "nonce": nonce, "expires": int(time.time()) + 300}), httponly=True, secure=APP_ENV == "production", samesite="lax", max_age=300, path="/api/auth/oauth")
    return response


# Exchange a provider identity code for a short-lived app session exchange token
def complete_oauth(provider, request, code, state, error):
    cookie = request.cookies.get("oauth_flow")
    if error or not code or not state or not cookie:
        return RedirectResponse(f"{FRONTEND_URL}/?oauth_error={urllib.parse.quote(provider.title() + ' sign-in was cancelled or failed.')}")
    flow = read_oauth_state(cookie)
    if flow["provider"] != provider or not hmac.compare_digest(flow["state"], state):
        raise HTTPException(status_code=400, detail="Sign-in check failed. Please try again.")
    client_id, client_secret = oauth_settings(provider)
    callback_url = f"{BACKEND_URL.rstrip('/')}/api/auth/oauth/{provider}/callback"

    if provider == "google":
        tokens = oauth_request("https://oauth2.googleapis.com/token", {"client_id": client_id, "client_secret": client_secret, "code": code, "code_verifier": flow["verifier"], "redirect_uri": callback_url, "grant_type": "authorization_code"})
        access_token = tokens.get("access_token")
        id_parts = tokens.get("id_token", "").split(".")
        if not access_token or len(id_parts) != 3:
            raise HTTPException(status_code=401, detail="Google did not return a valid identity token.")
        try:
            claims = json.loads(base64.urlsafe_b64decode(id_parts[1] + "=" * (-len(id_parts[1]) % 4)))
        except (ValueError, json.JSONDecodeError) as error:
            raise HTTPException(status_code=401, detail="Google did not return a valid identity token.") from error
        if claims.get("iss") not in {"https://accounts.google.com", "accounts.google.com"} or claims.get("aud") != client_id or claims.get("nonce") != flow["nonce"] or int(claims.get("exp", 0)) <= int(time.time()) or claims.get("email_verified") not in {True, "true"}:
            raise HTTPException(status_code=401, detail="Google could not verify this account.")
        profile = oauth_request("https://openidconnect.googleapis.com/v1/userinfo", headers={"Authorization": f"Bearer {access_token}"})
        if profile.get("sub") != claims.get("sub") or profile.get("email") != claims.get("email") or profile.get("email_verified") not in {True, "true"}:
            raise HTTPException(status_code=401, detail="Google could not verify this account.")
        identity = {"id": profile.get("sub"), "email": profile.get("email"), "name": profile.get("name") or profile.get("email")}
    else:
        tokens = oauth_request("https://github.com/login/oauth/access_token", {"client_id": client_id, "client_secret": client_secret, "code": code, "redirect_uri": callback_url, "code_verifier": flow["verifier"]})
        access_token = tokens.get("access_token")
        if not access_token:
            raise HTTPException(status_code=401, detail="GitHub did not return an access token.")
        headers = {"Authorization": f"Bearer {access_token}", "User-Agent": "WellnessAI", "X-GitHub-Api-Version": "2022-11-28"}
        profile = oauth_request("https://api.github.com/user", headers=headers)
        emails = oauth_request("https://api.github.com/user/emails", headers=headers)
        email = next((item["email"] for item in emails if item.get("primary") and item.get("verified")), None)
        if not email:
            raise HTTPException(status_code=400, detail="Verify a primary email address in GitHub and try again.")
        identity = {"id": str(profile["id"]), "email": email, "name": profile.get("name") or profile.get("login") or email}

    if not identity.get("id") or not identity.get("email") or not valid_email(identity["email"]):
        raise HTTPException(status_code=401, detail=f"{provider.title()} did not return a verified email address.")
    with get_conn() as conn:
        linked = conn.execute("SELECT users.id FROM oauth_accounts JOIN users ON users.id = oauth_accounts.user_id WHERE oauth_accounts.provider = %s AND oauth_accounts.provider_user_id = %s", (provider, identity["id"])).fetchone()
        if linked:
            user = conn.execute("SELECT id, email, email_verified, display_name, totp_enabled FROM users WHERE id = %s", (linked["id"],)).fetchone()
        else:
            user = conn.execute("SELECT id FROM users WHERE email = %s", (identity["email"].lower(),)).fetchone()
            if user:
                user = conn.execute("UPDATE users SET email_verified = true WHERE id = %s RETURNING id", (user["id"],)).fetchone()
            else:
                user = conn.execute("INSERT INTO users (id, email, email_verified, display_name) VALUES (%s, %s, true, %s) RETURNING id", (uuid.uuid4(), identity["email"].lower(), identity["name"])).fetchone()
            conn.execute("INSERT INTO oauth_accounts (id, user_id, provider, provider_user_id) VALUES (%s, %s, %s, %s)", (uuid.uuid4(), user["id"], provider, identity["id"]))
            user = conn.execute("SELECT id, email, email_verified, display_name, totp_enabled FROM users WHERE id = %s", (user["id"],)).fetchone()
        exchange = create_email_token(conn, user["id"], "oauth_exchange", datetime.now(timezone.utc) + timedelta(minutes=2))
    return RedirectResponse(f"{FRONTEND_URL}/?oauth_token={urllib.parse.quote(exchange)}")


# Handle the Google sign-in redirect
@app.get("/api/auth/oauth/google/callback")
def google_oauth_callback(request: Request, code: str | None = None, state: str | None = None, error: str | None = None):
    response = complete_oauth("google", request, code, state, error)
    response.delete_cookie("oauth_flow", path="/api/auth/oauth")
    return response


# Handle the GitHub sign-in redirect
@app.get("/api/auth/oauth/github/callback")
def github_oauth_callback(request: Request, code: str | None = None, state: str | None = None, error: str | None = None):
    response = complete_oauth("github", request, code, state, error)
    response.delete_cookie("oauth_flow", path="/api/auth/oauth")
    return response


# Turn the one-time OAuth exchange code into the app's normal JWT session
@app.post("/api/auth/oauth/exchange")
def oauth_exchange(data: TokenInput):
    with get_conn() as conn:
        row = conn.execute("SELECT id, user_id FROM auth_tokens WHERE purpose = 'oauth_exchange' AND token_hash = %s AND used_at IS NULL AND expires_at > now()", (token_hash(data.token),)).fetchone()
        if not row:
            raise HTTPException(status_code=400, detail="Sign-in expired. Please try again.")
        conn.execute("UPDATE auth_tokens SET used_at = now() WHERE id = %s", (row["id"],))
        user = conn.execute("SELECT id, email, email_verified, display_name, totp_enabled FROM users WHERE id = %s", (row["user_id"],)).fetchone()
        if user["totp_enabled"]:
            challenge = create_email_token(conn, user["id"], "totp_login", datetime.now(timezone.utc) + timedelta(minutes=5))
            return {"totp_required": True, "challenge_token": challenge, "user": {"email": user["email"], "display_name": user["display_name"]}}
        session = issue_session(conn, user)
    return session


# Complete a provider sign-in that also has app two-factor enabled
@app.post("/api/auth/totp/login")
def totp_login(data: TotpLoginInput):
    with get_conn() as conn:
        row = conn.execute("SELECT id, user_id FROM auth_tokens WHERE purpose = 'totp_login' AND token_hash = %s AND used_at IS NULL AND expires_at > now()", (token_hash(data.challenge_token),)).fetchone()
        if not row:
            raise HTTPException(status_code=400, detail="Two-factor check expired. Sign in again.")
        user = conn.execute("SELECT id, email, email_verified, display_name, totp_enabled, totp_secret_enc FROM users WHERE id = %s", (row["user_id"],)).fetchone()
        if not user or not user["totp_enabled"] or not user["totp_secret_enc"]:
            raise HTTPException(status_code=400, detail="Two-factor check is not available for this account.")
        secret = decrypt_totp_secret(conn, user["totp_secret_enc"])
        if not valid_totp(secret, data.code):
            raise HTTPException(status_code=401, detail="That authenticator code is not correct.")
        conn.execute("UPDATE auth_tokens SET used_at = now() WHERE id = %s", (row["id"],))
        session = issue_session(conn, user)
    return session


# Return the signed-in user's basic account details
@app.get("/api/auth/me")
def me(authorization: str | None = Header(default=None)):
    return get_authenticated_user(authorization)


# Calculate current dashboard metrics from the saved profile, logs, and goals
def recalculate_wellness_score(conn, user_id, persist=True):
    profile = conn.execute("SELECT height_cm, weight_kg, strength_pushups, strength_squats, endurance_run_minutes FROM health_profiles WHERE user_id = %s", (user_id,)).fetchone() or {}
    previous = conn.execute("SELECT * FROM health_metrics WHERE user_id = %s ORDER BY recorded_at DESC LIMIT 1", (user_id,)).fetchone()
    if not previous and not profile:
        return None
    height_cm = float(profile.get("height_cm") or (previous or {}).get("height_cm") or 0)
    weight = float(profile.get("weight_kg") or (previous or {}).get("weight_kg") or 0)
    bmi = round(weight / ((height_cm / 100) ** 2), 1) if height_cm and weight else 0
    bmi_score = round(max(0, 100 - abs(bmi - 21.75) * 5))
    activity = conn.execute("SELECT COUNT(*) AS sessions, COALESCE(SUM(duration_minutes), 0) AS minutes FROM activity_logs WHERE user_id = %s AND performed_at >= date_trunc('week', now())", (user_id,)).fetchone()
    activity_sessions = int(activity["sessions"])
    activity_score = round(min(100, float(activity_sessions) / 5 * 100))
    active_goals = conn.execute("SELECT topic, metric, component_key, direction, start_value, target_value FROM goals WHERE user_id = %s AND status = 'active'", (user_id,)).fetchall()
    week_habits = conn.execute("SELECT habit_type, AVG(value) AS average FROM habit_logs WHERE user_id = %s AND logged_at >= date_trunc('day', now()) GROUP BY habit_type", (user_id,)).fetchall()
    habit_targets = {"sleep_hours": 8, "water_glasses": 8, "outdoor_minutes": 30, "meditation_minutes": 15}
    habit_logs = conn.execute("SELECT habit_type, AVG(value) AS average FROM habit_logs WHERE user_id = %s AND logged_at >= date_trunc('day', now()) GROUP BY habit_type", (user_id,)).fetchall()
    habit_values = {row["habit_type"]: float(row["average"]) for row in habit_logs}
    habit_goal_rows = conn.execute("SELECT metric, component_key, target_value FROM goals WHERE user_id = %s AND topic = 'habits'", (user_id,)).fetchall()
    for row in habit_goal_rows:
        name = row["component_key"] or row["metric"]
        if name in habit_targets:
            habit_targets[name] = float(row["target_value"])
    habit_percentages = [min(100, habit_values.get(key, 0) / target * 100) for key, target in habit_targets.items()]
    habits_score = round(sum(habit_percentages) / 4)
    current_wellness_score = float((previous or {}).get("wellness_score") or 0)
    score = current_wellness_score
    score_components = {"bmi": bmi_score, "activity": activity_score, "progress": 50, "habits": habits_score}
    for _ in range(10):
        progress_values = []
        for goal in active_goals:
            start, target = float(goal["start_value"]), float(goal["target_value"])
            metric_name = goal["component_key"] or goal["metric"]
            current = bmi if metric_name == "bmi" else float(activity_sessions) if metric_name in ("activity_sessions", "weekly_activity_sessions") else current_wellness_score if metric_name == "wellness_score" else weight if metric_name == "weight_kg" else float(habit_values.get(metric_name, 0)) if metric_name in habit_targets else start
            if metric_name == "weekly_activity_minutes":
                current = float(activity["minutes"])
            span = abs(target - start)
            progress = (start - current) / span * 100 if goal["direction"] == "decrease" and span else (current - start) / span * 100 if span else 100
            progress_values.append(max(0, min(100, progress)))
        progress_score = round(sum(progress_values) / len(progress_values)) if progress_values else 50
        score_components = {"bmi": bmi_score, "activity": activity_score, "progress": progress_score, "habits": habits_score}
        next_score = round((bmi_score * 0.3) + (activity_score * 0.3) + (progress_score * 0.2) + (habits_score * 0.2))
        if next_score == current_wellness_score:
            score = next_score
            break
        current_wellness_score = next_score
        score = next_score
    bmi_class = "underweight" if bmi < 18.5 else "normal" if bmi < 25 else "overweight" if bmi < 30 else "obese"
    if persist:
        conn.execute("INSERT INTO health_metrics (user_id, recorded_at, weight_kg, height_cm, activity_sessions, session_minutes, bmi, bmi_class, wellness_score, score_components, note) VALUES (%s, now(), %s, %s, %s, %s, %s, %s, %s, %s, %s)", (user_id, weight, height_cm or None, activity_sessions, round(float(activity["minutes"]) / max(1, activity_sessions)), bmi, bmi_class, score, Jsonb(score_components), None))
    return {"weight_kg": weight, "height_cm": height_cm or None, "activity_sessions": activity_sessions, "session_minutes": round(float(activity["minutes"]) / max(1, activity_sessions)), "bmi": bmi, "bmi_class": bmi_class, "wellness_score": score, "score_components": score_components}


# Return only dashboard data belonging to the authenticated user
@app.get("/api/dashboard")
def dashboard(authorization: str | None = Header(default=None)):
    user = get_authenticated_user(authorization)
    user_id = user["id"]
    with get_conn() as conn:
        calculated_metric = recalculate_wellness_score(conn, user_id, persist=False)
        metrics = conn.execute("SELECT * FROM health_metrics WHERE user_id = %s ORDER BY recorded_at DESC LIMIT 2", (user_id,)).fetchall()
        profile = conn.execute("SELECT height_cm, weight_kg, initial_weight_kg, strength_pushups, strength_squats, endurance_run_minutes, endurance_walk_minutes FROM health_profiles WHERE user_id = %s", (user_id,)).fetchone() or {}
        activities = conn.execute("SELECT activity_type, intensity, duration_minutes, performed_at, note FROM activity_logs WHERE user_id = %s AND performed_at >= date_trunc('week', now()) ORDER BY performed_at DESC", (user_id,)).fetchall()
        habits = conn.execute("SELECT habit_type, AVG(value) AS average FROM habit_logs WHERE user_id = %s AND logged_at >= date_trunc('day', now()) GROUP BY habit_type", (user_id,)).fetchall()
        goals = conn.execute("SELECT id, topic, metric, component_key, direction, start_value, target_value, status FROM goals WHERE user_id = %s ORDER BY created_at", (user_id,)).fetchall()
        recent_metrics = conn.execute("SELECT id, weight_kg, recorded_at FROM health_metrics WHERE user_id = %s ORDER BY recorded_at DESC LIMIT 8", (user_id,)).fetchall()
        achievements = conn.execute("SELECT a.id, a.code, a.title, a.description, a.icon, a.topic, (ua.id IS NOT NULL) AS reached FROM achievements a LEFT JOIN user_achievements ua ON ua.achievement_id = a.id AND ua.user_id = %s ORDER BY a.created_at", (user_id,)).fetchall()
        insights = conn.execute("SELECT id, topic, observation, recommendation, impact, created_at FROM ai_insights WHERE user_id = %s ORDER BY created_at DESC LIMIT 5", (user_id,)).fetchall()
        recommendations = conn.execute("SELECT r.id, r.title, r.body, r.priority, r.created_at, i.topic, i.observation, i.impact FROM ai_recommendations r JOIN ai_insights i ON i.id = r.insight_id WHERE r.user_id = %s AND r.dismissed_at IS NULL ORDER BY r.created_at DESC LIMIT 5", (user_id,)).fetchall()
        weekly_totals = conn.execute("SELECT COUNT(*) AS sessions, COALESCE(SUM(duration_minutes), 0) AS minutes FROM activity_logs WHERE user_id = %s AND performed_at >= date_trunc('week', now())", (user_id,)).fetchone()
        account = conn.execute("SELECT unit_preference, display_name, email FROM users WHERE id = %s", (user_id,)).fetchone()
    latest = dict(metrics[0]) if metrics else calculated_metric
    if latest and calculated_metric:
        latest.update(calculated_metric)
    previous = dict(metrics[1]) if len(metrics) > 1 else None
    if latest and not latest.get("height_cm"):
        latest["height_cm"] = profile.get("height_cm")
    goals_by_metric = {}
    for goal in goals:
        key = goal["component_key"] or goal["metric"]
        goals_by_metric.setdefault(key, []).append(goal)
    goal_progress = []
    categories = [
        ("weight_loss", "Weight loss", ["weight_kg"], [1]),
        ("muscle_gain", "Muscle gain", ["strength_pushups", "strength_squats"], [0.5, 0.5]),
        ("endurance", "Endurance", ["endurance_run_minutes", "endurance_walk_minutes"], [0.5, 0.5]),
        ("activity_level", "Activity level", ["weekly_activity_sessions", "weekly_activity_minutes"], [0.5, 0.5]),
        ("habits", "Habits", ["sleep_hours", "water_glasses", "outdoor_minutes", "meditation_minutes"], [0.25, 0.25, 0.25, 0.25]),
    ]
    habit_target_map = {"sleep_hours": 8, "water_glasses": 8, "outdoor_minutes": 30, "meditation_minutes": 15}
    for category, label, metric_names, weights in categories:
        category_goals = [goal for name in metric_names for goal in goals_by_metric.get(name, []) if goal["topic"] == category and goal["status"] == "active"]
        if category == "habits" and not category_goals:
            category_goals = [{"topic": "habits", "metric": name, "component_key": name, "start_value": 0, "target_value": habit_target_map[name], "status": "active"} for name in metric_names]
        if not category_goals:
            continue
        parts = []
        for goal in category_goals:
            name = goal["component_key"] or goal["metric"]
            target = float(goal["target_value"])
            start = float(goal["start_value"])
            if name == "weight_kg":
                start = float(profile.get("initial_weight_kg") or start)
                current = float(latest.get("weight_kg") or profile.get("weight_kg") or start)
                span = start - target
                progress = (start - current) / span * 100 if span else 100
            elif name in ("strength_pushups", "strength_squats", "endurance_run_minutes", "endurance_walk_minutes"):
                current = profile.get(name)
                current = float(current if current is not None else start)
                span = target - start
                progress = (current - start) / span * 100 if span else (100 if current >= target else 0)
            elif name == "weekly_activity_sessions":
                current = float(weekly_totals["sessions"])
                progress = current / target * 100 if target else 100
                start = 0
            elif name == "weekly_activity_minutes":
                current = float(weekly_totals["minutes"])
                progress = current / target * 100 if target else 100
                start = 0
            else:
                current = float(next((row["average"] for row in habits if row["habit_type"] == name), 0))
                target = float(next((goal["target_value"] for goal in category_goals if (goal["component_key"] or goal["metric"]) == name), habit_target_map[name]))
                progress = current / target * 100 if target else 100
                start = 0
            parts.append({"metric": name, "current": current, "start": start, "target": target, "progress": max(0, min(100, progress)), "weight": weights[metric_names.index(name)]})
        score = sum(part["progress"] * part["weight"] for part in parts)
        goal_progress.append({"key": category, "label": label, "progress": round(score), "parts": parts})
    habit_targets = {name: float(next((goal["target_value"] for goal in goals_by_metric.get(name, []) if goal["topic"] == "habits"), target)) for name, target in habit_target_map.items()}
    return {"user": account, "profile": profile, "unit_preference": account["unit_preference"] if account else "metric", "latest_metric": latest, "previous_metric": previous, "recent_metrics": [dict(row) for row in reversed(recent_metrics)], "activity_logs": [dict(row) for row in activities], "habit_averages": {row["habit_type"]: float(row["average"]) for row in habits}, "habit_targets": habit_targets, "goals": [dict(row) for row in goals], "goal_progress": goal_progress, "achievements": [dict(row) for row in achievements], "insights": [dict(row) for row in insights], "recommendations": [dict(row) for row in recommendations]}


# Store a normalized weight and write the recalculated wellness score
@app.post("/api/health-metrics")
def create_health_metric(data: WeightLogInput, authorization: str | None = Header(default=None)):
    user = get_authenticated_user(authorization)
    with get_conn() as conn:
        profile = conn.execute("SELECT height_cm FROM health_profiles WHERE user_id = %s", (user["id"],)).fetchone() or {}
        height = float(profile.get("height_cm") or 0)
        if not height:
            raise HTTPException(status_code=400, detail="Complete your height in onboarding before logging weight.")
        bmi = round(data.weight_kg / ((height / 100) ** 2), 1)
        conn.execute("INSERT INTO health_metrics (user_id, recorded_at, weight_kg, height_cm, bmi, bmi_class, note) VALUES (%s, %s, %s, %s, %s, %s, %s)", (user["id"], data.recorded_at or datetime.now(timezone.utc), data.weight_kg, height, bmi, "underweight" if bmi < 18.5 else "normal" if bmi < 25 else "overweight" if bmi < 30 else "obese", data.note))
        conn.execute("UPDATE health_profiles SET weight_kg = %s, updated_at = now() WHERE user_id = %s", (data.weight_kg, user["id"]))
        recalculate_wellness_score(conn, user["id"])
    return {"saved": True}


# Store an activity session and update only the supplied fitness measurements
@app.post("/api/activity-logs")
def create_activity_log(data: ActivityLogInput, authorization: str | None = Header(default=None)):
    user = get_authenticated_user(authorization)
    with get_conn() as conn:
        if data.activity_type == "other" and data.custom_activity:
            raise HTTPException(status_code=422, detail="Use the existing 'other' activity type and add the activity name in the note.")
        if data.strength_pushups is not None or data.strength_squats is not None:
            if data.activity_type != "strength":
                raise HTTPException(status_code=422, detail="Strength measurements require a strength entry.")
            conn.execute("UPDATE health_profiles SET strength_pushups = COALESCE(%s, strength_pushups), strength_squats = COALESCE(%s, strength_squats), updated_at = now() WHERE user_id = %s", (data.strength_pushups, data.strength_squats, user["id"]))
        if data.endurance_run_minutes is not None or data.endurance_walk_minutes is not None:
            if data.activity_type != "run":
                raise HTTPException(status_code=422, detail="Endurance measurements require a run entry.")
            conn.execute("UPDATE health_profiles SET endurance_run_minutes = COALESCE(%s, endurance_run_minutes), endurance_walk_minutes = COALESCE(%s, endurance_walk_minutes), updated_at = now() WHERE user_id = %s", (data.endurance_run_minutes, data.endurance_walk_minutes, user["id"]))
        note = data.note
        conn.execute("INSERT INTO activity_logs (user_id, activity_type, intensity, duration_minutes, performed_at, note) VALUES (%s, %s, %s, %s, %s, %s)", (user["id"], data.activity_type, data.intensity, data.duration_minutes, data.performed_at or datetime.now(timezone.utc), note))
        recalculate_wellness_score(conn, user["id"])
    return {"saved": True}


# Store a lifestyle habit and write the recalculated wellness score
@app.post("/api/habit-logs")
def create_habit_log(data: HabitLogInput, authorization: str | None = Header(default=None)):
    user = get_authenticated_user(authorization)
    with get_conn() as conn:
        conn.execute("INSERT INTO habit_logs (user_id, habit_type, value, unit, logged_at, note) VALUES (%s, %s, %s, %s, %s, %s)", (user["id"], data.habit_type, data.value, data.unit, data.logged_at or datetime.now(timezone.utc), data.note))
        recalculate_wellness_score(conn, user["id"])
    return {"saved": True}


# Return onboarding data and use accepted consent plus core profile values as completion state
@app.get("/api/profile")
def get_profile(authorization: str | None = Header(default=None)):
    user = get_authenticated_user(authorization)
    with get_conn() as conn:
        profile = conn.execute(
            "SELECT age, gender, height_cm, weight_kg, target_weight_kg, occupation_type, activity_level, weekly_activity_sessions, avg_session_length, fitness_level, endurance_run_minutes, endurance_walk_minutes, strength_pushups, strength_squats, preferred_environment, preferred_time_of_day, exercise_types, avg_sleep_hours, water_goal_glasses, meditation_minutes, outdoor_minutes, dietary_preferences, dietary_restrictions, health_limitations, initial_age, initial_gender, initial_height_cm, initial_weight_kg, initial_activity_level, initial_weekly_activity_sessions, initial_endurance_run_minutes, initial_endurance_walk_minutes, initial_strength_pushups, initial_strength_squats FROM health_profiles WHERE user_id = %s",
            (user["id"],),
        ).fetchone()
        goals = conn.execute(
            "SELECT topic, metric, component_key, direction, start_value, target_value, status FROM goals WHERE user_id = %s ORDER BY created_at",
            (user["id"],),
        ).fetchall()
        consents = conn.execute(
            "SELECT DISTINCT ON (consent_type) consent_type, granted FROM consent_records WHERE user_id = %s ORDER BY consent_type, granted_at DESC",
            (user["id"],),
        ).fetchall()
        account = conn.execute("SELECT unit_preference FROM users WHERE id = %s", (user["id"],)).fetchone()
    consent_state = {row["consent_type"]: row["granted"] for row in consents}
    profile = profile or {}
    complete = (
        profile.get("age") is not None
        and profile.get("gender") is not None
        and profile.get("height_cm") is not None
        and profile.get("weight_kg") is not None
        and consent_state.get("terms_of_service") is True
        and consent_state.get("health_data") is True
    )
    onboarding_goals = {}
    goal_key_by_metric = {
        "weight_kg": ("weight_loss", "weight_loss_value"),
        "strength_pushups": ("muscle_gain", "muscle_gain_pushups"),
        "strength_squats": ("muscle_gain", "muscle_gain_squats"),
        "endurance_run_minutes": ("general_fitness", "general_fitness_run"),
        "endurance_walk_minutes": ("general_fitness", "general_fitness_walk"),
        "weekly_activity_sessions": ("activity_level_goal", "activity_level_goal_days"),
        "weekly_activity_minutes": ("activity_level_goal", "activity_level_goal_minutes"),
    }
    onboarding_goals["weight_loss"] = any(goal["metric"] == "weight_kg" for goal in goals)
    for goal in goals:
        if goal["topic"] == "habits":
            onboarding_goals["habits"] = goal["status"] == "active"
            habit_keys = {"sleep_hours": "habit_sleep_target", "water_glasses": "habit_water_target", "outdoor_minutes": "habit_outdoor_target", "meditation_minutes": "habit_meditation_target"}
            if goal["metric"] in habit_keys:
                onboarding_goals[habit_keys[goal["metric"]]] = float(goal["target_value"])
        mapping = goal_key_by_metric.get(goal["component_key"] or goal["metric"])
        if mapping:
            key, value_key = mapping
            key = goal["topic"] if goal["topic"] in {"weight_loss", "muscle_gain", "endurance", "activity_level", "habits"} else key
            key = {"endurance": "general_fitness", "activity_level": "activity_level_goal"}.get(key, key)
            onboarding_goals[key] = goal["status"] == "active"
            onboarding_goals[value_key] = float(goal["target_value"])
    return {
        "profile": profile,
        "goals": goals,
        "consents": consent_state,
        "unit_preference": account["unit_preference"] if account else "metric",
        "onboarding_completed": complete,
        "onboarding_goals": onboarding_goals,
    }


# Save consent and wizard data while retaining the original onboarding baseline
@app.put("/api/profile")
def update_profile(data: ProfileUpdateInput, authorization: str | None = Header(default=None)):
    user = get_authenticated_user(authorization)
    if data.consents is None and data.profile is None and data.goals is None:
        raise HTTPException(status_code=422, detail="Submit consent or profile data.")
    if data.consents and (not data.consents.terms_of_service or not data.consents.health_data):
        raise HTTPException(status_code=422, detail="Terms of service and health data processing consent are required.")
    with get_conn() as conn:
        if data.consents:
            now = datetime.now(timezone.utc)
            for consent_type, granted in data.consents.model_dump().items():
                conn.execute(
                    "INSERT INTO consent_records (id, user_id, consent_type, granted, policy_version, granted_at) VALUES (%s, %s, %s, %s, '2026-01-01', %s)",
                    (uuid.uuid4(), user["id"], consent_type, granted, now),
                )
            conn.execute(
                "INSERT INTO privacy_settings (user_id, allow_ai_processing, ai_allowed_fields) VALUES (%s, %s, %s) ON CONFLICT (user_id) DO UPDATE SET allow_ai_processing = EXCLUDED.allow_ai_processing, updated_at = now()",
                (user["id"], data.consents.ai_processing, ["age", "gender", "height_cm", "weight_kg", "activity_level", "goals", "preferences", "restrictions", "fitness_profile"]),
            )
        if data.profile:
            profile = data.profile.model_dump()
            conn.execute("UPDATE users SET unit_preference = %s, updated_at = now() WHERE id = %s", (profile.pop("unit_preference"), user["id"]))
            existing_profile = conn.execute("SELECT 1 FROM health_profiles WHERE user_id = %s", (user["id"],)).fetchone()
            is_new_profile = existing_profile is None
            values = (
                profile["age"], profile["gender"], profile["height_cm"], profile["weight_kg"], profile["occupation_type"],
                profile["activity_level"], profile["weekly_activity_sessions"], profile["avg_session_length"], profile["fitness_level"],
                profile["endurance_run_minutes"], profile["endurance_walk_minutes"], profile["strength_pushups"], profile["strength_squats"],
                profile["preferred_environment"], profile["preferred_time_of_day"], profile["exercise_types"], profile["avg_sleep_hours"],
                profile["water_goal_glasses"], profile["meditation_minutes"], profile["outdoor_walking_minutes"], profile["outdoor_walking_minutes"],
                profile["dietary_preferences"], profile["dietary_restrictions"], profile["health_limitations"], user["id"],
                profile["age"] if data.onboarding and is_new_profile else None,
                profile["gender"] if data.onboarding and is_new_profile else None,
                profile["height_cm"] if data.onboarding and is_new_profile else None,
                profile["weight_kg"] if data.onboarding and is_new_profile else None,
                profile["activity_level"] if data.onboarding and is_new_profile else None,
                profile["weekly_activity_sessions"] if data.onboarding and is_new_profile else None,
                profile["endurance_run_minutes"] if data.onboarding and is_new_profile else None,
                profile["endurance_walk_minutes"] if data.onboarding and is_new_profile else None,
                profile["strength_pushups"] if data.onboarding and is_new_profile else None,
                profile["strength_squats"] if data.onboarding and is_new_profile else None,
            )
            conn.execute(
                "INSERT INTO health_profiles (age, gender, height_cm, weight_kg, occupation_type, activity_level, weekly_activity_sessions, avg_session_length, fitness_level, endurance_run_minutes, endurance_walk_minutes, strength_pushups, strength_squats, preferred_environment, preferred_time_of_day, exercise_types, avg_sleep_hours, water_goal_glasses, meditation_minutes, outdoor_minutes, walking_minutes, dietary_preferences, dietary_restrictions, health_limitations, user_id, initial_age, initial_gender, initial_height_cm, initial_weight_kg, initial_activity_level, initial_weekly_activity_sessions, initial_endurance_run_minutes, initial_endurance_walk_minutes, initial_strength_pushups, initial_strength_squats) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s::exercise_type_t[], %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s) ON CONFLICT (user_id) DO UPDATE SET age = EXCLUDED.age, gender = EXCLUDED.gender, height_cm = EXCLUDED.height_cm, weight_kg = EXCLUDED.weight_kg, occupation_type = EXCLUDED.occupation_type, activity_level = EXCLUDED.activity_level, weekly_activity_sessions = EXCLUDED.weekly_activity_sessions, avg_session_length = EXCLUDED.avg_session_length, fitness_level = EXCLUDED.fitness_level, endurance_run_minutes = EXCLUDED.endurance_run_minutes, endurance_walk_minutes = EXCLUDED.endurance_walk_minutes, strength_pushups = EXCLUDED.strength_pushups, strength_squats = EXCLUDED.strength_squats, preferred_environment = EXCLUDED.preferred_environment, preferred_time_of_day = EXCLUDED.preferred_time_of_day, exercise_types = EXCLUDED.exercise_types, avg_sleep_hours = EXCLUDED.avg_sleep_hours, water_goal_glasses = EXCLUDED.water_goal_glasses, meditation_minutes = EXCLUDED.meditation_minutes, outdoor_minutes = EXCLUDED.outdoor_minutes, walking_minutes = EXCLUDED.walking_minutes, dietary_preferences = EXCLUDED.dietary_preferences, dietary_restrictions = EXCLUDED.dietary_restrictions, health_limitations = EXCLUDED.health_limitations, initial_age = COALESCE(health_profiles.initial_age, EXCLUDED.initial_age), initial_gender = COALESCE(health_profiles.initial_gender, EXCLUDED.initial_gender), initial_height_cm = COALESCE(health_profiles.initial_height_cm, EXCLUDED.initial_height_cm), initial_weight_kg = COALESCE(health_profiles.initial_weight_kg, EXCLUDED.initial_weight_kg), initial_activity_level = COALESCE(health_profiles.initial_activity_level, EXCLUDED.initial_activity_level), initial_weekly_activity_sessions = COALESCE(health_profiles.initial_weekly_activity_sessions, EXCLUDED.initial_weekly_activity_sessions), initial_endurance_run_minutes = COALESCE(health_profiles.initial_endurance_run_minutes, EXCLUDED.initial_endurance_run_minutes), initial_endurance_walk_minutes = COALESCE(health_profiles.initial_endurance_walk_minutes, EXCLUDED.initial_endurance_walk_minutes), initial_strength_pushups = COALESCE(health_profiles.initial_strength_pushups, EXCLUDED.initial_strength_pushups), initial_strength_squats = COALESCE(health_profiles.initial_strength_squats, EXCLUDED.initial_strength_squats), updated_at = now()",
                values,
            )
        if data.goals is not None:
            conn.execute("DELETE FROM goals WHERE user_id = %s", (user["id"],))
            for goal in data.goals:
                conn.execute(
                    "INSERT INTO goals (id, user_id, topic, metric, component_key, direction, start_value, target_value, status) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)",
                    (uuid.uuid4(), user["id"], goal.goal_key or goal.topic, goal.metric, goal.component_key, goal.direction, goal.start_value, goal.target_value, "active" if goal.enabled else "abandoned"),
                )
        if data.profile is not None or data.goals is not None:
            recalculate_wellness_score(conn, user["id"])
    return {"saved": True}
