# Create the schema and seed data together in one startup transaction
from psycopg import sql
from psycopg.types.json import Jsonb

from app.database.db import get_conn
from app.database.seed import SEED_DATA


# Store only values that changed between neighboring seeded events
def seed_snapshot_changes(before, after):
    score_labels = {"bmi": "BMI", "activity": "Activity", "progress": "Progress", "habits": "Habits"}
    old_components = before.get("score_components") or {}
    new_components = after.get("score_components") or {}
    metrics = []
    for key, label in score_labels.items():
        old_value, new_value = old_components.get(key), new_components.get(key)
        if old_value is not None and new_value is not None and old_value != new_value:
            metrics.append({"label": label, "value": new_value, "delta": new_value - old_value})
    old_score, new_score = before.get("wellness_score"), after.get("wellness_score")
    if old_score is not None and new_score is not None and old_score != new_score:
        metrics.insert(0, {"label": "Wellness score", "value": new_score, "delta": new_score - old_score})

    old_goals = {goal["key"]: goal for goal in before.get("goal_progress") or []}
    new_goals = {goal["key"]: goal for goal in after.get("goal_progress") or []}
    goal_changes = []
    for key in old_goals.keys() | new_goals.keys():
        old_goal, new_goal = old_goals.get(key), new_goals.get(key)
        old_value = old_goal["progress"] if old_goal else 0
        new_value = new_goal["progress"] if new_goal else 0
        if old_value != new_value:
            goal = new_goal or old_goal
            goal_changes.append({"key": key, "label": goal["label"], "value": new_value, "delta": new_value - old_value})
    return {"metrics": metrics, "goalChanges": goal_changes}

# Keep the raw SQL aligned with the prototype schema
SCHEMA_SQL = """
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE EXTENSION IF NOT EXISTS citext;

DO $$ BEGIN
    CREATE TYPE gender_t AS ENUM ('male', 'female', 'other', 'prefer_not_to_say');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    CREATE TYPE activity_level_t AS ENUM ('sedentary', 'light', 'moderate', 'active', 'very_active');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    CREATE TYPE fitness_level_t AS ENUM ('beginner', 'intermediate', 'advanced');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    CREATE TYPE occupation_type_t AS ENUM ('desk_job', 'active_job', 'mixed', 'student', 'retired', 'other');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    CREATE TYPE environment_t AS ENUM ('home', 'gym', 'outdoors', 'mixed');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    CREATE TYPE time_of_day_t AS ENUM ('morning', 'afternoon', 'evening', 'flexible');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    CREATE TYPE session_len_t AS ENUM ('15_30', '30_60', '60_plus');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    CREATE TYPE exercise_type_t AS ENUM ('cardio', 'strength', 'flexibility', 'sports');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    CREATE TYPE activity_type_t AS ENUM ('walk', 'run', 'cycle', 'strength', 'yoga', 'swim', 'sport', 'other');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    CREATE TYPE intensity_t AS ENUM ('light', 'moderate', 'vigorous');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    CREATE TYPE habit_type_t AS ENUM ('sleep_hours', 'meditation_minutes', 'water_glasses', 'outdoor_minutes', 'walking_minutes', 'calm_minutes', 'other');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    CREATE TYPE goal_direction_t AS ENUM ('increase', 'decrease');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    CREATE TYPE achievement_topic_t AS ENUM ('general', 'bmi', 'activity', 'goals', 'lifestyle', 'nutrition', 'consistency');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    CREATE TYPE insight_topic_t AS ENUM ('general', 'bmi', 'activity', 'goals', 'lifestyle', 'nutrition');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    CREATE TYPE insight_type_t AS ENUM ('correlation', 'pattern', 'trend', 'consistency', 'recommendation');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS users (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    email citext UNIQUE NOT NULL,
    email_verified boolean NOT NULL DEFAULT false,
    password_hash text,
    totp_secret_enc bytea,
    totp_enabled boolean NOT NULL DEFAULT false,
    display_name text,
    unit_preference text NOT NULL DEFAULT 'metric',
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    last_login_at timestamptz
);

CREATE TABLE IF NOT EXISTS oauth_accounts (
    id uuid PRIMARY KEY,
    user_id uuid NOT NULL REFERENCES users(id),
    provider text NOT NULL,
    provider_user_id text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS oauth_accounts_provider_provider_user_id_idx ON oauth_accounts (provider, provider_user_id);

CREATE TABLE IF NOT EXISTS refresh_tokens (
    id uuid PRIMARY KEY,
    user_id uuid NOT NULL REFERENCES users(id),
    token_hash text NOT NULL,
    expires_at timestamptz NOT NULL,
    revoked_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS auth_tokens (
    id uuid PRIMARY KEY,
    user_id uuid NOT NULL REFERENCES users(id),
    purpose text NOT NULL,
    token_hash text NOT NULL,
    expires_at timestamptz NOT NULL,
    used_at timestamptz
);

CREATE TABLE IF NOT EXISTS consent_records (
    id uuid PRIMARY KEY,
    user_id uuid NOT NULL REFERENCES users(id),
    consent_type text NOT NULL,
    granted boolean NOT NULL,
    policy_version text NOT NULL,
    granted_at timestamptz NOT NULL DEFAULT now(),
    revoked_at timestamptz
);

CREATE TABLE IF NOT EXISTS ai_field_catalog (
    field_name text PRIMARY KEY,
    description text NOT NULL,
    is_pii boolean NOT NULL DEFAULT false,
    added_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS privacy_settings (
    user_id uuid PRIMARY KEY REFERENCES users(id),
    allow_ai_processing boolean NOT NULL DEFAULT true,
    allow_public_profile boolean NOT NULL DEFAULT false,
    allow_notes_in_ai boolean NOT NULL DEFAULT false,
    ai_allowed_fields text[] NOT NULL,
    email_notifications boolean NOT NULL DEFAULT true,
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS settings_history (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES users(id),
    setting_key text NOT NULL,
    previous_value jsonb,
    new_value jsonb NOT NULL,
    changed_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS settings_history_user_changed_idx ON settings_history (user_id, changed_at DESC);

CREATE TABLE IF NOT EXISTS health_profiles (
    user_id uuid PRIMARY KEY REFERENCES users(id),
    age smallint,
    gender gender_t,
    initial_age smallint,
    initial_gender gender_t,
    initial_height_cm numeric(5,1),
    initial_weight_kg numeric(5,1),
    initial_activity_level activity_level_t,
    initial_weekly_activity_sessions smallint,
    initial_endurance_run_minutes smallint,
    initial_endurance_walk_minutes smallint,
    initial_strength_pushups smallint,
    initial_strength_squats smallint,
    height_cm numeric(5,1),
    weight_kg numeric(5,1),
    target_weight_kg numeric(5,1),
    occupation_type occupation_type_t,
    activity_level activity_level_t,
    weekly_activity_sessions smallint,
    avg_session_length session_len_t,
    fitness_level fitness_level_t,
    endurance_run_minutes smallint,
    endurance_walk_minutes smallint,
    strength_pushups smallint,
    strength_squats smallint,
    preferred_environment environment_t,
    preferred_time_of_day time_of_day_t,
    exercise_types exercise_type_t[],
    avg_sleep_hours numeric(3,1),
    stress_baseline smallint,
    water_goal_glasses smallint,
    calm_minutes smallint,
    meditation_minutes smallint,
    outdoor_minutes smallint,
    walking_minutes smallint,
    dietary_preferences text[],
    dietary_restrictions text[],
    health_limitations text[],
    meals_per_day smallint,
    extra jsonb NOT NULL DEFAULT '{}'::jsonb,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE health_profiles ADD COLUMN IF NOT EXISTS initial_age smallint;
ALTER TABLE health_profiles ADD COLUMN IF NOT EXISTS initial_gender gender_t;
ALTER TABLE health_profiles ADD COLUMN IF NOT EXISTS initial_height_cm numeric(5,1);
ALTER TABLE health_profiles ADD COLUMN IF NOT EXISTS initial_weight_kg numeric(5,1);
ALTER TABLE health_profiles ADD COLUMN IF NOT EXISTS initial_activity_level activity_level_t;
ALTER TABLE health_profiles ADD COLUMN IF NOT EXISTS initial_weekly_activity_sessions smallint;
ALTER TABLE health_profiles ADD COLUMN IF NOT EXISTS initial_endurance_run_minutes smallint;
ALTER TABLE health_profiles ADD COLUMN IF NOT EXISTS initial_endurance_walk_minutes smallint;
ALTER TABLE health_profiles ADD COLUMN IF NOT EXISTS initial_strength_pushups smallint;
ALTER TABLE health_profiles ADD COLUMN IF NOT EXISTS initial_strength_squats smallint;

CREATE TABLE IF NOT EXISTS health_profile_history (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES users(id),
    profile_snapshot jsonb NOT NULL,
    source_type text NOT NULL DEFAULT 'profile',
    change_snapshot jsonb,
    snapshot_at timestamptz,
    recorded_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE health_profile_history ADD COLUMN IF NOT EXISTS source_type text NOT NULL DEFAULT 'profile';
ALTER TABLE health_profile_history ADD COLUMN IF NOT EXISTS change_snapshot jsonb;
ALTER TABLE health_profile_history ADD COLUMN IF NOT EXISTS snapshot_at timestamptz;
UPDATE health_profile_history SET snapshot_at = recorded_at WHERE change_snapshot IS NOT NULL AND snapshot_at IS NULL;

CREATE INDEX IF NOT EXISTS health_profile_history_user_id_recorded_at_idx ON health_profile_history (user_id, recorded_at);

INSERT INTO health_profile_history (user_id, profile_snapshot, source_type, recorded_at)
SELECT profile.user_id, to_jsonb(profile) - 'user_id' - 'created_at' - 'updated_at', 'baseline', profile.updated_at
FROM health_profiles profile
WHERE NOT EXISTS (SELECT 1 FROM health_profile_history history WHERE history.user_id = profile.user_id);

CREATE TABLE IF NOT EXISTS health_metrics (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES users(id),
    recorded_at timestamptz NOT NULL DEFAULT now(),
    weight_kg numeric(5,1),
    height_cm numeric(5,1),
    activity_sessions smallint,
    session_minutes smallint,
    bmi numeric(4,1),
    bmi_class text,
    wellness_score smallint,
    score_components jsonb,
    source_type text NOT NULL DEFAULT 'weight',
    goal_progress_snapshot jsonb,
    change_snapshot jsonb,
    note text,
    is_milestone boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE health_metrics ADD COLUMN IF NOT EXISTS source_type text NOT NULL DEFAULT 'weight';
ALTER TABLE health_metrics ADD COLUMN IF NOT EXISTS goal_progress_snapshot jsonb;
ALTER TABLE health_metrics ADD COLUMN IF NOT EXISTS change_snapshot jsonb;

CREATE INDEX IF NOT EXISTS health_metrics_user_id_recorded_at_idx ON health_metrics (user_id, recorded_at);

CREATE TABLE IF NOT EXISTS activity_logs (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES users(id),
    activity_type activity_type_t NOT NULL,
    intensity intensity_t NOT NULL,
    duration_minutes smallint NOT NULL,
    performed_at timestamptz NOT NULL,
    note text,
    metric_snapshot jsonb,
    created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE activity_logs ADD COLUMN IF NOT EXISTS metric_snapshot jsonb;

CREATE INDEX IF NOT EXISTS activity_logs_user_id_performed_at_idx ON activity_logs (user_id, performed_at);

CREATE TABLE IF NOT EXISTS habit_logs (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES users(id),
    habit_type habit_type_t NOT NULL,
    value numeric(6,2) NOT NULL,
    unit text NOT NULL,
    logged_at timestamptz NOT NULL,
    note text,
    metric_snapshot jsonb,
    created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE habit_logs ADD COLUMN IF NOT EXISTS metric_snapshot jsonb;

CREATE INDEX IF NOT EXISTS habit_logs_user_id_habit_type_logged_at_idx ON habit_logs (user_id, habit_type, logged_at);

CREATE TABLE IF NOT EXISTS goals (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES users(id),
    topic text NOT NULL,
    metric text NOT NULL,
    component_key text,
    direction goal_direction_t NOT NULL,
    start_value numeric(8,2) NOT NULL,
    target_value numeric(8,2) NOT NULL,
    started_at date NOT NULL DEFAULT CURRENT_DATE,
    target_date date,
    status text NOT NULL DEFAULT 'active',
    created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE goals ADD COLUMN IF NOT EXISTS component_key text;

CREATE TABLE IF NOT EXISTS goal_history (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES users(id),
    goal_id uuid NOT NULL REFERENCES goals(id),
    event_type text NOT NULL,
    goal_snapshot jsonb NOT NULL,
    change_snapshot jsonb,
    snapshot_at timestamptz,
    recorded_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE goal_history ADD COLUMN IF NOT EXISTS change_snapshot jsonb;
ALTER TABLE goal_history ADD COLUMN IF NOT EXISTS snapshot_at timestamptz;
UPDATE goal_history SET snapshot_at = recorded_at WHERE change_snapshot IS NOT NULL AND snapshot_at IS NULL;

CREATE INDEX IF NOT EXISTS goal_history_user_id_recorded_at_idx ON goal_history (user_id, recorded_at);

CREATE INDEX IF NOT EXISTS goals_user_id_topic_status_idx ON goals (user_id, topic, status);

CREATE TABLE IF NOT EXISTS goal_milestones (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    goal_id uuid NOT NULL REFERENCES goals(id),
    label text NOT NULL,
    threshold numeric(8,2) NOT NULL,
    achieved_at timestamptz
);

CREATE TABLE IF NOT EXISTS achievements (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    code text UNIQUE NOT NULL,
    title text NOT NULL,
    description text NOT NULL,
    icon text NOT NULL,
    topic achievement_topic_t NOT NULL,
    threshold numeric(8,2),
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS user_achievements (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES users(id),
    achievement_id uuid NOT NULL REFERENCES achievements(id),
    achieved_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS user_achievements_user_id_achievement_id_idx ON user_achievements (user_id, achievement_id);

CREATE TABLE IF NOT EXISTS ai_insights (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES users(id),
    ref_number integer NOT NULL,
    kind text NOT NULL,
    topic insight_topic_t NOT NULL DEFAULT 'general',
    insight_type insight_type_t NOT NULL DEFAULT 'recommendation',
    observation text,
    recommendation text,
    impact text,
    request_payload jsonb NOT NULL,
    response_payload jsonb NOT NULL,
    model text NOT NULL,
    prompt_version text NOT NULL,
    status text NOT NULL DEFAULT 'ok',
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ai_insights_user_id_created_at_idx ON ai_insights (user_id, created_at);

CREATE UNIQUE INDEX IF NOT EXISTS ai_insights_user_id_ref_number_idx ON ai_insights (user_id, ref_number);

CREATE TABLE IF NOT EXISTS ai_insight_contracts (
    kind text PRIMARY KEY,
    produces_recommendations boolean NOT NULL,
    response_shape text NOT NULL
);

CREATE TABLE IF NOT EXISTS ai_recommendations (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    insight_id uuid NOT NULL REFERENCES ai_insights(id),
    user_id uuid NOT NULL REFERENCES users(id),
    title text NOT NULL,
    body text NOT NULL,
    priority text NOT NULL,
    dismissed_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now()
);

DO $$ BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'health_metrics' AND column_name = 'activity_days')
       AND NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'health_metrics' AND column_name = 'activity_sessions') THEN
        ALTER TABLE health_metrics RENAME COLUMN activity_days TO activity_sessions;
    END IF;
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'health_profiles' AND column_name = 'weekly_activity_days')
       AND NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'health_profiles' AND column_name = 'weekly_activity_sessions') THEN
        ALTER TABLE health_profiles RENAME COLUMN weekly_activity_days TO weekly_activity_sessions;
    END IF;
END $$;

UPDATE goals SET metric = 'activity_sessions' WHERE metric = 'activity_days';

UPDATE health_metrics metrics
SET activity_sessions = (
    SELECT COUNT(*) FROM activity_logs activities
    WHERE activities.user_id = metrics.user_id
      AND activities.performed_at >= date_trunc('week', metrics.recorded_at)
      AND activities.performed_at < date_trunc('week', metrics.recorded_at) + interval '1 week'
);
"""


# Stable seed IDs and conflict handling make repeated startup safe
def bootstrap():
    with get_conn() as conn:
        conn.execute(SCHEMA_SQL)
        for table, rows in SEED_DATA.items():
            for row in rows:
                columns = list(row)
                values = [Jsonb(value) if isinstance(value, dict) or (table == "settings_history" and column in ("previous_value", "new_value")) else value for column, value in row.items()]
                # Identifiers are quoted separately from the parameterized data values
                query = sql.SQL("INSERT INTO {} ({}) VALUES ({}) ON CONFLICT DO NOTHING").format(
                    sql.Identifier(table),
                    sql.SQL(", ").join(sql.Identifier(column) for column in columns),
                    sql.SQL(", ").join(sql.Placeholder() for column in columns),
                )
                conn.execute(query, values)
        # Bring existing demo goal rows forward from the prototype-era goal shape
        for goal in SEED_DATA.get("goals", []):
            conn.execute(
                "UPDATE goals SET topic = %s, metric = %s, component_key = %s, direction = %s, start_value = %s, target_value = %s, started_at = %s, target_date = %s, status = %s WHERE id = %s AND user_id = %s AND (topic NOT IN ('weight_loss', 'muscle_gain', 'endurance', 'activity_level', 'habits') OR component_key IS NULL)",
                (goal["topic"], goal["metric"], goal.get("component_key"), goal["direction"], goal["start_value"], goal["target_value"], goal["started_at"], goal.get("target_date"), goal["status"], goal["id"], goal["user_id"]),
            )
        for seed_profile in SEED_DATA.get("health_profiles", []):
            conn.execute(
                "UPDATE health_profiles SET initial_age = COALESCE(initial_age, %s), initial_gender = COALESCE(initial_gender, %s), initial_height_cm = COALESCE(initial_height_cm, %s), initial_weight_kg = CASE WHEN initial_weight_kg IS NULL OR initial_weight_kg = weight_kg THEN %s ELSE initial_weight_kg END, initial_activity_level = COALESCE(initial_activity_level, %s), initial_strength_pushups = COALESCE(initial_strength_pushups, %s), initial_strength_squats = COALESCE(initial_strength_squats, %s), initial_endurance_run_minutes = CASE WHEN initial_endurance_run_minutes IS NULL OR initial_endurance_run_minutes = endurance_run_minutes THEN %s ELSE initial_endurance_run_minutes END, initial_endurance_walk_minutes = COALESCE(initial_endurance_walk_minutes, %s), initial_weekly_activity_sessions = COALESCE(initial_weekly_activity_sessions, %s) WHERE user_id = %s",
                (seed_profile.get("initial_age"), seed_profile.get("initial_gender"), seed_profile.get("initial_height_cm"), seed_profile.get("initial_weight_kg"), seed_profile.get("initial_activity_level"), seed_profile.get("initial_strength_pushups"), seed_profile.get("initial_strength_squats"), seed_profile.get("initial_endurance_run_minutes"), seed_profile.get("initial_endurance_walk_minutes"), seed_profile.get("initial_weekly_activity_sessions"), seed_profile["user_id"]),
            )
        seed_goal_rows = SEED_DATA.get("goals", [])
        seed_goal_ids = [row["id"] for row in seed_goal_rows]
        recalculate_seed_snapshots = {}
        seed_event_tables = ("health_metrics", "activity_logs", "habit_logs")
        for table in seed_event_tables:
            for row in SEED_DATA.get(table, []):
                old_row = conn.execute(sql.SQL("SELECT created_at FROM {} WHERE id = %s").format(sql.Identifier(table)), (row["id"],)).fetchone()
                if old_row and conn.execute("SELECT %s::timestamptz IS DISTINCT FROM %s::timestamptz AS changed", (old_row["created_at"], row["created_at"])).fetchone()["changed"]:
                    recalculate_seed_snapshots[row["user_id"]] = True
                    conn.execute(sql.SQL("UPDATE {} SET created_at = %s WHERE id = %s").format(sql.Identifier(table)), (row["created_at"], row["id"]))
        for goal in seed_goal_rows:
            old_goal = conn.execute("SELECT created_at FROM goals WHERE id = %s AND user_id = %s", (goal["id"], goal["user_id"])).fetchone()
            if old_goal and conn.execute("SELECT %s::timestamptz IS DISTINCT FROM %s::timestamptz AS changed", (old_goal["created_at"], goal["created_at"])).fetchone()["changed"]:
                recalculate_seed_snapshots[goal["user_id"]] = True
                conn.execute("UPDATE goals SET created_at = %s WHERE id = %s AND user_id = %s", (goal["created_at"], goal["id"], goal["user_id"]))
        for goal in seed_goal_rows:
            component_key = goal.get("component_key") or goal["metric"]
            duplicate_count = conn.execute("SELECT COUNT(*) AS total FROM goals WHERE user_id = %s AND topic = %s AND COALESCE(component_key, metric) = %s AND status = 'active' AND id <> %s", (goal["user_id"], goal["topic"], component_key, goal["id"])).fetchone()["total"]
            recalculate_seed_snapshots[goal["user_id"]] = recalculate_seed_snapshots.get(goal["user_id"], False) or duplicate_count > 0
            conn.execute("UPDATE goals SET status = 'abandoned' WHERE user_id = %s AND topic = %s AND COALESCE(component_key, metric) = %s AND status = 'active' AND id <> %s", (goal["user_id"], goal["topic"], component_key, goal["id"]))
        for seed_user_id in {row["user_id"] for row in seed_goal_rows}:
            metric_names = list({row.get("component_key") or row["metric"] for row in seed_goal_rows if row["user_id"] == seed_user_id})
            stale_goals = conn.execute("SELECT COUNT(*) AS total FROM goals WHERE user_id = %s AND status = 'active' AND id::text <> ALL(%s) AND COALESCE(component_key, metric) = ANY(%s)", (seed_user_id, seed_goal_ids, metric_names)).fetchone()["total"]
            if stale_goals:
                recalculate_seed_snapshots[seed_user_id] = True
                conn.execute("UPDATE goals SET status = 'abandoned' WHERE user_id = %s AND status = 'active' AND id::text <> ALL(%s) AND COALESCE(component_key, metric) = ANY(%s)", (seed_user_id, seed_goal_ids, metric_names))
        # Backfill history snapshots after seed data is present
        conn.execute("INSERT INTO health_profile_history (user_id, profile_snapshot, source_type, recorded_at) SELECT profile.user_id, to_jsonb(profile) - 'user_id' - 'created_at' - 'updated_at', 'baseline', profile.updated_at FROM health_profiles profile WHERE NOT EXISTS (SELECT 1 FROM health_profile_history history WHERE history.user_id = profile.user_id)")
        conn.execute("INSERT INTO goal_history (user_id, goal_id, event_type, goal_snapshot, recorded_at) SELECT goal.user_id, goal.id, 'baseline', to_jsonb(goal) - 'user_id' - 'created_at', now() FROM goals goal WHERE NOT EXISTS (SELECT 1 FROM goal_history history WHERE history.goal_id = goal.id)")
        seed_metric_ids = [row["id"] for row in SEED_DATA.get("health_metrics", [])]
        if seed_metric_ids:
            conn.execute("UPDATE health_metrics SET source_type = 'seed' WHERE id::text = ANY(%s)", (seed_metric_ids,))
            conn.execute("UPDATE health_metrics SET source_type = 'calculation' WHERE activity_sessions IS NOT NULL AND NOT (id::text = ANY(%s))", (seed_metric_ids,))
            seed_activity_ids = [row["id"] for row in SEED_DATA.get("activity_logs", [])]
            seed_habit_ids = [row["id"] for row in SEED_DATA.get("habit_logs", [])]
            for user_id in {row["user_id"] for row in SEED_DATA.get("health_metrics", [])}:
                old_seed_snapshots = conn.execute(
                    "SELECT EXISTS (SELECT 1 FROM health_metrics WHERE user_id = %s AND source_type = 'seed' AND COALESCE(change_snapshot->>'seedVersion', '') <> '3') OR EXISTS (SELECT 1 FROM activity_logs WHERE user_id = %s AND id::text = ANY(%s) AND COALESCE(metric_snapshot->>'seedVersion', '') <> '3') OR EXISTS (SELECT 1 FROM habit_logs WHERE user_id = %s AND id::text = ANY(%s) AND COALESCE(metric_snapshot->>'seedVersion', '') <> '3') OR EXISTS (SELECT 1 FROM goal_history WHERE user_id = %s AND goal_id::text = ANY(%s) AND event_type = 'created' AND COALESCE(change_snapshot->>'seedVersion', '') <> '3') AS found",
                    (user_id, user_id, seed_activity_ids, user_id, seed_habit_ids, user_id, seed_goal_ids),
                ).fetchone()["found"]
                if old_seed_snapshots:
                    recalculate_seed_snapshots[user_id] = True
            conn.execute("UPDATE goal_history history SET recorded_at = goal.created_at, event_type = 'created' FROM goals goal WHERE history.goal_id = goal.id AND history.goal_id::text = ANY(%s) AND history.event_type IN ('baseline', 'created')", (seed_goal_ids,))
            conn.execute("UPDATE goal_history history SET goal_snapshot = to_jsonb(goal) - 'user_id' - 'created_at' FROM goals goal WHERE history.goal_id = goal.id AND history.goal_id::text = ANY(%s) AND history.event_type = 'created' AND history.recorded_at = goal.created_at", (seed_goal_ids,))
            seed_user_ids = list({row["user_id"] for row in SEED_DATA.get("health_metrics", [])})
            for user_id in seed_user_ids:
                profile = conn.execute("SELECT * FROM health_profiles WHERE user_id = %s", (user_id,)).fetchone() or {}
                goals = conn.execute("SELECT topic, metric, component_key, direction, start_value, target_value, status, created_at FROM goals WHERE user_id = %s", (user_id,)).fetchall()
                timeline = [{**dict(row), "snapshot_at": row["created_at"], "source_table": "health_metrics"} for row in conn.execute("SELECT id, recorded_at, created_at, weight_kg FROM health_metrics WHERE id::text = ANY(%s) AND user_id = %s", (seed_metric_ids, user_id)).fetchall()]
                for row in conn.execute("SELECT id, performed_at AS recorded_at, created_at FROM activity_logs WHERE user_id = %s AND id::text = ANY(%s)", (user_id, seed_activity_ids)).fetchall():
                    latest_weight = conn.execute("SELECT weight_kg FROM health_metrics WHERE user_id = %s AND source_type = 'seed' AND created_at <= %s ORDER BY created_at DESC LIMIT 1", (user_id, row["created_at"])).fetchone()
                    timeline.append({**dict(row), "snapshot_at": row["created_at"], "weight_kg": latest_weight["weight_kg"] if latest_weight else profile.get("initial_weight_kg") or profile.get("weight_kg"), "source_table": "activity_logs"})
                for row in conn.execute("SELECT id, logged_at AS recorded_at, created_at FROM habit_logs WHERE user_id = %s AND id::text = ANY(%s)", (user_id, seed_habit_ids)).fetchall():
                    latest_weight = conn.execute("SELECT weight_kg FROM health_metrics WHERE user_id = %s AND source_type = 'seed' AND created_at <= %s ORDER BY created_at DESC LIMIT 1", (user_id, row["created_at"])).fetchone()
                    timeline.append({**dict(row), "snapshot_at": row["created_at"], "weight_kg": latest_weight["weight_kg"] if latest_weight else profile.get("initial_weight_kg") or profile.get("weight_kg"), "source_table": "habit_logs"})
                for row in conn.execute("SELECT history.id, history.recorded_at FROM goal_history history JOIN goals goal ON goal.id = history.goal_id WHERE history.user_id = %s AND history.goal_id::text = ANY(%s) AND history.event_type = 'created' AND history.recorded_at = goal.created_at", (user_id, seed_goal_ids)).fetchall():
                    latest_weight = conn.execute("SELECT weight_kg FROM health_metrics WHERE user_id = %s AND source_type = 'seed' AND recorded_at <= %s ORDER BY recorded_at DESC LIMIT 1", (user_id, row["recorded_at"])).fetchone()
                    timeline.append({**dict(row), "snapshot_at": row["recorded_at"], "weight_kg": latest_weight["weight_kg"] if latest_weight else profile.get("initial_weight_kg") or profile.get("weight_kg"), "source_table": "goal_history"})
                initial_weight = float(profile.get("initial_weight_kg") or profile.get("weight_kg") or 0)
                initial_height = float(profile.get("height_cm") or 0)
                initial_bmi = round(initial_weight / ((initial_height / 100) ** 2), 1) if initial_height and initial_weight else 0
                initial_bmi_score = round(max(0, 100 - abs(initial_bmi - 21.75) * 5))
                initial_components = {"bmi": initial_bmi_score, "activity": 0, "progress": 50, "habits": 0}
                previous_snapshot = {
                    "wellness_score": round(initial_bmi_score * 0.3 + 50 * 0.2),
                    "score_components": initial_components,
                    "goal_progress": [],
                }
                previous_week_start = None
                for metric in sorted(timeline, key=lambda row: (row["snapshot_at"], row["source_table"], str(row["id"]))):
                    snapshot_at = metric["snapshot_at"]
                    week_start = conn.execute("SELECT date_trunc('week', %s::timestamptz) AS start", (snapshot_at,)).fetchone()["start"]
                    week_end = conn.execute("SELECT %s::timestamptz + interval '1 week' AS end", (week_start,)).fetchone()["end"]
                    weekly = conn.execute("SELECT COUNT(*) AS sessions, COALESCE(SUM(duration_minutes), 0) AS minutes FROM activity_logs WHERE user_id = %s AND created_at <= %s AND performed_at >= %s AND performed_at < %s", (user_id, snapshot_at, week_start, week_end)).fetchone()
                    habits = conn.execute("SELECT habit_type, AVG(value) AS average FROM habit_logs WHERE user_id = %s AND created_at <= %s GROUP BY habit_type", (user_id, snapshot_at)).fetchall()
                    habit_values = {row["habit_type"]: float(row["average"]) for row in habits}
                    active_goals = [goal for goal in goals if goal["status"] == "active" and goal["created_at"] <= snapshot_at]
                    goal_progress = []
                    categories = [
                        ("weight_loss", "Weight loss", ["weight_kg"], [1]),
                        ("muscle_gain", "Muscle gain", ["strength_pushups", "strength_squats"], [0.5, 0.5]),
                        ("endurance", "Endurance", ["endurance_run_minutes", "endurance_walk_minutes"], [0.5, 0.5]),
                        ("activity_level", "Activity level", ["weekly_activity_sessions", "weekly_activity_minutes"], [0.5, 0.5]),
                        ("habits", "Habits", ["sleep_hours", "water_glasses", "outdoor_minutes", "meditation_minutes"], [0.25, 0.25, 0.25, 0.25]),
                    ]
                    defaults = {"sleep_hours": 8, "water_glasses": 8, "outdoor_minutes": 30, "meditation_minutes": 15}
                    for category, label, names, weights in categories:
                        category_goals = [goal for goal in active_goals if goal["topic"] == category and (goal["component_key"] or goal["metric"]) in names]
                        if not category_goals:
                            continue
                        parts = []
                        for goal in category_goals:
                            name = goal["component_key"] or goal["metric"]
                            start, target = float(goal["start_value"]), float(goal["target_value"])
                            if name == "weight_kg":
                                start = float(profile.get("initial_weight_kg") or start)
                                current = float(metric["weight_kg"] or start)
                                span = start - target
                                progress = (start - current) / span * 100 if span else 100
                            elif name in ("strength_pushups", "strength_squats", "endurance_run_minutes", "endurance_walk_minutes"):
                                current = float(profile.get(name) if profile.get(name) is not None else start)
                                span = target - start
                                progress = (current - start) / span * 100 if span else (100 if current >= target else 0)
                            elif name == "weekly_activity_sessions":
                                current, progress, start = float(weekly["sessions"]), float(weekly["sessions"]) / target * 100 if target else 100, 0
                            elif name == "weekly_activity_minutes":
                                current, progress, start = float(weekly["minutes"]), float(weekly["minutes"]) / target * 100 if target else 100, 0
                            else:
                                current = habit_values.get(name, 0)
                                target = float(next((item["target_value"] for item in category_goals if (item["component_key"] or item["metric"]) == name), defaults[name]))
                                progress, start = current / target * 100 if target else 100, 0
                            parts.append({"metric": name, "current": current, "start": start, "target": target, "progress": max(0, min(100, progress)), "weight": weights[names.index(name)]})
                        goal_progress.append({"key": category, "label": label, "progress": round(sum(part["progress"] * part["weight"] for part in parts)), "parts": parts})
                    historical_weight = float(metric.get("weight_kg") or profile.get("weight_kg") or 0)
                    height = float(profile.get("height_cm") or 0)
                    bmi = round(historical_weight / ((height / 100) ** 2), 1) if height and historical_weight else 0
                    bmi_score = round(max(0, 100 - abs(bmi - 21.75) * 5))
                    activity_score = round(min(100, float(weekly["sessions"]) / 5 * 100))
                    habit_targets = {"sleep_hours": 8, "water_glasses": 8, "outdoor_minutes": 30, "meditation_minutes": 15}
                    for goal in active_goals:
                        key = goal["component_key"] or goal["metric"]
                        if goal["topic"] == "habits" and key in habit_targets:
                            habit_targets[key] = float(goal["target_value"])
                    habits_score = round(sum(min(100, habit_values.get(key, 0) / target * 100) for key, target in habit_targets.items()) / 4)
                    progress_values = [part["progress"] for group in goal_progress for part in group["parts"]]
                    progress_score = round(sum(progress_values) / len(progress_values)) if progress_values else 50
                    score_components = {"bmi": bmi_score, "activity": activity_score, "progress": progress_score, "habits": habits_score}
                    wellness_score = round(bmi_score * 0.3 + activity_score * 0.3 + progress_score * 0.2 + habits_score * 0.2)
                    bmi_class = "underweight" if bmi < 18.5 else "normal" if bmi < 25 else "overweight" if bmi < 30 else "obese"
                    snapshot = {"wellness_score": wellness_score, "score_components": score_components, "goal_progress": goal_progress}
                    comparison_snapshot = previous_snapshot
                    if comparison_snapshot and previous_week_start != week_start:
                        # Compare week-based activity values inside the new week to avoid a false Monday drop
                        before_week = conn.execute("SELECT COUNT(*) AS sessions, COALESCE(SUM(duration_minutes), 0) AS minutes FROM activity_logs WHERE user_id = %s AND created_at < %s AND performed_at >= %s AND performed_at < %s", (user_id, snapshot_at, week_start, week_end)).fetchone()
                        comparison_snapshot = {**previous_snapshot, "score_components": dict(previous_snapshot["score_components"]), "goal_progress": [dict(group, parts=[dict(part) for part in group["parts"]]) for group in previous_snapshot["goal_progress"]]}
                        comparison_snapshot["score_components"]["activity"] = round(min(100, float(before_week["sessions"]) / 5 * 100))
                        for group in comparison_snapshot["goal_progress"]:
                            if group["key"] == "activity_level":
                                for part in group["parts"]:
                                    current = float(before_week["sessions"] if part["metric"] == "weekly_activity_sessions" else before_week["minutes"])
                                    part["current"] = current
                                    part["progress"] = max(0, min(100, current / part["target"] * 100 if part["target"] else 100))
                                group["progress"] = round(sum(part["progress"] * part["weight"] for part in group["parts"]))
                        prior_progress = [part["progress"] for group in comparison_snapshot["goal_progress"] for part in group["parts"]]
                        comparison_snapshot["score_components"]["progress"] = round(sum(prior_progress) / len(prior_progress)) if prior_progress else 50
                        prior_components = comparison_snapshot["score_components"]
                        comparison_snapshot["wellness_score"] = round(prior_components["bmi"] * 0.3 + prior_components["activity"] * 0.3 + prior_components["progress"] * 0.2 + prior_components["habits"] * 0.2)
                    changes = {**seed_snapshot_changes(comparison_snapshot or {}, snapshot), "seedVersion": 3}
                    if metric["source_table"] == "health_metrics":
                        force_seed_refresh = recalculate_seed_snapshots.get(user_id, False)
                        conn.execute("UPDATE health_metrics SET height_cm = %s, activity_sessions = %s, bmi = %s, bmi_class = %s, wellness_score = %s, score_components = %s, goal_progress_snapshot = %s, change_snapshot = %s WHERE id = %s AND (%s OR goal_progress_snapshot IS NULL OR goal_progress_snapshot = '[]'::jsonb)", (height or None, weekly["sessions"], bmi, bmi_class, wellness_score, Jsonb(score_components), Jsonb(goal_progress), Jsonb(changes), metric["id"], force_seed_refresh))
                    else:
                        if metric["source_table"] == "goal_history":
                            conn.execute("UPDATE goal_history SET change_snapshot = %s, snapshot_at = recorded_at WHERE id = %s AND (%s OR change_snapshot IS NULL)", (Jsonb(changes), metric["id"], recalculate_seed_snapshots.get(user_id, False)))
                        else:
                            conn.execute(sql.SQL("UPDATE {} SET metric_snapshot = %s WHERE id = %s AND (%s OR metric_snapshot IS NULL)").format(sql.Identifier(metric["source_table"])), (Jsonb(changes), metric["id"], recalculate_seed_snapshots.get(user_id, False)))
                    previous_snapshot = snapshot
                    previous_week_start = week_start
