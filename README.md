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
| 🎛️ Frontend | React, Vite, JavaScript, and CSS |
| ⚙️ Backend | Python, FastAPI, Pydantic, and psycopg |
| 🗄️ Database | PostgreSQL 18 |
| 🤖 AI requests | REST APIs with httpx and provider fallback |
| 🐳 Local services | Docker Compose and Mailpit for email previews |

## 🚀 Setup And Run

### ✅ Prerequisites

- [Docker Desktop](https://www.docker.com/products/docker-desktop/) or Docker Engine with Docker Compose
- Internet access for the first build and any AI provider requests
- An API key for at least one AI provider if you want to generate AI insights

### 📥 Set Up The Environment

1. Open a terminal in the project folder.

2. Copy the example environment file:

   ```bash
   cp .env.example .env
   ```

3. Keep the existing `POSTGRES_PASSWORD` value in `.env`; Docker Compose uses it for the database and the backend uses the same value when connecting. Add a provider key if you want to use AI. The app tries Groq, OpenRouter, then Gemini. OpenAI is tried only when `PAID_AI_FALLBACK_ENABLED=true`.

   ```env
   GROQ_API_KEY=your_groq_api_key
   OPENROUTER_API_KEY=your_openrouter_api_key
   GEMINI_API_KEY=your_gemini_api_key
   GEMINI_MODEL=gemini-3.5-flash-lite
   ```

   Add only the provider keys you plan to use. Keep `.env` private and never commit it.

4. Start the application from the project root:

   ```bash
   docker compose up --build
   ```

5. Open WellnessAI:

   ```txt
   https://localhost:5173
   ```

   Compose creates a self-signed certificate for localhost and the internal services. Browser, frontend-to-backend, and backend-to-PostgreSQL traffic use HTTPS, and the app ports bind to this machine only. Browsers show a certificate trust warning in local development because the certificate is not issued by a trusted certificate authority. For a network deployment, use a certificate trusted by the people who access the app and set `FRONTEND_URL` and `BACKEND_URL` to its HTTPS addresses.

Email verification and password reset messages are available in the local Mailpit inbox at `http://localhost:8025`.

The seeded demo account is:

```txt
Email: ana.rivera@example.com
Password: demo-password
```

To use AI with the demo account, enable AI recommendations in **Privacy & Settings**. Review the fields shared with AI there as well. The app limits refresh to 3 requests per user per minute and reuses results for 24 hours when the allowed payload is unchanged.

Press `Ctrl + C` to stop the foreground services, or run:

```bash
docker compose down
```

### 🎚️ AI Provider Settings

Provider model names are configurable in `.env` with `GROQ_MODEL`, `OPENROUTER_MODEL`, `GEMINI_MODEL`, and `OPENAI_MODEL`. OpenAI is a paid fallback and remains disabled unless `PAID_AI_FALLBACK_ENABLED=true`.

The browser sends requests to the WellnessAI backend. Provider keys stay in the backend environment and are not placed in frontend code.

### AI Checks And Saved Results

The backend calculates the numbers and sends only the fields selected in **Privacy & Settings**. Providers receive a strict JSON Schema with one recommendation keyed to each goal category and a priority limited to high, medium, or low. The backend still validates required fields, links, email addresses, priority-goal references, and known direct conflicts with saved restrictions before saving. These checks catch format and obvious safety problems; they cannot confirm every health claim, and the app does not verify every factual health claim. Provider logs show safe validation reasons or failure categories without logging keys or health payloads.

If a refresh has the same allowed payload as a saved result from the last 24 hours, WellnessAI shows that result without calling a provider. Changed or expired payloads trigger a new provider request. Refresh is limited to 3 attempts per user per minute; when providers fail or return invalid output, the last saved insights stay visible.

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
| 🔐 Account | Email and password sign-in, email verification, password reset, and optional two-factor authentication |
| 🧭 Onboarding | Consent choices and a guided health profile setup |
| 📝 Health tracking | Weight, activity, and lifestyle habit logs |
| 🧮 Calculations | Backend-calculated BMI, wellness score, and goal progress |
| 📊 Progress | Historical charts, comparisons, activity heatmap, and goal tracking |
| 🤖 AI insights | Weekly and monthly health summaries and recommendations based on user-approved fields |
| 🔒 Privacy | Field-level AI sharing choices; names, emails, age, gender, and free-text notes are never shared |
| 📤 Export | JSON and CSV data downloads |

## 🎁 Extra Functionality

| Flow | Added value | Why it helps |
| --- | --- | --- |
| AI | Provider fallback | The backend can try another configured provider when one is unavailable |
| AI | Saved insight history | Previously generated insights remain available when a provider request fails |
| AI | Payload reuse and refresh limits | Unchanged payloads reuse saved insights for 24 hours; refresh is limited to 3 requests per minute |
| Privacy | Shared-fields preview | Review the simplified information prepared for AI before refreshing insights |
| Email | Local inbox preview | Check development emails in Mailpit without sending them to a real inbox |
| Data | Historical snapshots | Follow profile, goal, and health metric changes over time |

The goal is to make health tracking clear, personal, and easy to keep up with.
