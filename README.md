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
| 📊 Dashboard | Review health metrics, wellness score, goals, daily nutrition, and health insights |
| 🩺 Health Profile | Manage health details, fitness goals, food preferences, restrictions, and nutrition targets |
| 🍲 Recipes | Search and filter catalog recipes, review calculated nutrition, generate variations, and submit reviews |
| 🗓️ Meal Planner | Generate daily or weekly plans, edit meals, restore versions, and manage shopping lists |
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
- **AI features:** Provider options, setup, and keyless use are described in [Prompt Strategy And Model Choices](#-prompt-strategy-and-model-choices).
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
6. Enable AI recommendations in Privacy & Settings, choose the fields to share, and request insights.
7. Use History to review changes and **Export Data** to download a copy of your data.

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
| 📊 Progress | Historical charts, comparisons, activity heatmap, nutrition, and goal tracking |
| 🤖 AI insights | Weekly/monthly summaries and recommendations based only on permitted profile data |
| 🔒 Privacy | Field-level AI sharing choices and a shared-fields preview; names, emails, age, gender, and free-text notes are never shared |
| 🕘 History | Timestamped profile, goal, and health metric snapshots over time |
| 📤 Export | JSON and CSV data downloads |

## 🏗️ Architecture And Data Model

The React and TypeScript frontend calls the FastAPI backend. FastAPI validates requests, reads and writes PostgreSQL through psycopg, and performs nutrition calculations in Python. PostgreSQL stores profile data, health and nutrition logs, catalog records, meal plans, shopping lists, reviews, and history. pgvector stores recipe and ingredient vectors alongside their source records.

| Data | Storage decision |
| --- | --- |
| User and health profile | User-specific profile, goal, consent, and history tables; nutrition preferences extend the existing profile instead of asking for Project 1 details again |
| Recipe catalog | Stable recipe and ingredient IDs; recipe ingredient lines and ordered preparation steps are stored separately |
| Nutrition | Ingredient profiles store macros and micronutrients; recipe nutrition is calculated from included catalog ingredients and standardized quantities |
| Search | 1536-dimensional `text-embedding-3-small` vectors are stored with catalog records; exact restrictions and numeric filters run before vector relevance ranking |
| Meal plans | Plan metadata and dated meal slots are stored with versions; shopping lists reference a selected plan or meal |
| Community feedback | Member reviews and ratings are stored; ratings of 4 or higher can boost recipes in semantic search |

Catalog quantities use grams for solids and milliliters for liquids. Energy uses kilocalories and durations use minutes. The eight tracked micronutrients are iron, vitamin D, vitamin B12, calcium, magnesium, potassium, omega-3, and vitamin C. Source and assumption labels distinguish estimated values from sourced values. Enhanced recipe and meal-plan fields are nullable; the app leaves them empty until a documented source or calculation exists.

Recipe content comes from [UniTools World Recipes](https://theunitools.com/en/data) under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Ingredient nutrition uses [USDA FoodData Central](https://fdc.nal.usda.gov/) under [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) when a matching record is available. Unmatched ingredients use labeled AI estimates or catalog proxies; each ingredient keeps its nutrition source label.

## 🧠 Prompt Strategy And Model Choices

Recipe generation first filters eligible catalog ingredients and retrieves relevant recipes, then adds those database records to the prompt. The model must use eligible ingredient IDs and request the nutrition function. The backend validates IDs and quantities and calculates nutrition from PostgreSQL; the model does not do nutrition math.

Meal-plan generation uses three sequential prompts: assess saved profile and targets, choose recipes for the requested slots, then refine those choices using Python-calculated nutrition. Each step receives the previous result. Few-shot examples show the required slot structure. Temperature, top-p, and token limits are set per step: the assessment allows more variation, while recipe selection and refinement use lower temperatures for consistent structured output.

Meal-plan examples use the first retrieved breakfast and dinner recipes when those meal types are available. They demonstrate the required response shape and use eligible catalog IDs without introducing a recipe that retrieval did not return.

The provider defaults target fast responses and valid structured output for interactive recipe and plan requests. Each provider has a different role in the fallback chain:

- **Groq — `openai/gpt-oss-20b`:** Fast inference with reasoning, function calling, and JSON schema support makes it a good first choice for responsive, structured requests.
- **OpenRouter — `openrouter/free`:** Routes to a currently available free model that supports the request's features, adding another free route without locking the app to one model. The selected model's quality and speed can vary.
- **Gemini — `gemini-3.5-flash-lite`:** A lightweight, high-throughput model suited to keeping routine recipe and plan requests responsive.
- **OpenAI — `gpt-4o-mini`:** The optional paid fallback provides fast, cost-efficient responses with function calling and structured output when free-tier providers are limited.

When a provider is rate-limited or unavailable, the request continues to the next configured provider. The backend validates provider output, and Python calculates nutrition values.

OpenAI `gpt-4o-mini` is the optional paid fallback. To reduce interruptions when free-tier limits are reached, copy `.env.example` to `.env`, add an `OPENAI_API_KEY`, and set `PAID_AI_FALLBACK_ENABLED=true`. Without a provider key, users can still browse the seeded catalog and use the profile, meal plans, and nutrition tracking; AI actions explain that a provider is not configured. Provider availability still depends on each service. Model names can be changed through environment variables.

The embedding model is separate and fixed at `text-embedding-3-small` with 1536 dimensions so stored recipe and ingredient vectors remain compatible across retrieval calls. Catalog embeddings try OpenAI first, then OpenRouter for the same model if the direct request fails.

## 🛟 Validation And Error Handling

The backend validates request fields, recipe structure, allowed catalog ingredient IDs, standardized quantities, and calculated nutrition before saving generated recipes or plans. Nutrition and wellness calculations run in Python, not in the model. Provider responses are checked against JSON schemas. Invalid responses and provider errors can move to the next configured provider; timeouts, rate limits, connectivity failures, and invalid output produce clear API errors when no provider succeeds. Recipe search excludes items that fail exact restrictions before semantic ranking; unknown allergen information is not treated as proof that a recipe is safe. The UI shows loading, empty, and error states instead of sample records.

## 🎁 Extra Functionality

| Flow | Extra benefit | Why it helps |
| --- | --- | --- |
| AI | Configurable provider chain | Groq, OpenRouter, and Gemini are attempted before optional OpenAI fallback; runtime availability depends on credentials and provider responses |
| Dockerization | One-command local setup | Docker Compose builds the frontend and backend and starts PostgreSQL and Mailpit with persistent database storage |
| Email | Safer email testing | Preview verification, password-reset, and export emails locally in Mailpit before enabling real inbox delivery with SMTP |
| Micronutrients | Ingredient-level nutrition detail | Tracks iron, vitamin D, vitamin B12, calcium, magnesium, potassium, omega-3, and vitamin C with source labels |
| Enhanced nutritional data | Extended recipe and meal-plan schema | Includes glycemic index, antioxidant profile, nutrient density, processing level, environmental impact, satiety, plan balance, diversity, micronutrient coverage, weekly trends, and sustainability fields; values remain nullable until supported by data |
| Community-driven RAG | Community ratings guide recipe retrieval | Ratings of 4 or higher boost reviewed recipes in semantic search |
