# Seed the shared recipe catalog, then rebuild the demo account through live handlers
import gzip
import json
import re
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from pathlib import Path

from psycopg.types.json import Jsonb

from app.database.db import encrypt_value, get_conn
from app.nutrition import ingredient_grams


DATA_FOLDER = Path(__file__).parent
DEMO_EMAIL = "ana.rivera@example.com"
DEMO_PASSWORD = "demo-password"


# Convert only units that have a direct metric equivalent
def metric_quantity(quantity, unit):
    if not isinstance(quantity, (int, float)) or quantity <= 0:
        return None, None
    if unit == "g":
        return quantity, "g"
    if unit == "kg":
        return quantity * 1000, "g"
    if unit == "ml":
        return quantity, "ml"
    if unit == "l":
        return quantity * 1000, "ml"
    return None, None


# Tag allergens named in source ingredient text and group ingredients for shopping
def ingredient_metadata(names):
    cleaned_names = [re.split(r"\s+(?:for|to serve)\b", name.casefold(), maxsplit=1)[0] for name in names]
    text = " | ".join(cleaned_names)
    tags = set()
    patterns = {
        "milk": r"\b(milk|butter|cheese|cream|yogurt|yoghurt|whey|curd|paneer|ghee|buttermilk|feta|parmesan|mozzarella|ricotta|kefir|labneh|casein|lactose|dairy)\b",
        "egg": r"\b(egg|eggs|mayonnaise|mayo)\b",
        "fish": r"\b(fish|anchov(?:y|ies)|salmon|tuna|cod|haddock|sardine|mackerel|trout|herring|tilapia|swordfish|sea bass|sea bream)\b",
        "shellfish": r"\b(shrimp|prawn|crab|lobster|crayfish|langoustine|clam|mussel|oyster|scallop|cockle|squid|cuttlefish|octopus|conch)\b",
        "crustaceans": r"\b(shrimp|prawn|crab|lobster|crayfish|langoustine)\b",
        "molluscs": r"\b(clam|mussel|oyster|scallop|cockle|squid|cuttlefish|octopus|conch)\b",
        "peanut": r"\b(peanut|peanuts|groundnut|groundnuts)\b",
        "tree_nut": r"\b(almond|hazelnut|walnut|pecan|pistachio|cashew|macadamia|brazil nut|pine nut|candlenut)\b",
        "soy": r"\b(soy|soya|tofu|tempeh|edamame|miso)\b",
        "sesame": r"\b(sesame|tahini)\b",
        "wheat": r"\b(wheat|semolina|couscous|bulgur|bread|pasta|noodle|pastry|panko|breadcrumb|barley|rye|spelt|farro|seitan|malt)\b",
        "gluten": r"\b(wheat|semolina|couscous|bulgur|bread|pasta|noodle|pastry|panko|breadcrumb|barley|rye|spelt|farro|seitan|malt)\b",
        "mustard": r"\b(mustard)\b",
        "celery": r"\b(celery|celeriac)\b",
        "lupin": r"\b(lupin|lupine)\b",
        "sulfites": r"\b(sulfite|sulfites|sulphite|sulphites|metabisulfite|metabisulphite)\b",
    }
    for tag, pattern in patterns.items():
        if re.search(pattern, text):
            tags.add(tag)

    alternative_flour = r"\b(corn|maize|chickpea|cassava|rice|buckwheat|almond|coconut) flour\b|\bcornflour\b|\bcornstarch\b"
    if re.search(r"\bflour\b", text) and not re.search(alternative_flour, text):
        tags.update({"wheat", "gluten"})

    if re.search(r"\b(coconut|almond|oat|soy|soya|rice|hemp) milk\b", text):
        tags.discard("milk")

    parts = re.split(r"\b(?:or|and)\b", text)
    opaque = r"\b(sauce|paste|mix|stock|broth|seasoning|prepared|stuffing|filling|bread|pastry|noodle|pasta|biscuit|cracker|sausage|cake)\b"
    generic_oil_or_fat = any(re.search(r"\b(oil|fat)\b", part) and not re.search(r"\b(olive|sunflower|sesame|mustard|palm|coconut|vegetable|canola|lard|butter|ghee|duck|goose|mutton)\b", part) for part in parts)
    if any(re.search(opaque, part) for part in parts) or generic_oil_or_fat:
        allergen_status = "unknown"
    else:
        allergen_status = "known"

    categories = {
        "condiments_spices": r"\b(sauce|paste|spice|spices|seasoning|powder|vinegar|mustard|curry|stock|broth|syrup|extract|chutney|black pepper|white pepper|peppercorn|ground pepper)\b",
        "produce": r"\b(apple|banana|berry|berries|cabbage|carrot|celery|chili|chilli|cucumber|eggplant|aubergine|garlic|ginger|herb|lettuce|mushroom|onion|orange|pepper|potato|tomato|vegetable|zucchini|courgette|fruit|leaf|leaves)\b",
        "meat_seafood": r"\b(beef|pork|lamb|mutton|chicken|turkey|duck|goat|veal|bacon|sausage|fish|salmon|tuna|cod|shrimp|prawn|crab|lobster|clam|mussel|oyster|squid)\b",
        "dairy_eggs": r"\b(milk|butter|cheese|cream|yogurt|yoghurt|egg|eggs|whey|curd|paneer|ghee|feta|parmesan)\b",
        "grains_bakery": r"\b(rice|wheat|flour|bread|pasta|noodle|oat|barley|rye|cornmeal|cornflour|couscous|bulgur|bun|buns|dough|pastry|tortilla|flatbread)\b",
    }
    name_categories = {
        next((category for category, pattern in categories.items() if re.search(pattern, name.casefold())), "pantry")
        for name in names
    }
    shopping_category = name_categories.pop() if len(name_categories) == 1 else "pantry"
    return sorted(tags), allergen_status, shopping_category


# Import recipe and candidate nutrient data without guessing food matches
def seed_recipe_catalog():
    recipe_data = json.loads((DATA_FOLDER / "recipes.json").read_text(encoding="utf-8"))
    ingredient_fdc_map = json.loads((DATA_FOLDER / "ingredient-fdc-crosswalk.json").read_text(encoding="utf-8"))
    with gzip.open(DATA_FOLDER / "nutrition.json.gz", "rt", encoding="utf-8") as file:
        nutrition_data = json.load(file)

    source_recipes = recipe_data["recipes"]
    if len(source_recipes) < 500:
        raise ValueError("The recipe source has fewer than 500 records")

    country_cuisines = {
        country["code"]: country.get("cuisine", {}).get("en")
        for country in recipe_data.get("countries", [])
    }
    ingredient_names = defaultdict(set)
    for recipe in source_recipes:
        for ingredient in recipe.get("ingredients", []):
            ingredient_names[ingredient["id"]].add(ingredient.get("name", {}).get("en", ingredient["id"]))
    if len(ingredient_names) < 500:
        raise ValueError("The recipe source has fewer than 500 distinct ingredient IDs")

    ingredient_fdc_matches = defaultdict(list)
    for ingredient_id, names in ingredient_names.items():
        for name in names:
            key = re.split(r"\s+(?:for|to serve)\b", name.casefold(), maxsplit=1)[0].strip()
            match = ingredient_fdc_map.get(key)
            if match and match.get("fdc_id") is not None:
                ingredient_fdc_matches[ingredient_id].append(match)
    ingredient_fdc_by_id = {}
    for ingredient_id, matches in ingredient_fdc_matches.items():
        food_ids = {match["fdc_id"] for match in matches}
        if len(food_ids) == 1:
            status = "approximate" if any(match["status"] == "approximate" for match in matches) else "matched"
            ingredient_fdc_by_id[ingredient_id] = {"fdc_id": food_ids.pop(), "status": status}

    food_rows = []
    food_portions = {}
    nutrition_foods = (
        nutrition_data.get("SRLegacyFoods", [])
        + nutrition_data.get("SurveyFoods", [])
        + nutrition_data.get("FoundationFoods", [])
    )
    for food in nutrition_foods:
        nutrients = []
        for item in food.get("nutrients", food.get("foodNutrients", [])):
            nutrient = item.get("nutrient", {})
            if nutrient.get("id") is not None:
                nutrients.append({
                    "id": nutrient["id"],
                    "name": nutrient.get("name"),
                    "unit": nutrient.get("unitName"),
                    "amount": item.get("amount"),
                    "data_points": item.get("dataPoints"),
                    "derivation": (item.get("foodNutrientDerivation") or {}).get("code"),
                })
            elif "id" in item:
                nutrients.append(item)
        portions = food.get("portions", food.get("foodPortions", []))
        food_portions[food["fdcId"]] = portions
        category = food.get("foodCategory")
        if isinstance(category, dict):
            category = category.get("description")
        food_rows.append((
            food["fdcId"],
            food.get("description", ""),
            category,
            food.get("dataType", "SR Legacy"),
            Jsonb(nutrients),
            Jsonb(portions),
            food.get("publicationDate"),
        ))

    if not food_rows:
        raise ValueError("The USDA nutrition file has no food records")

    with get_conn() as conn:
        conn.cursor().executemany(
            "INSERT INTO nutrition_foods (fdc_id, description, food_category, data_type, nutrients, portions, publication_date) "
            "VALUES (%s, %s, %s, %s, %s, %s, %s) ON CONFLICT (fdc_id) DO UPDATE SET "
            "description = EXCLUDED.description, food_category = EXCLUDED.food_category, data_type = EXCLUDED.data_type, "
            "nutrients = EXCLUDED.nutrients, portions = EXCLUDED.portions, publication_date = EXCLUDED.publication_date",
            food_rows,
        )

        for ingredient_id, names in ingredient_names.items():
            ordered_names = sorted(names, key=str.casefold)
            allergen_tags, allergen_status, shopping_category = ingredient_metadata(ordered_names)
            conn.execute(
                "INSERT INTO ingredients (id, name, aliases, allergen_tags, allergen_status, shopping_category) "
                "VALUES (%s, %s, %s, %s, %s, %s) ON CONFLICT (id) DO UPDATE SET "
                "name = EXCLUDED.name, aliases = EXCLUDED.aliases, allergen_tags = EXCLUDED.allergen_tags, "
                "allergen_status = EXCLUDED.allergen_status, shopping_category = EXCLUDED.shopping_category, updated_at = now()",
                (ingredient_id, ordered_names[0], ordered_names[1:], allergen_tags, allergen_status, shopping_category),
            )

        source_url = recipe_data.get("landingPage", "https://theunitools.com/en/data")
        source_license = recipe_data.get("license", "CC BY-SA 4.0")
        source_attribution = recipe_data.get("attribution", "UniTools — theunitools.com")
        for recipe in source_recipes:
            title = recipe.get("name", {}).get("en", recipe["slug"])
            summary = recipe.get("summary", {}).get("en")
            photo = recipe.get("photo") or {}
            conn.execute(
                "INSERT INTO recipes (id, title, native_title, country_code, cuisine, category, meal_type, servings, summary, "
                "prep_minutes, cook_minutes, total_minutes, difficulty, dietary_tags, source_url, source_license, source_attribution, "
                "source_nutrition_per_serving, image_url, image_author, image_license) "
                "VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s) "
                "ON CONFLICT (id) DO UPDATE SET title = EXCLUDED.title, native_title = EXCLUDED.native_title, "
                "country_code = EXCLUDED.country_code, cuisine = EXCLUDED.cuisine, category = EXCLUDED.category, "
                "servings = EXCLUDED.servings, summary = EXCLUDED.summary, prep_minutes = EXCLUDED.prep_minutes, "
                "cook_minutes = EXCLUDED.cook_minutes, total_minutes = EXCLUDED.total_minutes, difficulty = EXCLUDED.difficulty, dietary_tags = EXCLUDED.dietary_tags, "
                "source_url = EXCLUDED.source_url, source_license = EXCLUDED.source_license, source_attribution = EXCLUDED.source_attribution, "
                "source_nutrition_per_serving = EXCLUDED.source_nutrition_per_serving, image_url = EXCLUDED.image_url, "
                "image_author = EXCLUDED.image_author, image_license = EXCLUDED.image_license, updated_at = now()",
                (
                    recipe["slug"], title, recipe.get("nativeName"), recipe.get("country"),
                    country_cuisines.get(recipe.get("country")), recipe.get("category"),
                    recipe.get("category"),
                    recipe.get("baseServings", 1), summary, recipe.get("prepMinutes"), recipe.get("cookMinutes"),
                    (recipe.get("prepMinutes") or 0) + (recipe.get("cookMinutes") or 0), recipe.get("difficulty"),
                    recipe.get("diets", []), source_url, source_license,
                    source_attribution, Jsonb(recipe.get("nutritionPerServing", {})), photo.get("url"),
                    photo.get("author"), photo.get("license"),
                ),
            )

            recipe_ingredients = recipe.get("ingredients", [])
            for line_number, ingredient in enumerate(recipe_ingredients, start=1):
                source_quantity = ingredient.get("quantity")
                source_unit = ingredient.get("unit")
                line_name = ingredient.get("name", {}).get("en", ingredient["id"])
                line_key = re.split(r"\s+(?:for|to serve)\b", line_name.casefold(), maxsplit=1)[0].strip()
                food_match = ingredient_fdc_map.get(line_key)
                if food_match is None:
                    food_match = ingredient_fdc_by_id.get(ingredient["id"])
                quantity_metric, unit_metric = metric_quantity(source_quantity, source_unit)
                if quantity_metric is None and food_match and food_match.get("fdc_id") in food_portions:
                    quantity_metric = ingredient_grams(
                        source_quantity, source_unit, food_portions[food_match["fdc_id"]]
                    )
                    if quantity_metric is not None:
                        unit_metric = "g"
                if source_unit == "toTaste" or source_quantity is None:
                    quantity_status = "to_taste"
                else:
                    quantity_status = "normalized" if quantity_metric is not None else "unresolved"
                allergen_tags, allergen_status, shopping_category = ingredient_metadata([line_name])
                conn.execute(
                    "INSERT INTO recipe_ingredients (recipe_id, line_number, ingredient_id, name, source_quantity, source_unit, "
                    "quantity_metric, unit_metric, scaling, note, fdc_id, quantity_status, fdc_match_status, allergen_tags, allergen_status, shopping_category) "
                    "VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s) "
                    "ON CONFLICT (recipe_id, line_number) DO UPDATE SET ingredient_id = EXCLUDED.ingredient_id, "
                    "name = EXCLUDED.name, source_quantity = EXCLUDED.source_quantity, source_unit = EXCLUDED.source_unit, "
                    "quantity_metric = COALESCE(recipe_ingredients.quantity_metric, EXCLUDED.quantity_metric), "
                    "unit_metric = COALESCE(recipe_ingredients.unit_metric, EXCLUDED.unit_metric), scaling = EXCLUDED.scaling, "
                    "note = EXCLUDED.note, fdc_id = EXCLUDED.fdc_id, fdc_match_status = EXCLUDED.fdc_match_status, "
                    "quantity_status = CASE WHEN recipe_ingredients.quantity_status = 'unresolved' "
                    "THEN EXCLUDED.quantity_status ELSE recipe_ingredients.quantity_status END, "
                    "allergen_tags = EXCLUDED.allergen_tags, allergen_status = EXCLUDED.allergen_status, "
                    "shopping_category = EXCLUDED.shopping_category",
                    (
                        recipe["slug"], line_number, ingredient["id"], line_name,
                        source_quantity, source_unit, quantity_metric, unit_metric, ingredient.get("scaling"),
                        ingredient.get("note", {}).get("en") if isinstance(ingredient.get("note"), dict) else None,
                        food_match.get("fdc_id") if food_match else None, quantity_status,
                        food_match.get("status", "unmatched") if food_match else "unmatched",
                        allergen_tags, allergen_status, shopping_category,
                    ),
                )

            for step_number, step in enumerate(recipe.get("steps", []), start=1):
                instruction = step.get("text", {}).get("en", "")
                linked_ids = sorted({
                    ingredient["id"]
                    for ingredient in recipe_ingredients
                    if ingredient.get("name", {}).get("en")
                    and re.search(r"(?<!\w)" + re.escape(ingredient["name"]["en"].casefold()) + r"(?!\w)", instruction.casefold())
                })
                conn.execute(
                    "INSERT INTO recipe_steps (recipe_id, step_number, instruction, minutes, ingredient_ids) "
                    "VALUES (%s, %s, %s, %s, %s) ON CONFLICT (recipe_id, step_number) DO UPDATE SET "
                    "instruction = EXCLUDED.instruction, minutes = EXCLUDED.minutes",
                    (recipe["slug"], step_number, instruction, step.get("minutes"), linked_ids),
                )

        conn.execute(
            "DELETE FROM nutrition_foods nf WHERE NOT EXISTS "
            "(SELECT 1 FROM recipe_ingredients ri WHERE ri.fdc_id = nf.fdc_id)"
        )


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
