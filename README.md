# 🌿 WellnessAI

WellnessAI helps you keep your health goals, activity, and daily habits in one place.

Log your progress, see how it changes over time, and get personalized weekly and monthly insights from the data you choose to share.

```txt
Your logs → app calculations → progress views → personalized insights
```

## 👀 Project Overview

WellnessAI is a full-stack wellness app for tracking health metrics, activities, habits, and personal goals.

The backend calculates values such as BMI, wellness score, and goal progress. AI providers receive a privacy-filtered snapshot of the fields you allow and return weekly and monthly summaries and recommendations. Names, emails, age, gender, and free-text notes are never sent to AI.

| Area | What you can do |
| --- | --- |
| 📊 Dashboard | Review your latest health metrics, wellness score, goals, and AI insights |
| 🩺 Health Profile | Manage health details, fitness goals, preferences, and limitations |
| 📈 Progress | Explore charts, activity history, habit trends, and goal progress |
| 🕘 History | Review health and profile changes over time |
| ⚙️ Privacy & Settings | Choose which fields can be shared with AI and manage account settings |
| 📥 Export Data | Download your health data in JSON or CSV format |

## 🧰 Tech Stack

| Layer | Tooling |
| --- | --- |
| 🎛️ Frontend | React, TypeScript, Vite, Chart.js, and CSS |
| ⚙️ Backend | Python, FastAPI, Pydantic, and psycopg |
| 🗄️ Database | PostgreSQL |
| 🤖 AI requests | REST APIs with httpx |
| 🐳 Local services | Docker Compose and Mailpit for email previews |

## 🚀 Setup And Run

### ✅ Prerequisites

- Docker Desktop or Docker Engine with Compose for Option 1; Python, Node.js, and PostgreSQL for Option 2
- An AI provider API key only if you want AI insights

### 🐳 Run With Docker

1. Copy the example environment file:

   ```bash
   # Copy the prefilled local settings
   cp .env.example .env
   ```

2. Add an AI provider key to `.env` if you want AI insights. For Google or GitHub sign-in, follow the optional setup below. The local database, authentication, email preview, and encryption settings are already filled in.

3. Start the app from the project root:

   ```bash
   # Build and start the app and its local services
   docker compose up --build
   ```

4. Open `https://localhost:5173` and sign in with the demo account:

   ```txt
   Email: ana.rivera@example.com
   Password: demo-password
   ```

Your browser may show a local certificate warning. Email verification and password reset messages appear in Mailpit at `http://localhost:8025`. To stop the app, press `Ctrl + C` or run `docker compose down`.

Email and password sign-in works without Google or GitHub OAuth credentials.

<details>
<summary><strong>🧑‍💻 Option 2: Run Without Docker</strong></summary>
<br>

Follow these steps from a new computer. This option runs the app on your computer and uses your local PostgreSQL server.

### 1. Install the required software

Install Python 3.13, Node.js LTS, and PostgreSQL 18 using the official downloads for your operating system:

- [Python downloads](https://www.python.org/downloads/)
- [Node.js downloads](https://nodejs.org/en/download/)
- [PostgreSQL downloads](https://www.postgresql.org/download/)

Use a current Node.js LTS release. The Vite version used by this project requires Node.js 20.19+ or 22.12+ ([Vite requirements](https://vite.dev/guide/)). PostgreSQL installers may ask you to set a password for the `postgres` user; remember that password.

Open a new terminal after installation. The commands below need `python3` (macOS/Linux) or `python` (Windows), `node`, `npm`, and `psql` available.

### 2. Prepare the local database

From the project root, copy the example settings if you do not already have a `.env` file:

```bash
# macOS or Linux
cp .env.example .env
```

```powershell
# Windows PowerShell
Copy-Item .env.example .env
```

In `.env`, set `POSTGRES_PASSWORD` to the password for your local PostgreSQL `postgres` user. The example value is `postgres`. If your PostgreSQL installer asks you to set this password, use the same value.

Linux package installs may create the `postgres` user without a password. Set it to match `.env`:

```bash
# Linux: set the local database password to the example value
sudo -u postgres psql -c "ALTER USER postgres WITH PASSWORD 'postgres';"
```

If you use a different password, replace `postgres` in this command with that password.

If the `wellnessai` database does not already exist, create it. Use the command for your system:

```bash
# macOS or Windows
psql -U postgres -c "CREATE DATABASE wellnessai;"
```

```bash
# Linux: create the app database
sudo -u postgres psql -c "CREATE DATABASE wellnessai;"
```

### 3. Install the app packages

From the project root, create the backend environment and install its packages:

```bash
# macOS or Linux
cd backend
python3 -m venv .venv
./.venv/bin/python -m pip install -r requirements.txt
```

```powershell
# Windows PowerShell
cd backend
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
```

In a second terminal, install the frontend packages:

```bash
# Install frontend packages
cd frontend
npm install
```

### 4. Enable TLS for local PostgreSQL

From `backend/`, create the local certificate:

```bash
# macOS or Linux
./.venv/bin/python -m app.local_tls
```

```powershell
# Windows PowerShell
.\.venv\Scripts\python.exe -m app.local_tls
```

Open `psql` for the local database. Use the command for your system:

```bash
# macOS or Windows
psql -U postgres -d wellnessai
```

```bash
# Linux
sudo -u postgres psql -d wellnessai
```

At the `psql` prompt, find PostgreSQL's config file and data folder:

```sql
-- Show the PostgreSQL config file and data folder
SHOW config_file;
SHOW data_directory;
```

Exit `psql` with `\q`. Copy the certificate and key from the project's `.local/certs/` folder into the PostgreSQL data folder as `server.crt` and `server.key`. Allow only the PostgreSQL server account to read `server.key`. Add these lines to the config file:

```conf
# Enable TLS and use the local certificate
ssl = on
ssl_cert_file = 'server.crt'
ssl_key_file = 'server.key'
```

Restart PostgreSQL from the app or service you used to install it. You only need to do this once for this local database.

### 5. Start the app

Open two new terminals at the project root. In the first terminal, start the backend:

```bash
# macOS or Linux
cd backend
./.venv/bin/uvicorn app.main:app --reload --env-file ../.env --ssl-keyfile ../.local/certs/localhost.key --ssl-certfile ../.local/certs/localhost.crt
```

```powershell
# Windows PowerShell
cd backend
.\.venv\Scripts\uvicorn.exe app.main:app --reload --env-file ..\.env --ssl-keyfile ..\.local\certs\localhost.key --ssl-certfile ..\.local\certs\localhost.crt
```

In the second terminal, start the frontend:

```bash
# Start the frontend
cd frontend
npm run dev
```

Open `https://localhost:5173`. The app creates its local encryption key automatically. Your browser may show a local certificate warning. Verification and reset links appear in the app during manual development.

To confirm PostgreSQL TLS is active, run `SELECT ssl FROM pg_stat_ssl WHERE pid = pg_backend_pid();` in a connection to `localhost`. It should return `t`.

</details>

<details>
<summary><strong>🔑 Optional Google And GitHub Sign-In</strong></summary>
<br>

1. Set up the Google OAuth consent screen and create an OAuth client with application type **Web application**. Create a GitHub **OAuth App**.
2. Use these callback URLs for both local run options:

   - Google authorized redirect URI: `https://localhost:8000/api/auth/oauth/google/callback`
   - GitHub authorization callback URL: `https://localhost:8000/api/auth/oauth/github/callback`

   For GitHub, set the Homepage URL to `https://localhost:5173`. In production, use your deployed backend and frontend URLs instead.
3. Copy each provider's client ID and client secret into the matching fields in the root `.env` file:

   - Google: `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`
   - GitHub: `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET`

The callback URLs use `BACKEND_URL`. Register the exact URL for the way you run the app. Restart the backend after changing `.env`.

</details>

## 🧭 Usage Guide

1. Create an account or sign in with the demo account.
2. Complete onboarding and review the data-sharing choices.
3. Add or update your health profile and goals.
4. Log weight, activities, and lifestyle habits from the Dashboard.
5. Use Progress and History to review changes over time.
6. Enable AI recommendations in Privacy & Settings, choose the fields to share, and refresh AI insights.
7. Export your data from **Export Data** when you need a copy.

## ✅ Core Features

| Flow | What WellnessAI provides |
| --- | --- |
| 🔐 Account | Email and password sign-in, email verification, password reset, optional two-factor authentication, and sign-out after 15 minutes without user activity |
| 🧭 Onboarding | Consent choices and a guided health profile setup |
| 📝 Health tracking | Weight, activity, and lifestyle habit logs |
| 🧮 Calculations | Backend-calculated BMI, wellness score, and goal progress |
| 📊 Progress | Historical charts, comparisons, activity heatmap, and goal tracking |
| 🤖 AI insights | Weekly and monthly summaries, recommendations, saved results during provider outages, and refresh limits |
| 🔒 Privacy | Field-level AI sharing choices and a shared-fields preview; names, emails, age, gender, and free-text notes are never shared |
| 🕘 History | Timestamped profile, goal, and health metric snapshots over time |
| 📤 Export | JSON and CSV data downloads |

## 🎁 Extra Functionality

| Flow | Extra benefit | Why it helps |
| --- | --- | --- |
| AI | 4 AI providers enabled | Free providers are tried first—Groq → OpenRouter → Gemini—with optional paid OpenAI fallback when enabled |
| Email | Safer email testing | Preview verification, password-reset, and export emails locally in Mailpit before enabling real inbox delivery with SMTP |
