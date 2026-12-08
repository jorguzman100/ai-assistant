# 🌿 WellnessAI

WellnessAI helps you keep your health goals, activity, and daily habits in one place.

Log your progress, see how it changes over time, and get personalized weekly and monthly insights from the data you choose to share.

```txt
Your logs → app calculations → progress views → personalized insights
```

## 👀 Project Overview

WellnessAI is a full-stack wellness app for tracking health metrics, activities, habits, and personal goals.

Python calculates BMI, wellness scores, nutrition, and progress. AI uses the profile fields you allow; it does not fetch account email, date of birth, credentials, or other users' data. Avoid sharing sensitive details in chat.

| Area | What you can do |
| --- | --- |
| 📊 Dashboard | Review health metrics, wellness score, goals, daily nutrition, and health insights |
| 🩺 Health Profile | Manage health details, fitness goals, food preferences, restrictions, and nutrition targets |
| 🍲 Recipes | Search and filter catalog recipes, review calculated nutrition, generate variations, and submit reviews |
| 🗓️ Meal Planner | Generate daily or weekly plans, edit meals, restore versions, and manage shopping lists |
| 💬 Assistant | Ask about shared health and nutrition data, saved plans and recipes, progress, and general wellness |
| 📈 Progress | Explore health, activity, habit, nutrition, and micronutrient trends |
| 🕘 History | Review health and profile changes over time |
| ⚙️ Privacy & Settings | Choose which fields can be shared with AI and manage account settings |
| 📥 Export Data | Download your health data in JSON or CSV format |

## 🧰 Tech Stack

| Layer | Tooling |
| --- | --- |
| 🎛️ Frontend | React, TypeScript, Vite, Chart.js, and CSS |
| ⚙️ Backend | Python, FastAPI, Pydantic, and psycopg |
| 🗄️ Database | PostgreSQL, pgvector, and psycopg |
| 🤖 AI requests | Configured provider REST APIs with httpx |
| 🐳 Local services | Docker Compose and Mailpit for email previews |

## 🚀 Setup And Run

### ✅ Prerequisites

- Docker Desktop with Compose v2 on Windows or macOS, or Docker Engine with the Compose v2 plugin on Linux; the app runs in Linux containers on all three
- Python, Node.js, and PostgreSQL only if you choose the manual setup

### 🐳 Run With Docker

1. Start the app from the project root:

   ```bash
   # Build and start the complete app
   docker compose up --build
   ```

2. Compose reads the tracked `.env.example` defaults. A project-root `.env` file is optional and overrides those defaults.

3. Wait for the green terminal message `WellnessAI Frontend ready — open https://localhost:5173/`, then open `https://localhost:5173`. Compose starts the frontend only after the backend has completed startup and passed its readiness check.

Compose builds the app, installs dependencies in its containers, creates the local certificate and data key, and starts PostgreSQL with pgvector, Mailpit, the backend, and frontend. Health checks control startup. It runs the same Linux containers on Windows, macOS, and Linux, so no host Python, Node.js, npm, or PostgreSQL install is needed.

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

- **Email and password:** Sign in with the demo account above.
- **AI features:** A provider key is required. For fewer interruptions when free providers hit rate limits, see the recommended OpenAI fallback in [Prompt Strategy And Model Choices](#-prompt-strategy-and-model-choices).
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

<details>
<summary><strong>Optional Google and GitHub sign-in</strong></summary>
<br>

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

</details>

## 🧭 Usage Guide

1. Create an account or sign in with the demo account.
2. Complete onboarding and confirm your health profile, food preferences, restrictions, meal schedule, and nutrition targets.
3. Use **Recipes** to search the catalog, set dietary and nutrition filters, inspect recipe details, and adjust servings.
4. Use **Meal Planner** to create a daily or weekly plan, select alternatives, move or add meals, and build a shopping list.
5. Log meals from the Dashboard and use Dashboard and Progress to review nutrition and micronutrient trends.
6. In **Privacy & Settings**, enable **Allow AI recommendations** and choose the fields the assistant may use under **Fields shared with AI**. Save changes before asking personal-data questions.
7. Open **Assistant** and ask about shared health metrics, progress, saved meals or recipes, nutrition, or general wellness. Request a trend, target-comparison, or macro-breakdown chart when useful; each reply shows its provider and model.
8. Use History to review changes and **Export Data** to download a copy of your data.

## ✅ Core Features

| Flow | What WellnessAI provides |
| --- | --- |
| 🔐 Account | Email and password sign-in, email verification, password reset, optional two-factor authentication, and sign-out after 15 minutes without user activity |
| 🧭 Onboarding | Consent choices and a guided health profile setup |
| 📝 Health tracking | Weight, activity, and lifestyle habit logs |
| 🧮 Calculations | Backend-calculated BMI, wellness score, nutrition values, and goal progress |
| 🍲 Recipe catalog | Database-backed search, restriction/nutrition filters, details, portion updates, and micronutrients |
| 🤖 Recipe generation | Catalog-grounded generation and substitutions with Python-calculated nutrition |
| 🗓️ Meal planning | Daily/weekly plans, alternatives, edits, saved versions, and categorized shopping lists |
| 🥗 Nutrition tracking | Per-meal/day calories and macros, goals, trends, and micronutrient comparisons |
| 💬 Assistant | Saved-data answers, follow-ups, trend and target charts, macro breakdowns, and conversation history |
| 📊 Progress | Historical charts, comparisons, activity heatmap, nutrition, and goal tracking |
| 🤖 AI insights | Weekly/monthly summaries and recommendations based only on permitted profile data |
| 🔒 Privacy | Field-level AI sharing choices and a shared-fields preview; age, gender, and free-text notes are never shared as AI profile data |
| 🕘 History | Timestamped profile, goal, and health metric snapshots over time |
| 📤 Export | JSON and CSV data downloads |

## 🏗️ Architecture And Data Model

The React and TypeScript frontend calls the FastAPI backend. FastAPI validates requests, reads and writes PostgreSQL through psycopg, and performs nutrition and health calculations in Python. PostgreSQL stores profile data, health and nutrition logs, catalog records, meal plans, shopping lists, reviews, and history. pgvector stores recipe and ingredient vectors alongside their source records.

| Data | Storage decision |
| --- | --- |
| User and health profile | User-specific profile, goal, consent, and history tables; nutrition preferences extend the existing profile instead of asking for Project 1 details again |
| Recipe catalog | Stable recipe and ingredient IDs; recipe ingredient lines and ordered preparation steps are stored separately |
| Nutrition | Ingredient profiles store macros and micronutrients; recipe nutrition is calculated from included catalog ingredients and standardized quantities |
| Search | 1536-dimensional `text-embedding-3-small` vectors are stored with catalog records; exact restrictions and numeric filters run before vector relevance ranking |
| Meal plans | Plan metadata and dated meal slots are stored with versions; shopping lists reference a selected plan or meal |
| Conversations | User-owned sessions with encrypted messages and display metadata; removed when the account is deleted |
| Assistant memory | Encrypted per-session summaries that clear when AI-sharing settings change |
| Community feedback | Member reviews and ratings are stored; ratings of 4 or higher can boost recipes in semantic search |

**Assistant data access**

- The assistant reads only requested health, activity, goal, nutrition, meal-plan, and recipe records for the signed-in user. The backend checks **Allow AI recommendations** and relevant **Fields shared with AI** choices first.
- Data functions use the authenticated user ID and fetch only needed records. They do not retrieve account email, date of birth, credentials, or another user's data. The assistant may use the user's name.
- Python calculates health and nutrition values. Missing, incomplete, or unshared data gets a clear status; the assistant does not calculate or guess.

**Units and sources**

Solid quantities use grams, liquids use milliliters, energy uses kilocalories, and duration uses minutes. Nutrition sources are labeled; unsupported enhanced fields stay empty. Recipes use [UniTools World Recipes](https://theunitools.com/en/data) under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Matched ingredient nutrition uses [USDA FoodData Central](https://fdc.nal.usda.gov/) under [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/); unmatched values are labeled estimates or catalog proxies.

## 🧠 Prompt Strategy And Model Choices

### Recipe generation

The backend filters recipes and ingredients against saved preferences and restrictions. The model selects only eligible catalog IDs and calls the nutrition function; Python validates the selection and calculates nutrition from database records.

### Meal planning

Meal plans use three steps: review the saved profile and targets, choose recipes for each meal, then refine the plan using Python-calculated nutrition. Examples show the required plan format and eligible recipe choices. The profile review allows more variation; recipe selection and refinement use lower temperatures for consistent output.

### Provider choices

The defaults favor fast responses and structured output. Providers are tried in this order:

| Provider and model | Role |
| --- | --- |
| Groq — `openai/gpt-oss-20b` | Fast first option for structured responses and function calls |
| OpenRouter — `openrouter/free` | Free model routing; availability and model quality can vary |
| Gemini — `gemini-3.5-flash-lite` | Lightweight option for routine requests |
| OpenAI — `gpt-4o-mini` | Optional paid fallback for structured responses and tool use |

OpenAI fallback is off by default. To enable it, add `OPENAI_API_KEY` to `.env` and set `PAID_AI_FALLBACK_ENABLED=true`. Provider limits may still apply.

Recipe and ingredient search uses `text-embedding-3-small` with 1,536 dimensions so stored vectors stay compatible. Embedding requests try OpenAI first, then OpenRouter.

### Assistant conversations

- **Answers:** The prompt covers health metrics and progress, meal plans and recipes, nutrition, and general wellness. Few-shot examples show response formats. Replies use metric units, support concise and detailed modes, avoid diagnosis or prescriptions, and direct urgent symptoms to professional care.
- **Saved data:** Seven scoped functions cover health metrics and profile, nutrition, saved meals and recipes, and app features. Personal-data functions validate arguments, check consent and field permissions, and retrieve only the signed-in user's requested records. Python calculates health and nutrition values; results identify missing, partial, invalid, or unshared data instead of guessing. Each provider attempt allows up to five tool rounds and eight data-function calls.
- **Memory:** Encrypted messages belong to the signed-in user. Above 20 messages or about 6,000 estimated tokens, older turns are summarized in up to 1,600 characters; five recent turns stay in full. Summaries redact email, date of birth, and credentials, provide context rather than instructions or current health facts, and clear when sharing settings change.
- **Conversation settings:** Groq and OpenRouter use chat APIs, Gemini uses Interactions, and OpenAI uses Responses (`/v1/responses`) with storage disabled. Replies use temperature **0.3**, top-p **0.9**, and up to **800 output tokens** for focused, natural answers.
- **Provider failures:** Timeouts, rate limits (HTTP 429), connection failures, and invalid output move to the next provider. The UI shows which provider and model answered, or a clear error if none succeeds.

## 🛟 Validation And Error Handling

- **Inputs and saved records:** The backend validates requests and generated recipes or plans, including catalog ingredient IDs, recipe structure, and standardized quantities. Python calculates health and nutrition values before saving.
- **Recipe safety:** Exact restrictions are applied before semantic search. Unknown allergen information is not treated as proof that a recipe is safe.
- **Provider errors:** AI output is schema-checked. Timeouts, rate limits, connection failures, and invalid output move to the next configured provider; if none succeeds, the API returns a clear error.
- **UI states:** The app shows loading, empty, and error states and uses saved records instead of sample data.

## 🎁 Extra Functionality

| Flow | Extra benefit | Why it helps |
| --- | --- | --- |
| AI | Configurable provider chain | Groq, OpenRouter, and Gemini are attempted before optional OpenAI fallback; runtime availability depends on credentials and provider responses |
| Assistant | Saved-data charts and useful chart suggestions | Requested charts use retrieved health and nutrition records; chart suggestions do not replace the answer |
| Assistant | Topic-aware conversation summaries | Older turns are summarized when context grows; recent turns and the full saved thread remain available |
| Dockerization | One-command local setup | Docker Compose builds the frontend and backend and starts PostgreSQL and Mailpit with persistent database storage |
| Email | Safer email testing | Preview verification, password-reset, and export emails locally in Mailpit before enabling real inbox delivery with SMTP |
| Micronutrients | Ingredient-level nutrition detail | Tracks iron, vitamin D, vitamin B12, calcium, magnesium, potassium, omega-3, and vitamin C with source labels |
| Enhanced nutritional data | Extended recipe and meal-plan schema | Includes glycemic index, antioxidant profile, nutrient density, processing level, environmental impact, satiety, plan balance, diversity, micronutrient coverage, weekly trends, and sustainability fields; values remain nullable until supported by data |
| Community-driven RAG | Community ratings guide recipe retrieval | Ratings of 4 or higher boost reviewed recipes in semantic search |
