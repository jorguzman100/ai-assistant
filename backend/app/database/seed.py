# Rebuild Ana's demo account through the same handlers used by live API requests
from datetime import datetime, timedelta, timezone

from app.database.db import encrypt_value, get_conn


DEMO_EMAIL = "ana.rivera@example.com"
DEMO_PASSWORD = "demo-password"


# Use only these account tables when clearing the previous demo timeline
def clear_demo_data(conn, user_id):
    conn.execute("DELETE FROM goal_milestones WHERE goal_id IN (SELECT id FROM goals WHERE user_id = %s)", (user_id,))
    for table in (
        "user_achievements",
        "goal_history",
        "health_profile_history",
        "health_metrics",
        "activity_logs",
        "habit_logs",
        "consent_records",
        "settings_history",
        "ai_recommendations",
        "ai_insights",
        "refresh_tokens",
        "auth_tokens",
        "goals",
        "health_profiles",
        "privacy_settings",
    ):
        conn.execute(f"DELETE FROM {table} WHERE user_id = %s", (user_id,))


# Remember table rows so generated timestamps can match their simulated event dates
def capture_seed_rows(user_id):
    tables = ("health_metrics", "activity_logs", "habit_logs", "health_profile_history", "goal_history", "consent_records")
    with get_conn() as conn:
        return {
            table: {row["id"] for row in conn.execute(f"SELECT id FROM {table} WHERE user_id = %s", (user_id,)).fetchall()}
            for table in tables
        }


# Backdate handler-created records while keeping their calculated snapshots intact
def set_new_row_dates(conn, user_id, old_rows, event_time):
    date_fields = {
        "health_metrics": ("recorded_at", "created_at"),
        "activity_logs": ("performed_at", "created_at"),
        "habit_logs": ("logged_at", "created_at"),
        "health_profile_history": ("recorded_at", "snapshot_at"),
        "goal_history": ("recorded_at", "snapshot_at"),
        "consent_records": ("granted_at",),
    }
    for table, fields in date_fields.items():
        current_ids = {row["id"] for row in conn.execute(f"SELECT id FROM {table} WHERE user_id = %s", (user_id,)).fetchall()}
        new_ids = list(current_ids - old_rows[table])
        if not new_ids:
            continue
        assignments = ", ".join(f"{field} = %s" for field in fields)
        conn.execute(f"UPDATE {table} SET {assignments} WHERE id = ANY(%s)", (*([event_time] * len(fields)), new_ids))


# Keep the selected onboarding profile and goals aligned with the existing API models
def onboarding_values(main):
    profile = main.ProfileInput(
        age=32,
        gender="female",
        initial_age=32,
        initial_gender="female",
        initial_height_cm=168,
        initial_weight_kg=74.8,
        initial_activity_level="light",
        initial_weekly_activity_sessions=2,
        initial_endurance_run_minutes=10,
        initial_endurance_walk_minutes=30,
        initial_strength_pushups=8,
        initial_strength_squats=12,
        height_cm=168,
        weight_kg=74.8,
        occupation_type="desk_job",
        activity_level="light",
        weekly_activity_sessions=2,
        avg_session_length="30_60",
        fitness_level="beginner",
        endurance_run_minutes=10,
        endurance_walk_minutes=30,
        strength_pushups=8,
        strength_squats=12,
        preferred_environment="mixed",
        preferred_time_of_day="morning",
        exercise_types=["cardio", "strength", "flexibility"],
        avg_sleep_hours=7.2,
        water_goal_glasses=8,
        meditation_minutes=10,
        outdoor_walking_minutes=30,
        dietary_preferences=[],
        dietary_restrictions=[],
        health_limitations=[],
        unit_preference="metric",
    )
    goals = [
        ("weight_loss", "weight_kg", "decrease", 74.8, 69.0),
        ("muscle_gain", "strength_pushups", "increase", 8, 15),
        ("muscle_gain", "strength_squats", "increase", 12, 25),
        ("endurance", "endurance_run_minutes", "increase", 10, 30),
        ("endurance", "endurance_walk_minutes", "increase", 30, 60),
        ("activity_level", "weekly_activity_sessions", "increase", 0, 4),
        ("activity_level", "weekly_activity_minutes", "increase", 0, 150),
        ("habits", "sleep_hours", "increase", 0, 8),
        ("habits", "water_glasses", "increase", 0, 8),
        ("habits", "outdoor_minutes", "increase", 0, 30),
        ("habits", "meditation_minutes", "increase", 0, 15),
    ]
    goal_inputs = [
        main.GoalInput(
            topic=topic,
            goal_key=topic,
            metric=metric,
            component_key=metric,
            direction=direction,
            start_value=start,
            target_value=target,
            enabled=True,
        )
        for topic, metric, direction, start, target in goals
    ]
    return profile, goal_inputs


# Build one dated schedule so every handler sees only earlier simulated entries
def demo_events():
    events = []
    weights = [74.8, 74.2, 73.7, 73.1, 72.5, 71.9, 71.1, 70.0]
    weight_dates = ["2026-10-01", "2026-10-08", "2026-10-15", "2026-10-22", "2026-10-29", "2026-11-05", "2026-11-12", "2026-11-18"]
    for day, weight in zip(weight_dates, weights):
        time = "09:00:00" if day == "2026-10-01" else "07:30:00"
        events.append((f"{day}T{time}+00:00", "weight", {"weight_kg": weight, "note": "Morning weigh-in"}))

    events.append(("2026-11-01T10:00:00+00:00", "profile", {"weight_kg": 72.4}))

    activity_weeks = [
        ("2026-10-03", "2026-10-05", "2026-10-07", 9, 14, 12),
        ("2026-10-10", "2026-10-12", "2026-10-14", 10, 16, 14),
        ("2026-10-17", "2026-10-19", "2026-10-21", 11, 18, 16),
        ("2026-10-24", "2026-10-26", "2026-10-28", 12, 20, 18),
        ("2026-10-31", "2026-11-02", "2026-11-04", 13, 22, 20),
        ("2026-11-07", "2026-11-09", "2026-11-11", 14, 24, 23),
        ("2026-11-14", "2026-11-16", "2026-11-18", 15, 26, 27),
    ]
    for run_day, strength_day, walk_day, pushups, squats, run_minutes in activity_weeks:
        events.append((f"{run_day}T09:00:00+00:00", "activity", {"activity_type": "run", "intensity": "moderate", "duration_minutes": 25 + run_minutes // 2, "endurance_run_minutes": run_minutes, "note": "Easy neighborhood run"}))
        events.append((f"{strength_day}T18:00:00+00:00", "activity", {"activity_type": "strength", "intensity": "moderate", "duration_minutes": 30, "strength_pushups": pushups, "strength_squats": squats, "note": "Short bodyweight strength session"}))
        events.append((f"{walk_day}T17:30:00+00:00", "activity", {"activity_type": "walk", "intensity": "light", "duration_minutes": 35 + (run_minutes - 12), "endurance_walk_minutes": 30 + (run_minutes - 12), "note": "Brisk evening walk"}))

    habit_weeks = [
        ("2026-10-02", 7.0, 7, 10, 8),
        ("2026-10-09", 7.2, 8, 15, 9),
        ("2026-10-16", 7.3, 8, 20, 10),
        ("2026-10-23", 7.5, 8, 25, 11),
        ("2026-10-30", 7.6, 9, 30, 12),
        ("2026-11-06", 7.8, 8, 45, 13),
        ("2026-11-13", 8.0, 9, 60, 15),
    ]
    for day, sleep, water, outdoor, meditation in habit_weeks:
        events.append((f"{day}T08:00:00+00:00", "habit", {"habit_type": "sleep_hours", "value": sleep, "unit": "hours", "note": "Sleep check-in"}))
        date = datetime.fromisoformat(day).date()
        water_day = date + timedelta(days=1)
        events.append((f"{water_day.isoformat()}T12:00:00+00:00", "habit", {"habit_type": "water_glasses", "value": water, "unit": "glasses", "note": "Kept a water bottle nearby"}))
        outdoor_day = date + timedelta(days=3)
        events.append((f"{outdoor_day.isoformat()}T16:00:00+00:00", "habit", {"habit_type": "outdoor_minutes", "value": outdoor, "unit": "minutes", "note": "Fresh air after work"}))
        meditation_day = date + timedelta(days=5)
        events.append((f"{meditation_day.isoformat()}T20:30:00+00:00", "habit", {"habit_type": "meditation_minutes", "value": meditation, "unit": "minutes", "note": "Evening wind-down"}))

    return sorted(events, key=lambda event: event[0])


# Recreate Ana's profile and timeline through the live endpoint handler functions
def seed_demo_user():
    from app import main

    with get_conn() as conn:
        user = conn.execute("SELECT id FROM users WHERE email = %s", (DEMO_EMAIL,)).fetchone()
        if user:
            user_id = user["id"]
            clear_demo_data(conn, user_id)
            conn.execute(
                "UPDATE users SET email_verified = true, password_hash = %s, display_name = %s, unit_preference = 'metric', created_at = %s, updated_at = %s, last_login_at = NULL WHERE id = %s",
                (main.password_hasher.hash(DEMO_PASSWORD), encrypt_value("Ana Rivera"), datetime(2026, 10, 1, tzinfo=timezone.utc), datetime(2026, 10, 1, tzinfo=timezone.utc), user_id),
            )
        else:
            user = conn.execute(
                "INSERT INTO users (email, email_verified, password_hash, display_name, unit_preference, created_at, updated_at) VALUES (%s, true, %s, %s, 'metric', %s, %s) RETURNING id",
                (DEMO_EMAIL, main.password_hasher.hash(DEMO_PASSWORD), encrypt_value("Ana Rivera"), datetime(2026, 10, 1, tzinfo=timezone.utc), datetime(2026, 10, 1, tzinfo=timezone.utc)),
            ).fetchone()
            user_id = user["id"]

    authorization = f"Bearer {main.create_access_token({'id': user_id, 'email': DEMO_EMAIL})}"
    onboarding_time = datetime(2026, 10, 1, 8, tzinfo=timezone.utc)
    consent_rows = capture_seed_rows(user_id)["consent_records"]
    main.update_profile(
        main.ProfileUpdateInput(consents=main.ConsentInput(terms_of_service=True, health_data=True, ai_processing=False)),
        authorization,
    )
    with get_conn() as conn:
        rows = {row["id"] for row in conn.execute("SELECT id FROM consent_records WHERE user_id = %s", (user_id,)).fetchall()}
        new_ids = list(rows - consent_rows)
        if new_ids:
            conn.execute("UPDATE consent_records SET granted_at = %s WHERE id = ANY(%s)", (onboarding_time, new_ids))

    old_rows = capture_seed_rows(user_id)
    profile, goals = onboarding_values(main)
    # Keep onboarding enabled so the profile handler saves its initial goal and metric snapshot
    main.update_profile(main.ProfileUpdateInput(profile=profile, goals=goals, onboarding=True), authorization)
    with get_conn() as conn:
        set_new_row_dates(conn, user_id, old_rows, onboarding_time)
        conn.execute("UPDATE health_profiles SET created_at = %s, updated_at = %s WHERE user_id = %s", (onboarding_time, onboarding_time, user_id))
        conn.execute("UPDATE goals SET created_at = %s, started_at = %s WHERE user_id = %s", (onboarding_time, onboarding_time.date(), user_id))

    # Route each dated log through the exact function called by its live API endpoint
    for raw_time, kind, values in demo_events():
        event_time = datetime.fromisoformat(raw_time)
        old_rows = capture_seed_rows(user_id)
        if kind == "weight":
            main.create_health_metric(main.WeightLogInput(recorded_at=event_time, **values), authorization)
        elif kind == "activity":
            main.create_activity_log(main.ActivityLogInput(performed_at=event_time, **values), authorization)
        elif kind == "profile":
            current = main.get_profile(authorization)
            profile_values = dict(current["profile"])
            profile_values["weight_kg"] = values["weight_kg"]
            profile_values["unit_preference"] = current["unit_preference"]
            main.update_profile(main.ProfileUpdateInput(profile=main.ProfileInput(**profile_values)), authorization)
        else:
            main.create_habit_log(main.HabitLogInput(logged_at=event_time, **values), authorization)
        with get_conn() as conn:
            set_new_row_dates(conn, user_id, old_rows, event_time)
