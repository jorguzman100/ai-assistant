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
| 🍲 Recipes | Search the recipe catalog and inspect recipe details |
| 🗓️ Meal Planner | Generate a daily or weekly plan from saved preferences and catalog recipes |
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

2. The local database, email preview, and encryption settings are preconfigured. Add an AI provider key to `.env` only if you want AI insights.

3. Start the app from the project root:

   ```bash
   # Build and start the app and its local services
   docker compose up --build
   ```

4. Wait for the green terminal message `WellnessAI Frontend ready — open https://localhost:5173/`, then open `https://localhost:5173`. Compose starts the frontend only after the backend has completed startup and passed its readiness check.

   Sign in with the demo account:

   ```txt
   Email: ana.rivera@example.com
   Password: demo-password
   ```

**Local setup**

- **Certificate warning:** This app uses a local HTTPS certificate. If your browser warns you, choose `Advanced` → `Proceed to localhost` for `https://localhost:5173` only.
- **Verification and reset emails:** Open [Mailpit](http://localhost:8025) to find local email links. Messages are not sent to an external inbox.
- **Stop the app:** Press `Ctrl + C` in the Compose terminal, or run `docker compose down` from the project root.

**Choose how to sign in**

- **Email and password:** Use the demo account above. No API key or provider setup is needed.
- **Google or GitHub:** Optional. Set up the provider below before using its sign-in button.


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

Wait until Uvicorn prints `Application startup complete`; the backend runs its database setup before it is ready. Then, in the second terminal, start the frontend:

```bash
# Start the frontend
cd frontend
npm run dev
```

Wait for the green terminal message `WellnessAI Frontend ready — open https://localhost:5173/`, then open `https://localhost:5173`. The app creates its local encryption key automatically. Your browser may show a local certificate warning. Verification and reset links appear in the app during manual development.

To confirm PostgreSQL TLS is active, run `SELECT ssl FROM pg_stat_ssl WHERE pid = pg_backend_pid();` in a connection to `localhost`. It should return `t`.

</details>

## Optional Google and GitHub sign-in

Skip this section to use the demo email account. Set up only the provider you want to use. For a deployed app, replace the local callback URLs below with your deployed backend URL.

### Google

1. Open [Google Cloud Console: OAuth clients](https://console.cloud.google.com/auth/clients). Select or create a project. Follow [Google's web server OAuth guide](https://developers.google.com/identity/protocols/oauth2/web-server?hl=en) if you need help.
2. Configure the consent screen in Google Auth Platform using [Google's setup guide](https://developers.google.com/workspace/guides/configure-oauth-consent). For regular Google accounts, choose **External**. If the app is in **Testing**, add each Google account that will sign in under **Test users**; see [Google's audience guide](https://support.google.com/cloud/answer/15549945).
3. Create an OAuth client with type **Web application**. Under **Authorized redirect URIs**, add this exact URL:

   `https://localhost:8000/api/auth/oauth/google/callback`

4. Replace the placeholders with the generated client ID and client secret in the project-root `.env` file:

   ```env
   GOOGLE_CLIENT_ID=your-client-id
   GOOGLE_CLIENT_SECRET=your-client-secret
   ```

### GitHub

1. Open [GitHub Developer settings](https://github.com/settings/developers), choose **OAuth Apps**, then **New OAuth App**. See [GitHub's OAuth app setup guide](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/creating-an-oauth-app).
2. Enter these URLs in the form:

   - **Homepage URL:** `https://localhost:5173`
   - **Authorization callback URL:** `https://localhost:8000/api/auth/oauth/github/callback`

3. Register the app, generate a client secret, then replace the placeholders with the client ID and secret in the project-root `.env` file:

   ```env
   GITHUB_CLIENT_ID=your-client-id
   GITHUB_CLIENT_SECRET=your-client-secret
   ```

After changing `.env`, restart the backend. For Docker, run `docker compose up -d --force-recreate backend`. For a manual run, stop and restart Uvicorn.

## 🧭 Usage Guide

1. Create an account or sign in with the demo account.
2. Complete onboarding and review the data-sharing choices.
3. Add or update your health profile and goals.
4. Log weight, activities, and lifestyle habits from the Dashboard.
5. Use Progress and History to review changes over time.
6. Enable AI recommendations in Privacy & Settings, choose the fields to share, and refresh AI insights.
7. Export your data from **Export Data** when you need a copy.
8. Open **Meal Planner**, choose a daily or weekly plan, confirm the saved meal and snack counts, and generate a catalog-based plan.

## ✅ Core Features

| Flow | What WellnessAI provides |
| --- | --- |
| 🔐 Account | Email and password sign-in, email verification, password reset, optional two-factor authentication, and sign-out after 15 minutes without user activity |
| 🧭 Onboarding | Consent choices and a guided health profile setup |
| 📝 Health tracking | Weight, activity, and lifestyle habit logs |
| 🧮 Calculations | Backend-calculated BMI, wellness score, and goal progress |
| 📊 Progress | Historical charts, comparisons, activity heatmap, and goal tracking |
| 🍽️ Nutrition | Recipe search and database-backed daily and weekly meal planning |
| 🤖 AI insights | Weekly and monthly summaries, recommendations, saved results during provider outages, and refresh limits |
| 🔒 Privacy | Field-level AI sharing choices and a shared-fields preview; names, emails, age, gender, and free-text notes are never shared |
| 🕘 History | Timestamped profile, goal, and health metric snapshots over time |
| 📤 Export | JSON and CSV data downloads |

## 🍽️ Meal Planning

Meal plans use the saved profile for meal counts, preferred times, timezone, food preferences, restrictions, and nutrition targets. The backend calculates BMI-based calorie targets using the existing weight-goal and activity-level logic. It retrieves eligible recipe records from PostgreSQL and calculates meal portions and nutrition in Python from the ingredient profiles.

### Prompt sequence

1. The assessment prompt creates a short strategy from the saved plan settings, calculated targets, and retrieved recipes.
2. The structure prompt selects catalog recipe IDs for each requested slot and suggests alternatives. Its few-shot examples use complete records from the same eligible catalog retrieval.
3. Python calculates the proposed plan nutrition. During refinement, the model must call the meal plan nutrition function before it returns selections; Python validates the IDs and calculates the final saved nutrition again.

The assessment, structure, and refinement calls use temperatures of `0.35`, `0.25`, and `0.15`, top-p values of `0.85`, `0.9`, and `0.8`, and output limits of `700`, `6000`, and `6000` tokens. The lower temperature in later steps favors consistent structured selections. The existing provider chain is reused for each step; OpenAI remains conditional on the existing paid-fallback setting.

### Data model and errors

`meal_plans` stores an owner-scoped daily or weekly plan as JSONB, including ISO 8601 meal times, selected catalog recipe IDs, alternatives, targets, and Python-calculated nutrition. The catalog recipe and ingredient tables remain unchanged.

The API reports missing profile values, timezone settings, privacy sharing, or eligible catalog results before saving. Each prompt step uses the existing provider fallback and error handling. If a step fails or returns an invalid recipe ID, the plan is not saved and the user receives an error message to retry.

## 🎁 Extra Functionality

| Flow | Extra benefit | Why it helps |
| --- | --- | --- |
| AI | 4 AI providers enabled | Free providers are tried first—Groq → OpenRouter → Gemini—with optional paid OpenAI fallback when enabled |
| Email | Safer email testing | Preview verification, password-reset, and export emails locally in Mailpit before enabling real inbox delivery with SMTP |
