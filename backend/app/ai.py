# Build the privacy-aware prompt and call each configured AI provider in order
import json
import random
import re
import time
import uuid
from datetime import datetime, timedelta, timezone

import httpx
from psycopg.types.json import Jsonb

from app.config import (
    GEMINI_API_KEY,
    GEMINI_MODEL,
    GROQ_API_KEY,
    GROQ_MODEL,
    OPENAI_API_KEY,
    OPENAI_MODEL,
    OPENROUTER_API_KEY,
    OPENROUTER_MODEL,
    PAID_AI_FALLBACK_ENABLED,
)
from app.database.db import get_conn


AI_GOAL_ORDER = ["weight_loss", "muscle_gain", "endurance", "activity_level", "habits"]
AI_GOAL_DATABASE_TOPICS = {
    "weight_loss": "bmi",
    "muscle_gain": "activity",
    "endurance": "activity",
    "activity_level": "activity",
    "habits": "lifestyle",
}
AI_GOAL_TOPIC_ALIASES = {
    "bmi": "weight_loss",
    "activity": "activity_level",
    "lifestyle": "habits",
}
AI_REFERENCE_POOLS = {
    "weight_loss": [
        ("CDC: Steps for Losing Weight", "https://www.cdc.gov/healthy-weight-growth/losing-weight/index.html"),
        ("NIDDK: Choosing a Safe Weight-loss Program", "https://www.niddk.nih.gov/health-information/weight-management/choosing-a-safe-successful-weight-loss-program"),
        ("NIDDK: Eating and Activity for Weight Management", "https://www.niddk.nih.gov/health-information/weight-management/adult-overweight-obesity/eating-physical-activity"),
        ("Mayo Clinic: Obesity Diagnosis and Treatment", "https://www.mayoclinic.org/diseases-conditions/obesity/diagnosis-treatment/drc-20375749"),
        ("NHS: How to Lose Weight", "https://www.nhs.uk/better-health/lose-weight/"),
        ("Mayo Clinic: The Mayo Clinic Diet", "https://www.mayoclinic.org/healthy-lifestyle/weight-loss/in-depth/mayo-clinic-diet/art-20045460"),
    ],
    "muscle_gain": [
        ("CDC: Adult Activity Guidelines", "https://www.cdc.gov/physical-activity-basics/guidelines/adults.html"),
        ("NHS: Strength and Flexibility", "https://www.nhs.uk/live-well/exercise/how-to-improve-strength-flexibility/"),
        ("Mayo Clinic: Strength Training", "https://www.mayoclinic.org/healthy-lifestyle/fitness/in-depth/strength-training/art-20046670"),
        ("American Heart Association: Strength Training", "https://www.heart.org/en/healthy-living/exercise-and-physical-activity/fitness-basics/strength-and-resistance-training-exercise"),
        ("Harvard Health: Strength Training Builds More Than Muscles", "https://www.harvardhealth.org/staying-healthy/strength-training-builds-more-than-muscles"),
        ("ACSM: Physical Activity Guidelines", "https://acsm.org/education-resources/trending-topics-resources/physical-activity-guidelines/"),
    ],
    "endurance": [
        ("CDC: What Counts as Physical Activity", "https://www.cdc.gov/physical-activity-basics/adding-adults/what-counts.html"),
        ("American Heart Association: Endurance Exercise", "https://www.heart.org/en/healthy-living/exercise-and-physical-activity/fitness-basics/endurance-exercise-aerobic"),
        ("NHS: Couch to 5K", "https://www.nhs.uk/better-health/get-active/get-running-with-couch-to-5k/"),
        ("Mayo Clinic: Aerobic Exercise", "https://www.mayoclinic.org/healthy-lifestyle/fitness/in-depth/aerobic-exercise/art-20045541"),
        ("Cleveland Clinic: Benefits of Cardio", "https://health.clevelandclinic.org/the-many-benefits-of-a-cardio-workout"),
        ("WHO: Physical Activity", "https://www.who.int/news-room/fact-sheets/detail/physical-activity"),
    ],
    "activity_level": [
        ("CDC: Adult Activity Guidelines", "https://www.cdc.gov/physical-activity-basics/guidelines/adults.html"),
        ("WHO: Physical Activity", "https://www.who.int/news-room/fact-sheets/detail/physical-activity"),
        ("NHS: Physical Activity Guidelines for Adults", "https://www.nhs.uk/live-well/exercise/physical-activity-guidelines-for-adults-aged-19-to-64/"),
        ("U.S. HHS: Physical Activity Guidelines", "https://odphp.health.gov/our-work/nutrition-physical-activity/physical-activity-guidelines/current-guidelines"),
        ("MedlinePlus: Exercise and Physical Fitness", "https://medlineplus.gov/exerciseandphysicalfitness.html"),
        ("Cleveland Clinic: How Often Should You Work Out?", "https://health.clevelandclinic.org/how-often-you-should-work-out"),
    ],
    "habits": [
        ("CDC: About Sleep", "https://www.cdc.gov/sleep/about/index.html"),
        ("NHLBI: Sleep Deprivation and Deficiency", "https://www.nhlbi.nih.gov/health/sleep-deprivation"),
        ("Mayo Clinic: Sleep Tips", "https://www.mayoclinic.org/healthy-lifestyle/adult-health/in-depth/sleep/art-20048379"),
        ("NHS: How to Sleep Better", "https://www.nhs.uk/every-mind-matters/mental-wellbeing-tips/how-to-fall-asleep-faster-and-sleep-better/"),
        ("NHS: Water, Drinks and Hydration", "https://www.nhs.uk/live-well/eat-well/food-guidelines-and-food-labels/water-drinks-nutrition/"),
        ("NCCIH: Meditation and Mindfulness", "https://www.nccih.nih.gov/health/meditation-and-mindfulness-effectiveness-and-safety"),
    ],
}

SYSTEM_PROMPT = """You are a friendly, encouraging health coach.
You will receive privacy-filtered current metrics, goals, profile preferences, and recent history.

Return only a valid JSON object with exactly these keys:
- status_analysis: a warm, natural 2-3 sentence weekly health summary grounded in the current metrics and recent history. Mention specific supplied numbers when useful.
- progress_eval: a warm, natural 2-3 sentence evaluation of goal progress and broader wellness trends. Compare with history only when the payload contains it.
- recommendations: return exactly 5 objects, one for each topic: weight_loss, muscle_gain, endurance, activity_level, and habits. They may appear in any order. Each object must contain exactly title, body, priority, topic, observation, and impact. Use the goal category as topic. Write a useful health or wellness insight first, then add goal guidance only when it helps. Tie each observation to supplied profile, goal, or history data, and explain a practical health impact. Keep advice specific, sustainable, and encouraging.

Treat each target_met flag as authoritative. If a target is met, never recommend increasing that number, adding volume, or doing more solely to chase the target. Celebrate it and focus on maintaining a sustainable routine, recovery, variety, or another health benefit supported by the payload. Consider progress trends, exercise preferences, preferred environment and time, dietary preferences, restrictions, and health limitations whenever provided. Never recommend an activity or food that conflicts with a restriction or limitation. Do not invent symptoms, benefits, measurements, or missing history. Do not give diagnoses, treatment instructions, or arbitrary sets, reps, or extra targets. Avoid generic filler such as 'Insufficient data'; name the specific missing record only when that information is truly absent. Do not include reference labels or URLs; the application adds a verified reference.

Speak directly to the user in a supportive, human way. Avoid robotic or meta-analysis phrases such as 'the data indicates' or 'based on the provided metrics'. Do not do math or infer missing values. Do not include any text outside the JSON."""
PROMPT_VERSION = "slice7-v5"


class InvalidAIJSONError(ValueError):
    def __init__(self, raw_response):
        super().__init__("Provider response was not valid JSON.")
        self.raw_response = raw_response


# Keep missing AI fields visible as null while retaining the required payload shape
def build_ai_payload(user_id):
    from app import main

    with get_conn() as conn:
        account = conn.execute("SELECT email FROM users WHERE id = %s", (user_id,)).fetchone()
        privacy = conn.execute(
            "SELECT allow_notes_in_ai, ai_allowed_fields FROM privacy_settings WHERE user_id = %s",
            (user_id,),
        ).fetchone()

    if not account:
        raise ValueError("The account for this AI payload no longer exists.")

    # Reuse the existing dashboard and progress calculations for AI context
    token = main.create_access_token({"id": user_id, "email": account["email"]})
    authorization = f"Bearer {token}"
    dashboard = main.dashboard(authorization=authorization)
    progress = main.progress(authorization=authorization)
    profile = dashboard.get("profile") or {}
    latest = dashboard.get("latest_metric") or {}
    selected_fields = set((privacy or {}).get("ai_allowed_fields") or [])
    notes_allowed = bool((privacy or {}).get("allow_notes_in_ai")) and "notes" in selected_fields

    def selected(field_name):
        return field_name in selected_fields

    def value_if(field_name, value):
        return value if selected(field_name) else None

    goal_progress = {
        row["key"]: row.get("progress")
        for row in dashboard.get("goal_progress", [])
    }
    goal_progress = {
        key: round(value, 1) if value is not None else None
        for key, value in {
            "weight_loss": goal_progress.get("weight_loss"),
            "muscle_gain": goal_progress.get("muscle_gain"),
            "endurance": goal_progress.get("endurance"),
            "activity_level": goal_progress.get("activity_level"),
            "habits": goal_progress.get("habits"),
        }.items()
    }

    goal_parts = {
        goal.get("key"): {
            part.get("metric"): part
            for part in goal.get("parts", [])
        }
        for goal in dashboard.get("goal_progress", [])
    }

    def part_value(category, metric, key):
        part = goal_parts.get(category, {}).get(metric) or {}
        value = part.get(key)
        if value is None:
            return None
        return round(float(value), 1)

    def number_value(value):
        if value is None:
            return None
        if isinstance(value, int):
            return value
        return round(float(value), 1)

    def target_met(category, metric):
        part = goal_parts.get(category, {}).get(metric) or {}
        current = part.get("current")
        target = part.get("target")
        if current is None or target is None:
            return None
        if category == "weight_loss":
            return float(current) <= float(target)
        return float(current) >= float(target)

    cutoff = datetime.now(timezone.utc) - timedelta(days=28)
    activities = progress.get("activities") or []
    habits = progress.get("habits") or []
    recent_activities = [row for row in activities if row.get("performed_at") and row["performed_at"] >= cutoff]
    recent_habit_logs = [row for row in habits if row.get("logged_at") and row["logged_at"] >= cutoff]
    recent_activity = []
    for row in recent_activities[-5:] if selected("activity_history") else []:
        log = {
            "activity_type": row.get("activity_type"),
            "intensity": row.get("intensity"),
            "duration_minutes": row.get("duration_minutes"),
            "performed_at": row["performed_at"].isoformat() if row.get("performed_at") else None,
        }
        if notes_allowed:
            log["note"] = row.get("note")
        recent_activity.append(log)

    recent_habits = []
    for row in recent_habit_logs[-5:] if selected("habit_history") else []:
        log = {
            "habit_type": row.get("habit_type"),
            "value": row.get("value"),
            "unit": row.get("unit"),
            "logged_at": row["logged_at"].isoformat() if row.get("logged_at") else None,
        }
        if notes_allowed:
            log["note"] = row.get("note")
        recent_habits.append(log)

    earlier_metrics = [
        row for row in progress.get("metrics", [])
        if row.get("recorded_at") and row["recorded_at"] <= cutoff
    ]
    four_week_metric = earlier_metrics[-1] if earlier_metrics else {}
    target_weight = profile.get("target_weight_kg")
    if target_weight is None:
        target_weight = next(
            (
                goal.get("target_value")
                for goal in dashboard.get("goals", [])
                if goal.get("status") == "active"
                and (goal.get("component_key") or goal.get("metric")) == "weight_kg"
            ),
            None,
        )

    wellness_allowed = selected("wellness_analytics")
    score_components = latest.get("score_components") or {}
    metric_history = []
    if selected("metric_history"):
        recent_metrics = [
            row for row in progress.get("metrics", [])
            if row.get("recorded_at") and row["recorded_at"] >= cutoff
        ]
        for row in recent_metrics[-8:]:
            metric = {"recorded_at": row["recorded_at"].isoformat()}
            if selected("weight_kg"):
                metric["weight_kg"] = row.get("weight_kg")
            if wellness_allowed:
                metric["bmi"] = row.get("bmi")
                metric["bmi_class"] = row.get("bmi_class")
                metric["wellness_score"] = row.get("wellness_score")
                metric["components"] = row.get("score_components") or {}
            if notes_allowed:
                metric["note"] = row.get("note")
            metric_history.append(metric)
    activity_minutes = sum(float(row.get("duration_minutes") or 0) for row in dashboard.get("activity_logs", []))
    activity_sessions = len(dashboard.get("activity_logs", []))
    habit_averages = dashboard.get("habit_averages") or {}
    preferences = profile.get("dietary_preferences") or []
    restrictions = []
    if selected("dietary_restrictions"):
        restrictions.extend(profile.get("dietary_restrictions") or [])
    if selected("health_limitations"):
        restrictions.extend(profile.get("health_limitations") or [])

    weight_goal_allowed = selected("goals") and selected("weight_kg")
    fitness_goal_allowed = selected("goals") and selected("fitness_assessment")
    activity_goal_allowed = selected("goals") and selected("activity_history")
    habit_goal_allowed = selected("goals") and selected("habit_history")
    detailed_goals = {
        "weight_loss": {
            "current_kg": number_value(latest.get("weight_kg")) if selected("weight_kg") else None,
            "target_kg": number_value(target_weight) if weight_goal_allowed else None,
            "progress_percent": goal_progress["weight_loss"] if weight_goal_allowed else None,
            "target_met": target_met("weight_loss", "weight_kg") if weight_goal_allowed else None,
        },
        "muscle_gain": {
            "current_pushups": number_value(profile.get("strength_pushups")) if selected("fitness_assessment") else None,
            "target_pushups": part_value("muscle_gain", "strength_pushups", "target") if fitness_goal_allowed else None,
            "pushups_target_met": target_met("muscle_gain", "strength_pushups") if fitness_goal_allowed else None,
            "current_squats": number_value(profile.get("strength_squats")) if selected("fitness_assessment") else None,
            "target_squats": part_value("muscle_gain", "strength_squats", "target") if fitness_goal_allowed else None,
            "squats_target_met": target_met("muscle_gain", "strength_squats") if fitness_goal_allowed else None,
            "progress_percent": goal_progress["muscle_gain"] if fitness_goal_allowed else None,
        },
        "endurance": {
            "current_run_min": number_value(profile.get("endurance_run_minutes")) if selected("fitness_assessment") else None,
            "target_run_min": part_value("endurance", "endurance_run_minutes", "target") if fitness_goal_allowed else None,
            "run_target_met": target_met("endurance", "endurance_run_minutes") if fitness_goal_allowed else None,
            "current_walk_min": number_value(profile.get("endurance_walk_minutes")) if selected("fitness_assessment") else None,
            "target_walk_min": part_value("endurance", "endurance_walk_minutes", "target") if fitness_goal_allowed else None,
            "walk_target_met": target_met("endurance", "endurance_walk_minutes") if fitness_goal_allowed else None,
            "progress_percent": goal_progress["endurance"] if fitness_goal_allowed else None,
        },
        "activity_level": {
            "current_sessions": activity_sessions if selected("activity_history") else None,
            "target_sessions": part_value("activity_level", "weekly_activity_sessions", "target") if activity_goal_allowed else None,
            "sessions_target_met": target_met("activity_level", "weekly_activity_sessions") if activity_goal_allowed else None,
            "current_minutes": round(activity_minutes, 1) if selected("activity_history") else None,
            "target_minutes": part_value("activity_level", "weekly_activity_minutes", "target") if activity_goal_allowed else None,
            "minutes_target_met": target_met("activity_level", "weekly_activity_minutes") if activity_goal_allowed else None,
            "progress_percent": goal_progress["activity_level"] if activity_goal_allowed else None,
        },
        "habits": {
            "sleep_avg_hours": number_value(habit_averages.get("sleep_hours")) if selected("habit_history") else None,
            "water_avg_glasses": number_value(habit_averages.get("water_glasses")) if selected("habit_history") else None,
            "sleep_target_met": target_met("habits", "sleep_hours") if habit_goal_allowed else None,
            "water_target_met": target_met("habits", "water_glasses") if habit_goal_allowed else None,
            "progress_percent": goal_progress["habits"] if habit_goal_allowed else None,
        },
    }

    health_profile = {
        "occupation_type": profile.get("occupation_type") if selected("occupation_type") else None,
        "weekly_activity_frequency": profile.get("weekly_activity_sessions") if selected("weekly_activity_frequency") else None,
        "fitness_assessment": {
            "fitness_level": profile.get("fitness_level"),
            "average_session_length": profile.get("avg_session_length"),
            "exercise_types": profile.get("exercise_types") or [],
            "preferred_environment": profile.get("preferred_environment"),
            "preferred_time_of_day": profile.get("preferred_time_of_day"),
        } if selected("fitness_assessment") else None,
        "habit_targets": {
            "sleep_hours": number_value(profile.get("avg_sleep_hours")),
            "water_glasses": number_value(profile.get("water_goal_glasses")),
            "meditation_minutes": number_value(profile.get("meditation_minutes")),
            "outdoor_minutes": number_value(profile.get("outdoor_minutes")),
            "walking_minutes": number_value(profile.get("walking_minutes")),
        } if selected("habit_targets") else None,
    }

    return {
        "user_metrics": {
            "current_state": {
                "weight_kg": value_if("weight_kg", latest.get("weight_kg")),
                "height_cm": value_if("height_cm", profile.get("height_cm") or latest.get("height_cm")),
                "bmi": latest.get("bmi") if wellness_allowed else None,
                "bmi_class": latest.get("bmi_class") if wellness_allowed else None,
                "activity_level": profile.get("activity_level") if selected("activity_level") else None,
                "weekly_activity_sessions": activity_sessions if selected("activity_history") else None,
                "activity_minutes": round(activity_minutes, 1) if selected("activity_history") else None,
            },
            "target_state": {
                "weight_kg": target_weight if selected("goals") and selected("weight_kg") else None,
                "activity_level": None,
            },
            "preferences": preferences if selected("dietary_preferences") else [],
            "restrictions": list(dict.fromkeys(restrictions)),
            "health_profile": health_profile,
            "goal_progress": goal_progress if selected("goals") else {
                "weight_loss": None,
                "muscle_gain": None,
                "endurance": None,
                "activity_level": None,
                "habits": None,
            },
            "detailed_goals": detailed_goals,
            "wellness_score": {
                "total": latest.get("wellness_score") if wellness_allowed else None,
                "components": {
                    key: score_components.get(key) if wellness_allowed else None
                    for key in ("bmi", "activity", "progress", "habits")
                },
            },
            "history_snapshot": {
                "weight_4_weeks_ago": four_week_metric.get("weight_kg") if selected("metric_history") and selected("weight_kg") else None,
                "wellness_score_4_weeks_ago": four_week_metric.get("wellness_score") if selected("metric_history") and wellness_allowed else None,
                "recent_metrics": metric_history,
            },
            "recent_logs": {
                "activity": recent_activity,
                "habits": recent_habits,
            },
        }
    }


# Keep each stored batch query limited to the latest database timestamp
def load_latest_ai_results(conn, user_id):
    latest = conn.execute(
        "SELECT max(created_at) AS created_at FROM ai_insights WHERE user_id = %s AND status = 'ok'",
        (user_id,),
    ).fetchone()
    if not latest or not latest["created_at"]:
        return [], []

    insights = conn.execute(
        "SELECT id, kind, topic, observation, recommendation, impact, created_at FROM ai_insights WHERE user_id = %s AND created_at = %s AND status = 'ok' ORDER BY ref_number",
        (user_id, latest["created_at"]),
    ).fetchall()
    recommendations = conn.execute(
        "SELECT r.id, r.title, r.body, r.priority, r.created_at, i.topic, i.observation, i.impact, i.response_payload->'_recommendation_detail'->>'goal_category' AS goal_category, i.response_payload->'_recommendation_detail'->>'reference_label' AS reference_label, i.response_payload->'_recommendation_detail'->>'reference_url' AS reference_url FROM ai_recommendations r JOIN ai_insights i ON i.id = r.insight_id WHERE r.user_id = %s AND i.created_at = %s AND i.status = 'ok' AND r.dismissed_at IS NULL ORDER BY i.ref_number",
        (user_id, latest["created_at"]),
    ).fetchall()
    for recommendation in recommendations:
        goal_category = recommendation.get("goal_category")
        if goal_category not in AI_GOAL_ORDER:
            goal_category = AI_GOAL_TOPIC_ALIASES.get(recommendation.get("topic"))
        if goal_category in AI_GOAL_ORDER:
            reference = (recommendation.get("reference_label"), recommendation.get("reference_url"))
            if reference not in AI_REFERENCE_POOLS[goal_category]:
                recommendation["reference_label"], recommendation["reference_url"] = random.choice(AI_REFERENCE_POOLS[goal_category])
        if recommendation.get("observation") == "Insufficient data for a specific finding.":
            recommendation["title"] = "Personalized insight unavailable"
            recommendation["body"] = "The AI did not return guidance for this goal. Refresh AI to try again."
            recommendation["priority"] = "low"
            recommendation["observation"] = "The AI response omitted this goal category."
            recommendation["impact"] = "This does not mean your profile or logs are missing."
    return insights, recommendations


# Read generation details from the response JSON without adding database columns
def load_latest_ai_metadata(conn, user_id):
    latest = conn.execute(
        "SELECT response_payload FROM ai_insights WHERE user_id = %s AND status = 'ok' ORDER BY created_at DESC, ref_number LIMIT 1",
        (user_id,),
    ).fetchone()
    if not latest:
        return None
    response_payload = latest.get("response_payload") or {}
    return response_payload.get("_ai_metadata")


# Assign a backend-approved reference and keep categories in a stable order
def normalize_ai_recommendations(recommendations):
    by_topic = {}
    if not isinstance(recommendations, list):
        recommendations = []

    for item in recommendations:
        if not isinstance(item, dict):
            continue
        topic = item.get("topic")
        if not isinstance(topic, str):
            continue
        topic = AI_GOAL_TOPIC_ALIASES.get(topic, topic)
        if topic not in AI_GOAL_ORDER or topic in by_topic:
            continue
        reference_label, reference_url = random.choice(AI_REFERENCE_POOLS[topic])

        def text_value(field, fallback):
            value = item.get(field)
            return value.strip() if isinstance(value, str) and value.strip() else fallback

        priority = item.get("priority")
        if not isinstance(priority, str) or priority not in {"high", "medium", "low"}:
            priority = "low"

        by_topic[topic] = {
            "title": text_value(field="title", fallback="Personalized insight unavailable"),
            "body": text_value(field="body", fallback="The AI did not provide guidance for this goal. Refresh AI to try again."),
            "priority": priority,
            "topic": topic,
            "observation": text_value(field="observation", fallback="The AI response did not include a specific finding for this goal."),
            "impact": text_value(field="impact", fallback="This is a generation issue, not a statement that your profile or logs are missing."),
            "reference_label": reference_label,
            "reference_url": reference_url,
        }

    for topic in AI_GOAL_ORDER:
        if topic not in by_topic:
            by_topic[topic] = {
                "title": "Personalized insight unavailable",
                "body": "The AI did not return guidance for this goal. Refresh AI to try again.",
                "priority": "low",
                "topic": topic,
                "observation": "The AI response omitted this goal category.",
                "impact": "This does not mean your profile or logs are missing.",
            }
    return [by_topic[topic] for topic in AI_GOAL_ORDER]


# Validate summary fields and normalize recommendations by their goal category
def validate_ai_response(value):
    expected = {"status_analysis", "progress_eval", "recommendations"}
    if not isinstance(value, dict) or set(value) != expected:
        raise ValueError("The AI response did not match the required JSON keys.")
    if not isinstance(value["status_analysis"], str) or not isinstance(value["progress_eval"], str):
        raise ValueError("The AI response summaries must be strings.")
    value["recommendations"] = normalize_ai_recommendations(value["recommendations"])
    return value


# Remove common markdown wrappers before parsing the provider response
def parse_ai_response(raw_response):
    cleaned_response = re.sub(r"```(?:json)?", "", raw_response, flags=re.IGNORECASE).strip()
    first_brace = cleaned_response.find("{")
    last_brace = cleaned_response.rfind("}")
    if first_brace < 0 or last_brace <= first_brace:
        raise InvalidAIJSONError(raw_response)

    cleaned_response = cleaned_response[first_brace:last_brace + 1]
    try:
        return json.loads(cleaned_response)
    except json.JSONDecodeError:
        cleaned_trailing_commas = re.sub(r",\s*([}\]])", r"\1", cleaned_response)
        try:
            return json.loads(cleaned_trailing_commas)
        except json.JSONDecodeError as error:
            raise InvalidAIJSONError(raw_response) from error


# Send provider-specific JSON requests and return a shared result shape
def request_provider(name, api_key, url, model, payload):
    if name == "Gemini":
        request_body = {
            "systemInstruction": {"parts": [{"text": SYSTEM_PROMPT}]},
            "contents": [{"role": "user", "parts": [{"text": json.dumps(payload, ensure_ascii=False)}]}],
            "generationConfig": {"responseMimeType": "application/json", "temperature": 0.2},
        }
        response = httpx.post(
            f"{url}?key={api_key}",
            headers={"Content-Type": "application/json"},
            json=request_body,
            timeout=15,
        )
    else:
        request_body = {
            "model": model,
            "messages": [
                {"role": "system", "content": SYSTEM_PROMPT},
                {"role": "user", "content": json.dumps(payload, ensure_ascii=False)},
            ],
            "response_format": {"type": "json_object"},
            "temperature": 0.2,
        }
        response = httpx.post(
            url,
            headers={"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"},
            json=request_body,
            timeout=15,
        )
    response.raise_for_status()
    response_data = response.json()
    if name == "Gemini":
        content = response_data["candidates"][0]["content"]["parts"][0]["text"]
        usage = response_data.get("usageMetadata") or {}
        tokens_used = usage.get("totalTokenCount")
        actual_model = model
    else:
        content = response_data["choices"][0]["message"]["content"]
        usage = response_data.get("usage") or {}
        tokens_used = usage.get("total_tokens")
        if tokens_used is None and usage.get("prompt_tokens") is not None and usage.get("completion_tokens") is not None:
            tokens_used = usage["prompt_tokens"] + usage["completion_tokens"]
        actual_model = response_data.get("model") or model
    if not isinstance(content, str):
        raise ValueError("The provider returned no JSON text.")
    return validate_ai_response(parse_ai_response(content)), actual_model, tokens_used


# Continue to the next provider when a request or its response fails
def generate_ai_response(payload):
    providers = [
        ("Groq", GROQ_API_KEY, "https://api.groq.com/openai/v1/chat/completions", GROQ_MODEL),
        ("OpenRouter", OPENROUTER_API_KEY, "https://openrouter.ai/api/v1/chat/completions", OPENROUTER_MODEL),
        (
            "Gemini",
            GEMINI_API_KEY,
            f"https://generativelanguage.googleapis.com/v1beta/models/{GEMINI_MODEL}:generateContent",
            GEMINI_MODEL,
        ),
    ]
    if PAID_AI_FALLBACK_ENABLED.strip().lower() == "true":
        providers.append(("OpenAI", OPENAI_API_KEY, "https://api.openai.com/v1/chat/completions", OPENAI_MODEL))

    errors = []
    raw_fallback = None
    raw_fallback_provider = None
    raw_fallback_model = None
    started_at = time.perf_counter()
    for name, api_key, url, model in providers:
        if not api_key:
            continue
        try:
            result, actual_model, tokens_used = request_provider(name, api_key, url, model, payload)
            metadata = {
                "provider": name,
                "model": actual_model,
                "tokens_used": tokens_used,
                "latency_ms": round((time.perf_counter() - started_at) * 1000),
            }
            return result, metadata, None
        except InvalidAIJSONError as error:
            raw_fallback = error.raw_response
            raw_fallback_provider = name
            raw_fallback_model = model
            errors.append(f"{name}: {error.__class__.__name__}")
            print(f"AI provider {name} returned invalid JSON. Raw response: {error.raw_response}", flush=True)
        except Exception as error:
            errors.append(f"{name}: {error.__class__.__name__}")
            if isinstance(error, httpx.HTTPStatusError):
                print(f"AI provider {name} failed: HTTP {error.response.status_code}", flush=True)
            else:
                print(f"AI provider {name} failed: {error.__class__.__name__}: {error}", flush=True)

    message = "AI providers are temporarily unavailable."
    if not any(provider[1] for provider in providers):
        message = "No AI provider is configured."
    elif errors:
        message = f"AI providers are temporarily unavailable ({', '.join(errors)})."
    failure_metadata = None
    if raw_fallback is not None:
        failure_metadata = {
            "raw_fallback": raw_fallback,
            "provider": raw_fallback_provider,
            "model": raw_fallback_model,
        }
    return None, failure_metadata, message


# Store invalid provider text as an error record while cached successful insights remain visible
def save_ai_raw_fallback(user_id, payload, raw_response, provider, model):
    with get_conn() as conn:
        conn.execute("SELECT id FROM users WHERE id = %s FOR UPDATE", (user_id,)).fetchone()
        next_ref = conn.execute(
            "SELECT COALESCE(MAX(ref_number), 0) + 1 AS next_ref FROM ai_insights WHERE user_id = %s",
            (user_id,),
        ).fetchone()["next_ref"]
        conn.execute(
            "INSERT INTO ai_insights (id, user_id, ref_number, kind, topic, insight_type, observation, request_payload, response_payload, model, prompt_version, status) VALUES (%s, %s, %s, 'provider_error', 'general', 'pattern', %s, %s, %s, %s, %s, 'error')",
            (
                uuid.uuid4(),
                user_id,
                next_ref,
                "The provider response could not be parsed as JSON.",
                Jsonb(payload),
                Jsonb({"raw_response": raw_response}),
                f"{provider}:{model}",
                PROMPT_VERSION,
            ),
        )


# Save one row for each summary and recommendation without changing the schema
def save_ai_response(user_id, payload, result, metadata):
    response_payload = {**result, "_ai_metadata": metadata}
    model = f"{metadata['provider']}:{metadata['model']}"
    with get_conn() as conn:
        conn.execute("SELECT id FROM users WHERE id = %s FOR UPDATE", (user_id,)).fetchone()
        next_ref = conn.execute(
            "SELECT COALESCE(MAX(ref_number), 0) + 1 AS next_ref FROM ai_insights WHERE user_id = %s",
            (user_id,),
        ).fetchone()["next_ref"]

        def insert_insight(kind, topic, insight_type, observation, recommendation=None, impact=None, response_data=None):
            nonlocal next_ref
            insight_id = uuid.uuid4()
            conn.execute(
                "INSERT INTO ai_insights (id, user_id, ref_number, kind, topic, insight_type, observation, recommendation, impact, request_payload, response_payload, model, prompt_version, status) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, 'ok')",
                (
                    insight_id,
                    user_id,
                    next_ref,
                    kind,
                    topic,
                    insight_type,
                    observation,
                    recommendation,
                    impact,
                    Jsonb(payload),
                    Jsonb(response_data or response_payload),
                    model,
                    PROMPT_VERSION,
                ),
            )
            next_ref += 1
            return insight_id

        insert_insight("status_analysis", "general", "pattern", result["status_analysis"])
        insert_insight("progress_eval", "goals", "trend", result["progress_eval"])
        for item in result["recommendations"]:
            goal_category = item["topic"]
            recommendation_detail = {**item, "goal_category": goal_category}
            saved_response = {**response_payload, "_recommendation_detail": recommendation_detail}
            insight_id = insert_insight(
                "recommendation",
                AI_GOAL_DATABASE_TOPICS[goal_category],
                "recommendation",
                item["observation"],
                item["body"],
                item["impact"],
                saved_response,
            )
            conn.execute(
                "INSERT INTO ai_recommendations (id, insight_id, user_id, title, body, priority) VALUES (%s, %s, %s, %s, %s, %s)",
                (uuid.uuid4(), insight_id, user_id, item["title"], item["body"], item["priority"]),
            )
