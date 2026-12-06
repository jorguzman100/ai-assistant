# Create the schema and seed data together in one startup transaction
import re

from psycopg.types.json import Jsonb

from app.database.db import get_conn
from app.config import APP_ENV, AUTH_SECRET, DATA_ENCRYPTION_KEY


# Keep achievement descriptions in the database while user awards come from live records
ACHIEVEMENT_DEFINITIONS = [
    ("wellness_70", "Wellness 70", "Reach wellness score 70", "🌟", "general", 70),
    ("healthy_bmi", "Healthy BMI", "Enter the healthy BMI range", "⚖️", "bmi", 25),
    ("active_5", "Active 5", "5 activity days in one week", "🏃", "activity", 5),
    ("first_goal", "First Goal", "Reach your first goal milestone", "🎯", "goals", 1),
    ("hydrated", "Hydration Hero", "Log 8+ glasses for 3 days", "💧", "lifestyle", 3),
    ("streak_3", "3-Day Streak", "Log something 3 days in a row", "🔥", "general", 3),
    ("streak_7", "7-Day Streak", "Log something 7 days in a row", "⚡", "general", 7),
    ("run_25", "Runner 25", "Run 25 minutes continuously", "🏃‍♀️", "activity", 25),
    ("zen_10", "Zen 10", "Log 10 meditation sessions", "🧘", "lifestyle", 10),
    ("sleep_well", "Sleep Well", "Log 8+ hours for 5 days", "😴", "lifestyle", 5),
    ("consistent_2w", "Consistent", "2 weeks of regular logging", "📅", "general", 14),
]


# Create the PostgreSQL tables used by the app
SCHEMA_SQL = """
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE EXTENSION IF NOT EXISTS citext;

CREATE EXTENSION IF NOT EXISTS vector;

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
    totp_encryption_version smallint NOT NULL DEFAULT 1,
    totp_enabled boolean NOT NULL DEFAULT false,
    display_name text,
    unit_preference text NOT NULL DEFAULT 'metric',
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    last_login_at timestamptz
);

ALTER TABLE users ADD COLUMN IF NOT EXISTS totp_encryption_version smallint NOT NULL DEFAULT 1;
ALTER TABLE users ADD COLUMN IF NOT EXISTS demo_seed_version integer;

CREATE TABLE IF NOT EXISTS conversation_sessions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    last_ai_provider text,
    last_ai_model text,
    last_response_time_ms integer,
    last_total_tokens integer,
    context_summary text,
    context_summary_through_message_id uuid,
    context_summary_privacy_updated_at timestamptz
);

ALTER TABLE conversation_sessions ADD COLUMN IF NOT EXISTS last_ai_provider text;
ALTER TABLE conversation_sessions ADD COLUMN IF NOT EXISTS last_ai_model text;
ALTER TABLE conversation_sessions ADD COLUMN IF NOT EXISTS last_response_time_ms integer;
ALTER TABLE conversation_sessions ADD COLUMN IF NOT EXISTS last_total_tokens integer;
ALTER TABLE conversation_sessions ADD COLUMN IF NOT EXISTS context_summary text;
ALTER TABLE conversation_sessions ADD COLUMN IF NOT EXISTS context_summary_through_message_id uuid;
ALTER TABLE conversation_sessions ADD COLUMN IF NOT EXISTS context_summary_privacy_updated_at timestamptz;

CREATE INDEX IF NOT EXISTS conversation_sessions_user_updated_idx
    ON conversation_sessions (user_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS conversation_messages (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    session_id uuid NOT NULL REFERENCES conversation_sessions(id) ON DELETE CASCADE,
    role text NOT NULL CHECK (role IN ('user', 'assistant')),
    content text NOT NULL,
    presentation_metadata text,
    created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE conversation_messages ADD COLUMN IF NOT EXISTS presentation_metadata text;

CREATE INDEX IF NOT EXISTS conversation_messages_session_created_idx
    ON conversation_messages (session_id, created_at, id);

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

-- Keep the AI field choices available in settings and validate them from one catalog
INSERT INTO ai_field_catalog (field_name, description, is_pii) VALUES
    ('age', 'Age in years; never shared with AI', true),
    ('gender', 'Self-reported gender; never shared with AI', true),
    ('height_cm', 'Current height in centimeters', false),
    ('weight_kg', 'Current weight in kilograms', false),
    ('occupation_type', 'Occupation activity type', false),
    ('activity_level', 'Self-reported activity level', false),
    ('weekly_activity_frequency', 'Current weekly activity frequency from zero to seven days', false),
    ('fitness_assessment', 'Exercise types, session duration, fitness level, environment, time, endurance, and strength', false),
    ('dietary_preferences', 'Dietary preferences', false),
    ('dietary_restrictions', 'Dietary restrictions', false),
    ('health_limitations', 'Health limitations that recommendations must respect', false),
    ('habit_targets', 'Sleep, stress, water, calm, meditation, outdoor, walking, and meal targets', false),
    ('goals', 'Stated fitness goals, targets, progress, and milestones', false),
    ('metric_history', 'Timestamped historical health metrics in standard units', false),
    ('activity_history', 'Timestamped activity types, intensity, and duration', false),
    ('habit_history', 'Timestamped sleep, water, meditation, outdoor, walking, and calm logs', false),
    ('wellness_analytics', 'BMI classification, wellness scores, components, and goal proximity', false),
    ('nutrition_history', 'Nutrition logs, calorie and macronutrient targets, and micronutrient intake', true),
    ('notes', 'Free-text notes; never shared with AI', true)
ON CONFLICT (field_name) DO UPDATE SET description = EXCLUDED.description, is_pii = EXCLUDED.is_pii;

DELETE FROM ai_field_catalog WHERE field_name IN ('preferences', 'restrictions', 'fitness_profile');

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
    age text,
    gender text,
    initial_age text,
    initial_gender text,
    initial_height_cm text,
    initial_weight_kg text,
    initial_activity_level text,
    initial_weekly_activity_sessions text,
    initial_endurance_run_minutes text,
    initial_endurance_walk_minutes text,
    initial_strength_pushups text,
    initial_strength_squats text,
    height_cm text,
    weight_kg text,
    target_weight_kg text,
    occupation_type text,
    activity_level text,
    weekly_activity_sessions text,
    avg_session_length text,
    fitness_level text,
    endurance_run_minutes text,
    endurance_walk_minutes text,
    strength_pushups text,
    strength_squats text,
    preferred_environment text,
    preferred_time_of_day text,
    exercise_types text,
    avg_sleep_hours text,
    stress_baseline text,
    water_goal_glasses text,
    calm_minutes text,
    meditation_minutes text,
    outdoor_minutes text,
    walking_minutes text,
    dietary_preferences text,
    dietary_restrictions text,
    health_limitations text,
    meals_per_day text,
    extra text,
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
    profile_snapshot text NOT NULL,
    source_type text NOT NULL DEFAULT 'profile',
    change_snapshot text,
    snapshot_at timestamptz,
    recorded_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE health_profile_history ADD COLUMN IF NOT EXISTS source_type text NOT NULL DEFAULT 'profile';
ALTER TABLE health_profile_history ADD COLUMN IF NOT EXISTS change_snapshot text;
ALTER TABLE health_profile_history ADD COLUMN IF NOT EXISTS snapshot_at timestamptz;
UPDATE health_profile_history SET snapshot_at = recorded_at WHERE change_snapshot IS NOT NULL AND snapshot_at IS NULL;

CREATE INDEX IF NOT EXISTS health_profile_history_user_id_recorded_at_idx ON health_profile_history (user_id, recorded_at);

CREATE TABLE IF NOT EXISTS health_metrics (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES users(id),
    recorded_at timestamptz NOT NULL DEFAULT now(),
    weight_kg text,
    height_cm text,
    activity_sessions text,
    session_minutes text,
    bmi text,
    bmi_class text,
    wellness_score text,
    score_components text,
    source_type text NOT NULL DEFAULT 'weight',
    goal_progress_snapshot text,
    change_snapshot text,
    note text,
    is_milestone text NOT NULL DEFAULT 'false',
    created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE health_metrics ADD COLUMN IF NOT EXISTS source_type text NOT NULL DEFAULT 'weight';
ALTER TABLE health_metrics ADD COLUMN IF NOT EXISTS goal_progress_snapshot text;
ALTER TABLE health_metrics ADD COLUMN IF NOT EXISTS change_snapshot text;

CREATE INDEX IF NOT EXISTS health_metrics_user_id_recorded_at_idx ON health_metrics (user_id, recorded_at);

CREATE TABLE IF NOT EXISTS activity_logs (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES users(id),
    activity_type text NOT NULL,
    intensity text NOT NULL,
    duration_minutes text NOT NULL,
    performed_at timestamptz NOT NULL,
    note text,
    metric_snapshot text,
    created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE activity_logs ADD COLUMN IF NOT EXISTS metric_snapshot text;

CREATE INDEX IF NOT EXISTS activity_logs_user_id_performed_at_idx ON activity_logs (user_id, performed_at);

CREATE TABLE IF NOT EXISTS habit_logs (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES users(id),
    habit_type text NOT NULL,
    value text NOT NULL,
    unit text NOT NULL,
    logged_at timestamptz NOT NULL,
    note text,
    metric_snapshot text,
    created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE habit_logs ADD COLUMN IF NOT EXISTS metric_snapshot text;

CREATE INDEX IF NOT EXISTS habit_logs_user_id_habit_type_logged_at_idx ON habit_logs (user_id, habit_type, logged_at);

CREATE TABLE IF NOT EXISTS goals (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES users(id),
    topic text NOT NULL,
    metric text NOT NULL,
    component_key text,
    direction text NOT NULL,
    start_value text NOT NULL,
    target_value text NOT NULL,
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
    goal_snapshot text NOT NULL,
    change_snapshot text,
    snapshot_at timestamptz,
    recorded_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE goal_history ADD COLUMN IF NOT EXISTS change_snapshot text;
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

CREATE TABLE IF NOT EXISTS recipes (
    id text PRIMARY KEY,
    title text NOT NULL,
    native_title text,
    country_code text,
    cuisine text,
    category text,
    meal_type text,
    servings numeric(6,2) NOT NULL CHECK (servings > 0),
    summary text,
    prep_minutes integer,
    cook_minutes integer,
    total_minutes integer,
    difficulty text,
    dietary_tags text[] NOT NULL DEFAULT '{}',
    source_url text NOT NULL,
    source_license text NOT NULL,
    source_attribution text NOT NULL,
    source_nutrition_per_serving jsonb,
    calculated_nutrition_per_serving jsonb,
    glycemic_index numeric(5,2),
    antioxidant_profile jsonb,
    nutrient_density_score numeric(5,2),
    processing_level text,
    environmental_impact jsonb,
    satiety_index numeric(5,2),
    assumptions jsonb NOT NULL DEFAULT '{}'::jsonb,
    embedding vector(1536),
    embedding_model text,
    embedding_source_hash text,
    image_url text,
    image_author text,
    image_license text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE recipes ADD COLUMN IF NOT EXISTS calculated_nutrition_per_serving jsonb;
ALTER TABLE recipes ADD COLUMN IF NOT EXISTS glycemic_index numeric(5,2);
ALTER TABLE recipes ADD COLUMN IF NOT EXISTS antioxidant_profile jsonb;
ALTER TABLE recipes ADD COLUMN IF NOT EXISTS nutrient_density_score numeric(5,2);
ALTER TABLE recipes ADD COLUMN IF NOT EXISTS processing_level text;
ALTER TABLE recipes ADD COLUMN IF NOT EXISTS environmental_impact jsonb;
ALTER TABLE recipes ADD COLUMN IF NOT EXISTS satiety_index numeric(5,2);
ALTER TABLE recipes ADD COLUMN IF NOT EXISTS assumptions jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE recipes ADD COLUMN IF NOT EXISTS embedding vector(1536);
ALTER TABLE recipes ADD COLUMN IF NOT EXISTS embedding_model text;
ALTER TABLE recipes ADD COLUMN IF NOT EXISTS embedding_source_hash text;

CREATE INDEX IF NOT EXISTS recipes_cuisine_idx ON recipes (cuisine);
CREATE INDEX IF NOT EXISTS recipes_category_idx ON recipes (category);

CREATE TABLE IF NOT EXISTS ingredients (
    id text PRIMARY KEY,
    name text NOT NULL,
    aliases text[] NOT NULL DEFAULT '{}',
    shopping_category text,
    allergen_tags text[] NOT NULL DEFAULT '{}',
    allergen_status text NOT NULL DEFAULT 'unknown' CHECK (allergen_status IN ('known', 'unknown')),
    nutrition_profile jsonb NOT NULL DEFAULT '{}'::jsonb,
    embedding vector(1536),
    embedding_model text,
    embedding_source_hash text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS recipe_ingredients (
    recipe_id text NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
    line_number smallint NOT NULL,
    ingredient_id text NOT NULL REFERENCES ingredients(id),
    name text NOT NULL,
    source_quantity numeric(12,4),
    source_unit text,
    quantity_metric numeric(12,4) CHECK (quantity_metric IS NULL OR quantity_metric > 0),
    unit_metric text CHECK (unit_metric IS NULL OR unit_metric IN ('g', 'ml')),
    scaling text,
    note text,
    quantity_status text NOT NULL DEFAULT 'unresolved',
    included_in_nutrition boolean NOT NULL DEFAULT true,
    PRIMARY KEY (recipe_id, line_number)
);

CREATE INDEX IF NOT EXISTS recipe_ingredients_ingredient_idx ON recipe_ingredients (ingredient_id);

CREATE TABLE IF NOT EXISTS nutrition_logs (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    recipe_id text NOT NULL REFERENCES recipes(id),
    meal_type text NOT NULL CHECK (meal_type IN ('breakfast', 'lunch', 'dinner', 'snack')),
    servings numeric(6,2) NOT NULL CHECK (servings > 0),
    logged_at timestamptz NOT NULL,
    nutrition_data jsonb NOT NULL,
    metric_snapshot text,
    created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE nutrition_logs ADD COLUMN IF NOT EXISTS metric_snapshot text;

CREATE INDEX IF NOT EXISTS nutrition_logs_user_logged_at_idx ON nutrition_logs (user_id, logged_at);

ALTER TABLE ingredients ADD COLUMN IF NOT EXISTS nutrition_profile jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE ingredients ADD COLUMN IF NOT EXISTS embedding vector(1536);
ALTER TABLE ingredients ADD COLUMN IF NOT EXISTS embedding_model text;
ALTER TABLE ingredients ADD COLUMN IF NOT EXISTS embedding_source_hash text;

ALTER TABLE recipe_ingredients ADD COLUMN IF NOT EXISTS included_in_nutrition boolean NOT NULL DEFAULT true;
ALTER TABLE recipe_ingredients ADD COLUMN IF NOT EXISTS allergen_tags text[] NOT NULL DEFAULT '{}';
ALTER TABLE recipe_ingredients ADD COLUMN IF NOT EXISTS allergen_status text NOT NULL DEFAULT 'unknown' CHECK (allergen_status IN ('known', 'unknown'));
ALTER TABLE recipe_ingredients ADD COLUMN IF NOT EXISTS shopping_category text;

ALTER TABLE recipe_ingredients DROP COLUMN IF EXISTS fdc_id;
ALTER TABLE recipe_ingredients DROP COLUMN IF EXISTS fdc_match_status;
DROP TABLE IF EXISTS nutrition_foods;

CREATE TABLE IF NOT EXISTS recipe_steps (
    recipe_id text NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
    step_number smallint NOT NULL,
    instruction text NOT NULL,
    minutes integer,
    ingredient_ids text[] NOT NULL DEFAULT '{}',
    PRIMARY KEY (recipe_id, step_number)
);

CREATE TABLE IF NOT EXISTS community_recipe_reviews (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    recipe_id text NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    rating smallint NOT NULL CHECK (rating BETWEEN 1 AND 5),
    review_text text NOT NULL DEFAULT '',
    status text NOT NULL DEFAULT 'approved' CHECK (status IN ('pending', 'approved', 'rejected')),
    moderated_by uuid REFERENCES users(id) ON DELETE SET NULL,
    moderated_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (recipe_id, user_id)
);

ALTER TABLE community_recipe_reviews ALTER COLUMN status SET DEFAULT 'approved';
CREATE INDEX IF NOT EXISTS community_recipe_reviews_recipe_idx
    ON community_recipe_reviews (recipe_id, rating);

CREATE TABLE IF NOT EXISTS ai_recipe_perspectives (
    id bigserial PRIMARY KEY,
    recipe_id text NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
    focus text NOT NULL,
    perspective text NOT NULL,
    rating smallint CHECK (rating BETWEEN 1 AND 5),
    ai_metadata jsonb NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE ai_recipe_perspectives ADD COLUMN IF NOT EXISTS rating smallint CHECK (rating BETWEEN 1 AND 5);

CREATE INDEX IF NOT EXISTS ai_recipe_perspectives_recipe_created_idx
    ON ai_recipe_perspectives (recipe_id, created_at DESC);

CREATE TABLE IF NOT EXISTS user_generated_recipes (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    recipe_data jsonb NOT NULL,
    nutrition_data jsonb NOT NULL,
    source_recipe_ids text[] NOT NULL DEFAULT '{}',
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS user_generated_recipes_user_created_idx ON user_generated_recipes (user_id, created_at DESC);

ALTER TABLE nutrition_logs ADD COLUMN IF NOT EXISTS generated_recipe_id uuid REFERENCES user_generated_recipes(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS meal_plans (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    duration text NOT NULL CHECK (duration IN ('daily', 'weekly')),
    start_date date NOT NULL,
    plan_data jsonb NOT NULL,
    nutritional_balance_score numeric(5,2),
    diversity_index numeric(5,2),
    micronutrient_coverage jsonb,
    weekly_trends jsonb,
    sustainability_metrics jsonb,
    created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE nutrition_logs ADD COLUMN IF NOT EXISTS meal_plan_id uuid REFERENCES meal_plans(id) ON DELETE SET NULL;
ALTER TABLE nutrition_logs ADD COLUMN IF NOT EXISTS plan_slot_key text;
CREATE UNIQUE INDEX IF NOT EXISTS nutrition_logs_plan_slot_idx ON nutrition_logs (meal_plan_id, plan_slot_key) WHERE meal_plan_id IS NOT NULL AND plan_slot_key IS NOT NULL;

ALTER TABLE meal_plans ADD COLUMN IF NOT EXISTS nutritional_balance_score numeric(5,2);
ALTER TABLE meal_plans ADD COLUMN IF NOT EXISTS diversity_index numeric(5,2);
ALTER TABLE meal_plans ADD COLUMN IF NOT EXISTS micronutrient_coverage jsonb;
ALTER TABLE meal_plans ADD COLUMN IF NOT EXISTS weekly_trends jsonb;
ALTER TABLE meal_plans ADD COLUMN IF NOT EXISTS sustainability_metrics jsonb;

CREATE INDEX IF NOT EXISTS meal_plans_user_created_idx ON meal_plans (user_id, created_at DESC);

DELETE FROM nutrition_logs nl
USING meal_plans old_plan
WHERE nl.meal_plan_id = old_plan.id
  AND nl.user_id = old_plan.user_id
  AND nl.plan_slot_key IS NOT NULL
  AND EXISTS (
      SELECT 1
      FROM meal_plans new_plan
      CROSS JOIN LATERAL jsonb_array_elements(COALESCE(new_plan.plan_data->'days', '[]'::jsonb)) AS day_row(day_data)
      CROSS JOIN LATERAL jsonb_array_elements(COALESCE(day_row.day_data->'meals', '[]'::jsonb)) AS meal_row(meal_data)
      WHERE new_plan.user_id = old_plan.user_id
        AND new_plan.created_at > old_plan.created_at
        AND meal_row.meal_data->>'slot_key' = nl.plan_slot_key
        AND COALESCE(meal_row.meal_data->>'recipe_id', '') <> COALESCE(nl.generated_recipe_id::text, nl.recipe_id)
  );

CREATE TABLE IF NOT EXISTS meal_plan_shopping_lists (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    plan_id uuid NOT NULL REFERENCES meal_plans(id) ON DELETE CASCADE,
    scope text NOT NULL CHECK (scope IN ('plan', 'day', 'meal')),
    scope_key text NOT NULL,
    list_data jsonb NOT NULL,
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (user_id, plan_id, scope_key)
);

ALTER TABLE meal_plan_shopping_lists DROP CONSTRAINT IF EXISTS meal_plan_shopping_lists_scope_check;
ALTER TABLE meal_plan_shopping_lists ADD CONSTRAINT meal_plan_shopping_lists_scope_check CHECK (scope IN ('plan', 'day', 'meal'));

CREATE INDEX IF NOT EXISTS meal_plan_shopping_lists_user_plan_idx ON meal_plan_shopping_lists (user_id, plan_id);
    """


# Remove old AI links and note payloads without changing database columns
def clean_ai_value(value, remove_notes=False, remove_links=False):
    if isinstance(value, dict):
        return {
            key: clean_ai_value(item, remove_notes, remove_links)
            for key, item in value.items()
            if key not in {"reference_label", "reference_url"}
            and key != "raw_response"
            and not (remove_notes and key.lower() in {"note", "notes"})
        }
    if isinstance(value, list):
        return [clean_ai_value(item, remove_notes, remove_links) for item in value]
    if isinstance(value, str) and remove_links:
        value = re.sub(r"\[([^\]]+)\]\(https?://[^)]+\)", r"\1", value, flags=re.IGNORECASE)
        return re.sub(r"(?:https?://|www\.)\S+", "", value, flags=re.IGNORECASE).strip()
    return value


# Create the schema before loading the catalog and local demo account
def bootstrap():
    with get_conn() as conn:
        conn.execute(SCHEMA_SQL)
        for achievement in ACHIEVEMENT_DEFINITIONS:
            conn.execute(
                "INSERT INTO achievements (code, title, description, icon, topic, threshold) VALUES (%s, %s, %s, %s, %s, %s) ON CONFLICT (code) DO UPDATE SET title = EXCLUDED.title, description = EXCLUDED.description, icon = EXCLUDED.icon, topic = EXCLUDED.topic, threshold = EXCLUDED.threshold",
                achievement,
            )
        conn.execute("UPDATE ai_field_catalog SET description = 'Free-text notes; never shared with AI', is_pii = true WHERE field_name = 'notes'")
        conn.execute("UPDATE privacy_settings SET allow_notes_in_ai = false, ai_allowed_fields = array_remove(ai_allowed_fields, 'notes') WHERE allow_notes_in_ai OR 'notes' = ANY(ai_allowed_fields)")
        for row in conn.execute("SELECT id, request_payload, response_payload, observation, recommendation, impact FROM ai_insights").fetchall():
            request_payload = clean_ai_value(row["request_payload"], remove_notes=True)
            response_payload = clean_ai_value(row["response_payload"], remove_notes=True, remove_links=True)
            observation = clean_ai_value(row["observation"], remove_links=True)
            recommendation = clean_ai_value(row["recommendation"], remove_links=True)
            impact = clean_ai_value(row["impact"], remove_links=True)
            if (request_payload, response_payload, observation, recommendation, impact) != (
                row["request_payload"], row["response_payload"], row["observation"], row["recommendation"], row["impact"]
            ):
                conn.execute(
                    "UPDATE ai_insights SET request_payload = %s, response_payload = %s, observation = %s, recommendation = %s, impact = %s WHERE id = %s",
                    (Jsonb(request_payload), Jsonb(response_payload), observation, recommendation, impact, row["id"]),
                )
        for row in conn.execute("SELECT id, title, body FROM ai_recommendations").fetchall():
            title = clean_ai_value(row["title"], remove_links=True)
            body = clean_ai_value(row["body"], remove_links=True)
            if title != row["title"] or body != row["body"]:
                conn.execute("UPDATE ai_recommendations SET title = %s, body = %s WHERE id = %s", (title, body, row["id"]))
        conn.execute(
            "UPDATE users SET totp_secret_enc = pgp_sym_encrypt(pgp_sym_decrypt(totp_secret_enc, %s), %s), totp_encryption_version = 2 WHERE totp_secret_enc IS NOT NULL AND totp_encryption_version = 1",
            (AUTH_SECRET, DATA_ENCRYPTION_KEY),
        )

    from app.database.seed import seed_demo_user, seed_recipe_catalog

    seed_recipe_catalog()
    if APP_ENV == "development":
        seed_demo_user()
