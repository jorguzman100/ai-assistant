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

2. Add any AI provider key to `.env` if you want AI insights. The local database, authentication, email preview, and encryption settings are already filled in.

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

Google and GitHub sign-in need their own OAuth client credentials; email and password sign-in works without them.

<details>
<summary><strong>🧑‍💻 Option 2: Run Without Docker</strong></summary>
<br>

Use the same root `.env` as Docker (copy `.env.example` to `.env` once if needed). Install Python, Node.js, and PostgreSQL; create a local `wellnessai` database for the `postgres` user, using the password in `POSTGRES_PASSWORD`.

Install dependencies once:

- From `backend/`: `python3 -m venv .venv && ./.venv/bin/pip install -r requirements.txt`
- From `frontend/`: `npm install`

Then start the app with one command in each terminal, from the project root:

Backend:

```bash
cd backend && ./.venv/bin/uvicorn app.main:app --reload --env-file ../.env
```

Frontend:

```bash
cd frontend && npm run dev
```

Open `http://localhost:5173`. The app uses the same `.env` as Docker and creates its local encryption key automatically. Verification and reset links appear in the app during manual development.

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
