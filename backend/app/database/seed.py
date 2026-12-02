# Seed the catalog and Ana's development demo account
import json
import re
from datetime import datetime, time, timedelta, timezone
from pathlib import Path

from psycopg.types.json import Jsonb

from app.config import APP_ENV
from app.database.db import encrypt_value, get_conn
from app.embeddings import load_catalog_embeddings
from app.nutrition import save_recipe_nutrition


DATA_FOLDER = Path(__file__).parent
DEMO_EMAIL = "ana.rivera@example.com"
DEMO_PASSWORD = "demo-password"
DEMO_SEED_VERSION = 2
ALLERGEN_LABELS = {
    "milk": "milk",
    "lactose": "lactose",
    "eggs": "eggs",
    "peanuts": "peanuts",
    "tree_nuts": "tree nuts",
    "wheat": "wheat",
    "soy": "soy",
    "fish": "fish",
    "shellfish": "shellfish",
    "sesame": "sesame",
    "mustard": "mustard",
}


# Infer the requested allergens from ingredient names and keep product uncertainty visible
def ingredient_metadata(names):
    cleaned_names = [re.split(r"\s+(?:for|to serve)\b", name.casefold(), maxsplit=1)[0] for name in names]
    text = " | ".join(cleaned_names)
    tags = set()
    patterns = {
        "milk": r"\b(milk|butter|cheese|cream|yogurt|yoghurt|whey|curd|paneer|ghee|buttermilk|feta|parmesan|mozzarella|ricotta|kefir|labneh|casein|lactose|dairy|pecorino|gruy[eè]re|halloumi|mascarpone|quark|cheddar|gouda|brie|camembert|suluguni|akkawi|vacherin|kajmak|qurut|jameed|matsoni|matsun)\b",
        "eggs": r"\b(egg|eggs|mayonnaise|mayo|meringue)\b",
        "fish": r"\b(fish|anchov(?:y|ies)|salmon|tuna|cod|haddock|sardine|mackerel|trout|herring|tilapia|swordfish|sea bass|sea bream)\b",
        "shellfish": r"\b(shrimp|prawn|crab|lobster|crayfish|langoustine|clam|mussel|oyster|scallop|cockle|squid|cuttlefish|octopus|conch|shrimp paste|prawn paste|oyster sauce|belacan|terasi|bagoong|prahok)\b",
        "peanuts": r"\b(peanut|peanuts|groundnut|groundnuts)\b",
        "tree_nuts": r"\b(almond|hazelnut|walnut|pecan|pistachio|cashew|macadamia|brazil nut|pine nut|candlenut)\b",
        "soy": r"\b(soy|soya|tofu|tempeh|edamame|miso)\b",
        "sesame": r"\b(sesame|tahini)\b",
        "wheat": r"\b(wheat|semolina|couscous|bulgur|bread|pasta|noodles?|pastry|panko|breadcrumbs?|spelt|farro|seitan)\b",
        "mustard": r"\b(mustard)\b",
    }
    for tag, pattern in patterns.items():
        if re.search(pattern, text):
            tags.add(tag)

    alternative_flour = r"\b(corn|maize|chickpea|cassava|rice|buckwheat|almond|coconut) flour\b|\bcornflour\b|\bcornstarch\b"
    if re.search(r"\bflour\b", text) and not re.search(alternative_flour, text):
        tags.add("wheat")

    if re.search(r"\b(coconut|almond|oat|soy|soya|rice|hemp) milk\b", text):
        tags.discard("milk")
    if re.search(r"\blactose\b", text) or ("milk" in tags and not re.search(r"\blactose[ -]free\b", text)):
        tags.add("lactose")
    if re.search(r"\blactose[ -]free\b", text):
        tags.discard("lactose")

    # AI-complement likely allergens for generic packaged products named without a label
    if re.search(r"\bsoy sauce\b", text):
        tags.update({"soy", "wheat"})
    if re.search(r"\bworcestershire sauce\b", text):
        tags.add("fish")
    if re.search(r"\b(neutral oil|oil for frying|vegetable oil)\b", text):
        tags.add("soy")
    if re.search(r"\b(stock cube|stock|broth|bouillon)\b", text):
        tags.update({"wheat", "soy"})
    if re.search(r"\b(hoisin sauce|sausage|curry paste|curry sauce)\b", text):
        tags.update({"soy", "wheat"})

    parts = re.split(r"\b(?:or|and)\b", text)
    opaque = r"\b(sauce|paste|mix|stock|broth|seasoning|prepared|stuffing|filling|bread|pastry|noodle|pasta|biscuit|cracker|sausage|cake)\b"
    generic_oil_or_fat = any(re.search(r"\b(oil|fat)\b", part) and not re.search(r"\b(olive|sunflower|sesame|mustard|palm|coconut|vegetable|canola|lard|butter|ghee|duck|goose|mutton)\b", part) for part in parts)
    if any(re.search(opaque, part) for part in parts) or generic_oil_or_fat:
        allergen_status = "unknown"
        allergen_source = "AI-complemented from the generic ingredient name; exact product formulation is unavailable"
    else:
        allergen_status = "known"
        allergen_source = "Inferred from the named ingredient; packaged cross-contact is not represented"

    pantry = r"\b(sauce|paste|spice|spices|seasoning|powder|flakes|vinegar|mustard|curry|stock|broth|syrup|extract|chutney|peppercorn|ground pepper|oil|salt|sugar|honey|yeast|baking soda|seed|seeds|beer|wine|vodka|rum|brandy|liqueur|tea|coffee|sake|aquavit|rakija|cocoa|chocolate|mayonnaise|mayo|gelatine|gelatin|rennet|maltose|margarine|shortening|lard)\b"
    categories = {
        "dairy": r"\b(milk|butter|cheese|cream|cr[eè]me fra[iî]che|yogurt|yoghurt|whey|curd|paneer|ghee|feta|parmesan|mozzarella|ricotta|kefir|labneh|mascarpone|pecorino|gruy[eè]re|suluguni|akkawi|vacherin|kajmak|halloumi|buttermilk|quark|dulce de leche|qurut|jameed|matsoni|matsun)\b",
        "fruits_berries": r"\b(apple|banana|berry|berries|blueberries|blueberry|raspberries|raspberry|strawberries|strawberry|blackberries|blackberry|cranberries|cranberry|currants|currant|lingonberries|bilberries|barberries|citrus|lemon|lime|orange|grapefruit|mango|melon|watermelon|peach|pear|pineapple|plum|prune|grape|raisin|sultana|date|fig|papaya|guava|kiwi|kiwifruit|apricot|cherry|passionfruit|pomegranate|avocado|plantain|ackee|coconut|olives?|fruit|raisins|tamarind|jujube)\b",
        "vegetables": r"\b(cabbage|carrots?|celery|chili|chillies|chillis|jalape[nñ]o|scotch bonnet|aji|amarillo|cucumbers?|eggplants?|aubergines?|garlic|ginger|galangal|lemongrass|turmeric|herb|basil|rosemary|chives|dill|parsley|savory|tarragon|cilantro|coriander|lettuce|mushrooms?|shiitake|onions?|peppers?|potato(?:es)?|tomatoes?|vegetable|zucchini|courgette|leaf|leaves|spinach|kale|broccoli|cauliflower|beets?|beetroot|radish|turnips?|pumpkin|squash|asparagus|artichoke|okra|leek|shallot|fennel|parsnip|yam|taro|bamboo|sprouts?|seaweed|kombu|wakame|bok choy|pak choi|collard|watercress|rocket|arugula|tomatillo|cassava|celtuce|water lily|waterleaf|moringa|sorrel|lovage|mitsuba|pandan|banana leaf|br[eè]des|ginseng|plantain|horseradish|celeriac|kimchi|daikon|gherkins?|corn|mustard greens|curry leaves|coleslaw)\b",
        "grains": r"\b(rice|wheat|flour|bread|baguette|gingerbread|pasta|spaghetti|bucatini|noodles?|vermicelli|oat|barley|rye|cornmeal|corn flour|cornflour|couscous|bulgur|buns?|dough|pastry|tortillas?|flatbreads?|quinoa|millet|teff|spelt|buckwheat|semolina|starch|tapioca|panko|breadcrumbs?|cereal|cornflakes|crackers?|savoiardi|digestives|roti|paratha|lavash|naan|injera|pita|attieke|gari|arepas?|hominy|freekeh|popcorn|empanada discs|tamalitos|lasagne sheets|filo sheets|chips)\b",
        "protein": r"\b(beef|pork|lamb|mutton|chicken|turkey|duck|goat|veal|bacon|guanciale|ham|prosciutto|salami|sausage|frankfurters?|kielbasa|chorizo|morcilla|rookworst|merguez|chouri[cç]o|brisket|sirloin|ribs?|marrow bones?|flank|skirt|oxtail|rabbit|horsemeat|liver|hearts?|kidneys?|blood|roe|milt|fish|salmon|tuna|cod|shrimp|prawns?|crabs?|lobsters?|clams?|mussels?|oysters?|cockles?|squid|cuttlefish|octopus|anchov(?:y|ies)|stockfish|whitebait|trout|carp|tilapia|barramundi|grouper|rockfish|sea bass|sea bream|herring|sardines?|bonito|kazy|meat|eggs?|tofu|tempeh|beans?|lentils?|chickpeas?|peas?|edamame|seitan|soybeans?|moong dal|urad dal|chana dal|egusi|peanuts?|groundnuts?|cashews?|almonds?|walnuts?|pecans?|hazelnuts?|pistachios?|chestnuts?|pine nuts|candlenuts?|lard)\b",
    }
    shopping_category = "pantry"
    for name in names[:1]:
        text = name.casefold()
        plant_milk = re.search(r"\b(coconut|almond|oat|soy|soya|rice|hemp) milk\b", text)
        dry_herb = re.search(r"\b(dried|dry|ground)\b", text) and re.search(r"\b(basil|mint|thyme|rosemary|oregano|dill|parsley|chives|tarragon|savory|coriander|curry leaves|chili|chilli|pepper)\b", text)
        pantry_item = re.search(pantry, text) and not re.search(r"\b(curry leaves|mustard greens|bonito flakes)\b", text)
        if not plant_milk and re.search(categories["dairy"], text):
            shopping_category = "dairy"
        elif pantry_item or plant_milk or dry_herb:
            shopping_category = "pantry"
        else:
            for category in ("fruits_berries", "grains", "vegetables", "protein"):
                if re.search(categories[category], text):
                    shopping_category = category
                    break
    return sorted(tags), allergen_status, shopping_category, allergen_source


# Give the app a plain label without claiming that a recipe is allergen-safe
def allergen_display_label(tags, status):
    labels = [ALLERGEN_LABELS[tag] for tag in tags if tag in ALLERGEN_LABELS]
    if labels and status == "unknown":
        return f"Possible listed allergen or lactose tags: {', '.join(labels)} — estimated; product label unavailable"
    if labels:
        return f"Listed allergen or lactose tags inferred from ingredient wording: {', '.join(labels)} — product label and cross-contact not checked"
    if status == "unknown":
        return "No listed allergens identified from ingredient wording — estimated; product label unavailable"
    return "No listed allergens identified from ingredient wording — product label and cross-contact not checked"


# Seed the catalog and refresh changed nutrition inputs without rebuilding its vectors
def seed_recipe_catalog():
    recipe_data = json.loads((DATA_FOLDER / "recipes.json").read_text(encoding="utf-8"))
    source_recipes = recipe_data["recipes"]
    source_ingredients = recipe_data.get("ingredients", [])
    with get_conn() as conn:
        existing_catalog = conn.execute(
            "SELECT EXISTS (SELECT 1 FROM recipes) OR EXISTS (SELECT 1 FROM ingredients) AS has_catalog"
        ).fetchone()
        if existing_catalog["has_catalog"]:
            recipes_by_id = {recipe["slug"]: recipe for recipe in source_recipes}
            refresh_recipe_ids = set()
            stored_ingredient_ids = {row["id"] for row in conn.execute("SELECT id FROM ingredients").fetchall()}
            for ingredient in source_ingredients:
                if ingredient["id"] in stored_ingredient_ids:
                    continue
                allergen_tags, allergen_status, shopping_category, allergen_source = ingredient_metadata([ingredient["name"], *ingredient.get("aliases", [])])
                conn.execute(
                    "INSERT INTO ingredients (id, name, aliases, shopping_category, allergen_tags, allergen_status, nutrition_profile) "
                    "VALUES (%s, %s, %s, %s, %s, %s, %s) ON CONFLICT (id) DO NOTHING",
                    (
                        ingredient["id"], ingredient["name"], ingredient.get("aliases", []), shopping_category,
                        allergen_tags, allergen_status, Jsonb({
                            "nutrition_per_100g": ingredient["nutrition_per_100g"],
                            "density_g_per_ml": ingredient["density_g_per_ml"],
                            "density_source": ingredient["density_source"],
                            "profile_source": ingredient["profile_source"],
                            "profile_note": ingredient.get("profile_note"),
                            "allergen_classification": {
                                "tags": allergen_tags,
                                "status": allergen_status,
                                "source": allergen_source,
                                "display_label": allergen_display_label(allergen_tags, allergen_status),
                            },
                        }),
                    ),
                )
            corrected_ingredient_ids = []
            profile_corrections = {
                ingredient["id"]: {
                    "nutrition_per_100g": ingredient["nutrition_per_100g"],
                    "density_g_per_ml": ingredient["density_g_per_ml"],
                    "density_source": ingredient["density_source"],
                    "profile_source": ingredient["profile_source"],
                    "profile_note": ingredient["profile_note"],
                }
                for ingredient in recipe_data.get("ingredients", [])
                if (ingredient.get("profile_note") or "").startswith("Catalog nutrition correction:")
            }
            stored_profiles = conn.execute(
                "SELECT id, nutrition_profile FROM ingredients WHERE id = ANY(%s)",
                (list(profile_corrections),),
            ).fetchall() if profile_corrections else []
            for stored in stored_profiles:
                profile_values = profile_corrections[stored["id"]]
                current_profile = dict(stored["nutrition_profile"] or {})
                if any(current_profile.get(key) != value for key, value in profile_values.items()):
                    current_profile.update(profile_values)
                    conn.execute(
                        "UPDATE ingredients SET nutrition_profile = %s, updated_at = now() WHERE id = %s",
                        (Jsonb(current_profile), stored["id"]),
                    )
                    corrected_ingredient_ids.append(stored["id"])
            if corrected_ingredient_ids:
                affected_recipes = conn.execute(
                    "SELECT DISTINCT recipe_id FROM recipe_ingredients WHERE ingredient_id = ANY(%s) AND included_in_nutrition",
                    (corrected_ingredient_ids,),
                ).fetchall()
                refresh_recipe_ids.update(row["recipe_id"] for row in affected_recipes)
            for recipe in source_recipes:
                for line_number, ingredient in enumerate(recipe.get("ingredients", []), start=1):
                    note = ingredient.get("note")
                    note = note.get("en") if isinstance(note, dict) else note
                    if not note or not note.startswith("Catalog nutrition correction:"):
                        continue
                    updated = conn.execute(
                        "UPDATE recipe_ingredients AS stored SET ingredient_id = %s, name = %s, quantity_metric = %s, "
                        "unit_metric = %s, quantity_status = %s, note = %s, included_in_nutrition = %s "
                        "WHERE stored.recipe_id = %s AND stored.line_number = %s AND "
                        "ROW(stored.ingredient_id, stored.name, stored.quantity_metric, stored.unit_metric, stored.quantity_status, stored.note, stored.included_in_nutrition) "
                        "IS DISTINCT FROM ROW(%s, %s, %s, %s, %s, %s, %s)",
                        (
                            ingredient["id"], ingredient.get("name", {}).get("en", ingredient["id"]),
                            ingredient.get("quantity_metric"), ingredient.get("unit_metric"),
                            ingredient.get("quantity_status", "assumed"), note,
                            ingredient.get("included_in_nutrition", True), recipe["slug"], line_number,
                            ingredient["id"], ingredient.get("name", {}).get("en", ingredient["id"]),
                            ingredient.get("quantity_metric"), ingredient.get("unit_metric"),
                            ingredient.get("quantity_status", "assumed"), note,
                            ingredient.get("included_in_nutrition", True),
                        ),
                    )
                    if updated.rowcount:
                        refresh_recipe_ids.add(recipe["slug"])
            for recipe_id in refresh_recipe_ids:
                nutrition = save_recipe_nutrition(conn, recipe_id)
                recipe = recipes_by_id[recipe_id]
                diets = set(recipe.get("diets", [])) - {"keto", "low-carb", "high-protein"}
                sources = dict((recipe.get("assumptions") or {}).get("dietary_tag_sources", {}))
                for tag in ("keto", "low-carb", "high-protein"):
                    sources.pop(tag, None)
                carbs = nutrition["per_serving"]["carbs"]
                protein = nutrition["per_serving"]["protein"]
                if carbs <= 10:
                    diets.add("keto")
                    sources["keto"] = "Python-calculated total carbohydrates at or below 10 g per serving."
                if carbs <= 20:
                    diets.add("low-carb")
                    sources["low-carb"] = "Python-calculated total carbohydrates at or below 20 g per serving."
                if protein >= 20:
                    diets.add("high-protein")
                    sources["high-protein"] = "Python-calculated protein at or above 20 g per serving."
                if not diets:
                    diets.add("flexitarian")
                    sources["flexitarian"] = "AI-suggested broad fallback because no narrower tag met the available-data rules."
                current = conn.execute("SELECT assumptions FROM recipes WHERE id = %s", (recipe_id,)).fetchone()
                assumptions = dict(current["assumptions"] or {})
                assumptions["dietary_tag_sources"] = sources
                conn.execute(
                    "UPDATE recipes SET dietary_tags = %s, assumptions = %s, updated_at = now() WHERE id = %s",
                    (sorted(diets), Jsonb(assumptions), recipe_id),
                )
            load_catalog_embeddings(conn, recipe_data, ingredient_metadata)
            return

    required_nutrients = set(recipe_data["nutrition_profile_fields"])
    allowed_diets = {
        "vegetarian", "vegan", "pescatarian", "keto", "mediterranean", "flexitarian", "paleo",
        "low-carb", "high-protein", "dash", "low-fodmap", "gluten-free", "dairy-free", "plant-based", "whole30",
    }
    if len(source_recipes) < 500:
        raise ValueError("The recipe seed has fewer than 500 records")
    if len(source_ingredients) < 500:
        raise ValueError("The recipe seed has fewer than 500 ingredient profiles")

    for recipe in source_recipes:
        diets = set(recipe.get("diets", []))
        sources = (recipe.get("assumptions") or {}).get("dietary_tag_sources", {})
        if not diets or not diets.issubset(allowed_diets) or not diets.issubset(sources):
            raise ValueError(f"The diet tags or their sources for {recipe['slug']} are missing or invalid")

    for ingredient in source_ingredients:
        values = ingredient.get("nutrition_per_100g", {})
        incomplete = [
            name for name in required_nutrients
            if not isinstance(values.get(name), dict) or values[name].get("amount") is None
        ]
        if incomplete:
            raise ValueError(f"The nutrition profile for {ingredient['id']} is missing {sorted(incomplete)}")

    country_cuisines = {
        country["code"]: country.get("cuisine", {}).get("en")
        for country in recipe_data.get("countries", [])
    }
    if len({item["id"] for item in source_ingredients}) != len(source_ingredients):
        raise ValueError("The ingredient seed contains duplicate IDs")

    with get_conn() as conn:
        for ingredient in source_ingredients:
            allergen_tags, allergen_status, shopping_category, allergen_source = ingredient_metadata([ingredient["name"], *ingredient.get("aliases", [])])
            conn.execute(
                "INSERT INTO ingredients (id, name, aliases, shopping_category, allergen_tags, allergen_status, nutrition_profile) "
                "VALUES (%s, %s, %s, %s, %s, %s, %s) ON CONFLICT (id) DO UPDATE SET "
                "name = EXCLUDED.name, aliases = EXCLUDED.aliases, shopping_category = EXCLUDED.shopping_category, "
                "allergen_tags = EXCLUDED.allergen_tags, allergen_status = EXCLUDED.allergen_status, "
                "nutrition_profile = EXCLUDED.nutrition_profile, updated_at = now()",
                (
                    ingredient["id"], ingredient["name"], ingredient.get("aliases", []), shopping_category,
                    allergen_tags, allergen_status, Jsonb({
                        "nutrition_per_100g": ingredient["nutrition_per_100g"],
                        "density_g_per_ml": ingredient["density_g_per_ml"],
                        "density_source": ingredient["density_source"],
                        "profile_source": ingredient["profile_source"],
                        "profile_note": ingredient.get("profile_note"),
                        "allergen_classification": {
                            "tags": allergen_tags,
                            "status": allergen_status,
                            "source": allergen_source,
                            "display_label": allergen_display_label(allergen_tags, allergen_status),
                        },
                    }),
                ),
            )

        source_url = recipe_data.get("landingPage", "https://theunitools.com/en/data")
        source_license = recipe_data.get("license", "CC BY-SA 4.0")
        source_attribution = recipe_data.get("attribution", "UniTools — theunitools.com")
        nutrition_attribution = "; nutrition: USDA FoodData Central and labeled AI estimates"
        for recipe in source_recipes:
            title = recipe.get("name", {}).get("en", recipe["slug"])
            summary = recipe.get("summary", {}).get("en")
            photo = recipe.get("photo") or {}
            recipe_assumptions = dict(recipe.get("assumptions") or {})
            allergen_line_assessments = {}
            for line_number, ingredient in enumerate(recipe.get("ingredients", []), start=1):
                line_name = ingredient.get("name", {}).get("en", ingredient["id"])
                tags, status, _, source = ingredient_metadata([line_name])
                allergen_line_assessments[str(line_number)] = {
                    "tags": tags,
                    "status": status,
                    "source": source,
                    "display_label": allergen_display_label(tags, status),
                }
            recipe_assumptions["allergen_classification"] = (
                "Ingredient-name inference, with AI-complemented likely allergens for generic products. "
                "Unknown status must not be presented as allergy-safe."
            )
            recipe_assumptions["allergen_line_assessments"] = allergen_line_assessments
            conn.execute(
                "INSERT INTO recipes (id, title, native_title, country_code, cuisine, category, meal_type, servings, summary, "
                "prep_minutes, cook_minutes, total_minutes, difficulty, dietary_tags, source_url, source_license, source_attribution, "
                "source_nutrition_per_serving, calculated_nutrition_per_serving, assumptions, image_url, image_author, image_license) "
                "VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, NULL, %s, %s, %s, %s) "
                "ON CONFLICT (id) DO UPDATE SET title = EXCLUDED.title, native_title = EXCLUDED.native_title, "
                "country_code = EXCLUDED.country_code, cuisine = EXCLUDED.cuisine, category = EXCLUDED.category, "
                "meal_type = EXCLUDED.meal_type, servings = EXCLUDED.servings, summary = EXCLUDED.summary, "
                "prep_minutes = EXCLUDED.prep_minutes, cook_minutes = EXCLUDED.cook_minutes, total_minutes = EXCLUDED.total_minutes, "
                "difficulty = EXCLUDED.difficulty, dietary_tags = EXCLUDED.dietary_tags, source_url = EXCLUDED.source_url, "
                "source_license = EXCLUDED.source_license, source_attribution = EXCLUDED.source_attribution, "
                "source_nutrition_per_serving = EXCLUDED.source_nutrition_per_serving, calculated_nutrition_per_serving = NULL, "
                "assumptions = EXCLUDED.assumptions, image_url = EXCLUDED.image_url, image_author = EXCLUDED.image_author, "
                "image_license = EXCLUDED.image_license, updated_at = now()",
                (
                    recipe["slug"], title, recipe.get("nativeName"), recipe.get("country"),
                    country_cuisines.get(recipe.get("country")), recipe.get("category"), recipe.get("category"),
                    recipe.get("baseServings", 1), summary, recipe.get("prepMinutes"), recipe.get("cookMinutes"),
                    recipe.get("totalMinutes"), recipe.get("difficulty"), recipe.get("diets", []),
                    source_url, source_license, source_attribution + nutrition_attribution,
                    Jsonb(recipe.get("nutritionPerServing", {})), Jsonb(recipe_assumptions),
                    photo.get("url"), photo.get("author"), photo.get("license"),
                ),
            )

            for line_number, ingredient in enumerate(recipe.get("ingredients", []), start=1):
                name = ingredient.get("name", {}).get("en", ingredient["id"])
                note = ingredient.get("note")
                note = note.get("en") if isinstance(note, dict) else note
                allergen_tags, allergen_status, shopping_category, _ = ingredient_metadata([name])
                conn.execute(
                    "INSERT INTO recipe_ingredients (recipe_id, line_number, ingredient_id, name, source_quantity, source_unit, "
                    "quantity_metric, unit_metric, scaling, note, quantity_status, included_in_nutrition, allergen_tags, allergen_status, shopping_category) "
                    "VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s) "
                    "ON CONFLICT (recipe_id, line_number) DO UPDATE SET ingredient_id = EXCLUDED.ingredient_id, "
                    "name = EXCLUDED.name, source_quantity = EXCLUDED.source_quantity, source_unit = EXCLUDED.source_unit, "
                    "quantity_metric = EXCLUDED.quantity_metric, unit_metric = EXCLUDED.unit_metric, scaling = EXCLUDED.scaling, "
                    "note = EXCLUDED.note, quantity_status = EXCLUDED.quantity_status, "
                    "included_in_nutrition = EXCLUDED.included_in_nutrition, allergen_tags = EXCLUDED.allergen_tags, "
                    "allergen_status = EXCLUDED.allergen_status, shopping_category = EXCLUDED.shopping_category",
                    (
                        recipe["slug"], line_number, ingredient["id"], name, ingredient.get("quantity"), ingredient.get("unit"),
                        ingredient.get("quantity_metric"), ingredient.get("unit_metric"), ingredient.get("scaling"), note,
                        ingredient.get("quantity_status", "assumed"), ingredient.get("included_in_nutrition", True),
                        allergen_tags, allergen_status, shopping_category,
                    ),
                )

            for step_number, step in enumerate(recipe.get("steps", []), start=1):
                instruction = step.get("text", {}).get("en", "")
                linked_ids = sorted({
                    ingredient["id"]
                    for ingredient in recipe.get("ingredients", [])
                    if ingredient.get("name", {}).get("en")
                    and re.search(r"(?<!\w)" + re.escape(ingredient["name"]["en"].casefold()) + r"(?!\w)", instruction.casefold())
                })
                conn.execute(
                    "INSERT INTO recipe_steps (recipe_id, step_number, instruction, minutes, ingredient_ids) "
                    "VALUES (%s, %s, %s, %s, %s) ON CONFLICT (recipe_id, step_number) DO UPDATE SET "
                    "instruction = EXCLUDED.instruction, minutes = EXCLUDED.minutes, ingredient_ids = EXCLUDED.ingredient_ids",
                    (recipe["slug"], step_number, instruction, step.get("minutes"), linked_ids),
                )

            nutrition = save_recipe_nutrition(conn, recipe["slug"])
            diet_sources = dict(recipe_assumptions.get("dietary_tag_sources", {}))
            diets = set(recipe.get("diets", [])) - {"keto", "low-carb", "high-protein"}
            for tag in ("keto", "low-carb", "high-protein"):
                diet_sources.pop(tag, None)
            carbs = nutrition["per_serving"]["carbs"]
            protein = nutrition["per_serving"]["protein"]
            if carbs <= 10:
                diets.add("keto")
                diet_sources["keto"] = "Python-calculated total carbohydrates at or below 10 g per serving."
            if carbs <= 20:
                diets.add("low-carb")
                diet_sources["low-carb"] = "Python-calculated total carbohydrates at or below 20 g per serving."
            if protein >= 20:
                diets.add("high-protein")
                diet_sources["high-protein"] = "Python-calculated protein at or above 20 g per serving."
            if not diets:
                diets.add("flexitarian")
                diet_sources["flexitarian"] = "AI-suggested broad fallback because no narrower tag met the available-data rules."
            recipe_assumptions["dietary_tag_sources"] = diet_sources
            conn.execute(
                "UPDATE recipes SET dietary_tags = %s, assumptions = %s, updated_at = now() WHERE id = %s",
                (sorted(diets), Jsonb(recipe_assumptions), recipe["slug"]),
            )

        load_catalog_embeddings(conn, recipe_data, ingredient_metadata)

# Remember table rows so generated timestamps can match their simulated event dates
def capture_seed_rows(user_id):
    tables = ("health_metrics", "activity_logs", "habit_logs", "nutrition_logs", "health_profile_history", "goal_history", "consent_records")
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
        "nutrition_logs": ("logged_at", "created_at"),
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
        meals_per_day=3,
        snacks_per_day=2,
        timezone="Europe/Tallinn",
        preferred_meal_times={
            "breakfast": "08:00",
            "snack_1": "10:30",
            "lunch": "12:30",
            "snack_2": "15:30",
            "dinner": "19:00",
        },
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


# Use recent dated demo records so every page has current database-backed examples
def demo_events(today, zone):
    events = []
    weights = [74.8, 74.2, 73.7, 73.1, 72.5, 71.9, 71.1, 70.0]
    weight_offsets = [55, 48, 41, 34, 27, 20, 13, 6]
    for day_offset, weight in zip(weight_offsets, weights):
        event_time = datetime.combine(today - timedelta(days=day_offset), time(hour=7, minute=30), tzinfo=zone)
        events.append((event_time, "weight", {"weight_kg": weight, "note": "Morning weigh-in"}))

    profile_time = datetime.combine(today - timedelta(days=30), time(hour=10), tzinfo=zone)
    events.append((profile_time, "profile", {"weight_kg": 72.4}))

    activity_weeks = [
        (9, 14, 12), (10, 16, 14), (11, 18, 16), (12, 20, 18),
        (13, 22, 20), (14, 24, 23), (15, 26, 25), (16, 28, 27),
    ]
    for week_index, (pushups, squats, run_minutes) in enumerate(activity_weeks):
        week_end = today - timedelta(days=49 - week_index * 7)
        run_day = week_end - timedelta(days=3)
        strength_day = week_end - timedelta(days=2)
        walk_day = week_end - timedelta(days=1)
        events.append((datetime.combine(run_day, time(hour=9), tzinfo=zone), "activity", {"activity_type": "run", "intensity": "moderate", "duration_minutes": 25 + run_minutes // 2, "endurance_run_minutes": run_minutes, "note": "Easy neighborhood run"}))
        events.append((datetime.combine(strength_day, time(hour=18), tzinfo=zone), "activity", {"activity_type": "strength", "intensity": "moderate", "duration_minutes": 30, "strength_pushups": pushups, "strength_squats": squats, "note": "Short bodyweight strength session"}))
        events.append((datetime.combine(walk_day, time(hour=17, minute=30), tzinfo=zone), "activity", {"activity_type": "walk", "intensity": "light", "duration_minutes": 35 + (run_minutes - 12), "endurance_walk_minutes": 30 + (run_minutes - 12), "note": "Brisk evening walk"}))

    habit_weeks = [
        (7.0, 7, 10, 8), (7.2, 8, 15, 9), (7.3, 8, 20, 10), (7.5, 8, 25, 11),
        (7.6, 9, 30, 12), (7.8, 8, 45, 13), (8.0, 9, 60, 15), (7.7, 8, 35, 14),
    ]
    for week_index, (sleep, water, outdoor, meditation) in enumerate(habit_weeks):
        week_start = today - timedelta(days=55 - week_index * 7)
        events.append((datetime.combine(week_start, time(hour=8), tzinfo=zone), "habit", {"habit_type": "sleep_hours", "value": sleep, "unit": "hours", "note": "Sleep check-in"}))
        events.append((datetime.combine(week_start + timedelta(days=1), time(hour=12), tzinfo=zone), "habit", {"habit_type": "water_glasses", "value": water, "unit": "glasses", "note": "Kept a water bottle nearby"}))
        events.append((datetime.combine(week_start + timedelta(days=3), time(hour=16), tzinfo=zone), "habit", {"habit_type": "outdoor_minutes", "value": outdoor, "unit": "minutes", "note": "Fresh air after work"}))
        events.append((datetime.combine(week_start + timedelta(days=5), time(hour=20, minute=30), tzinfo=zone), "habit", {"habit_type": "meditation_minutes", "value": meditation, "unit": "minutes", "note": "Evening wind-down"}))

    return sorted(events, key=lambda event: event[0])


# Build Ana's plans from eligible catalog recipes and the backend nutrition calculator
def seed_demo_meal_plans(main, user_id, authorization, today, timezone_name, meal_times):
    profile_data = main.get_profile(authorization)
    targets = main.meal_plan_targets(profile_data["profile"], profile_data["goals"], authorization)
    with get_conn() as conn:
        food_rules = main.meal_plan_food_rules(conn, user_id)
    dietary_tags, active_allergens, disliked_ingredients = food_rules
    candidates_by_type = {}
    with get_conn() as conn:
        for meal_type in ("breakfast", "lunch", "dinner", "snack"):
            eligible_ids = main.eligible_recipe_ids(
                conn,
                active_allergens,
                disliked_ingredients,
                [tag for tag in dietary_tags if tag in main.RECIPE_DIET_TAGS],
                meal=meal_type,
            )
            rows = conn.execute(
                "SELECT id FROM recipes WHERE id = ANY(%s) "
                "AND calculated_nutrition_per_serving->>'complete' = 'true' ORDER BY title",
                (eligible_ids,),
            ).fetchall()
            candidates = []
            for row in rows:
                try:
                    candidates.append(main.meal_plan_catalog_recipe(conn, row["id"], meal_type, food_rules, user_id))
                except main.HTTPException:
                    continue
                if len(candidates) == 8:
                    break
            if not candidates:
                raise RuntimeError(f"The demo meal plan needs eligible catalog recipes for {meal_type}")
            candidates_by_type[meal_type] = candidates

    def save_plan(duration, start_date):
        meals_per_day = 3
        snacks_per_day = 2
        slots = main.meal_plan_slots(start_date, duration, meals_per_day, snacks_per_day, meal_times, timezone_name)
        selections = []
        slots_per_day = meals_per_day + snacks_per_day
        for index, slot in enumerate(slots):
            day_index, slot_index = divmod(index, slots_per_day)
            candidates = candidates_by_type[slot["meal_type"]]
            selected_index = (day_index + slot_index * 2) % len(candidates)
            alternative_index = (selected_index + 1) % len(candidates)
            alternative_ids = [candidates[alternative_index]["id"]] if len(candidates) > 1 else []
            selections.append({
                "slot_key": slot["slot_key"],
                "recipe_id": candidates[selected_index]["id"],
                "alternative_recipe_ids": alternative_ids,
                "reason": "",
            })
        days = main.build_meal_plan_days({"slots": selections}, slots, candidates_by_type, targets)
        plan = {
            "duration": duration,
            "start_date": start_date.isoformat(),
            "end_date": (start_date + timedelta(days=6 if duration == "weekly" else 0)).isoformat(),
            "timezone": timezone_name,
            "meals_per_day": meals_per_day,
            "snacks_per_day": snacks_per_day,
            "daily_targets": {"calories": targets["calorie_target"], **targets["macronutrient_targets"]},
            "strategy": "",
            "days": days,
        }
        with get_conn() as conn:
            main.save_meal_plan_snapshot(conn, user_id, plan, duration, start_date)

    save_plan("daily", today - timedelta(days=1))
    save_plan("weekly", today)


# Add member reviews from Ana's demo account on catalog recipes
def seed_demo_community_reviews(user_id):
    reviews = [
        ("harira", 5, "The tomato, lentils, and lemon make this filling, and the instructions are easy to follow."),
        ("ackee-and-saltfish", 4, "A satisfying breakfast with a good balance of savory flavors."),
        ("vitumbua", 5, "Soft, lightly sweet, and simple to serve warm."),
    ]
    with get_conn() as conn:
        for recipe_id, rating, review_text in reviews:
            conn.execute(
                "INSERT INTO community_recipe_reviews (user_id, recipe_id, rating, review_text, status) "
                "VALUES (%s, %s, %s, %s, 'approved') ON CONFLICT (recipe_id, user_id) DO NOTHING",
                (user_id, recipe_id, rating, review_text),
            )


# Remove only Ana's saved demo feature records before rebuilding her demo data
def clear_demo_user_data(conn, user_id):
    conn.execute("DELETE FROM ai_recommendations WHERE user_id = %s", (user_id,))
    conn.execute("DELETE FROM ai_insights WHERE user_id = %s", (user_id,))
    conn.execute("DELETE FROM user_achievements WHERE user_id = %s", (user_id,))
    conn.execute("DELETE FROM goal_milestones WHERE goal_id IN (SELECT id FROM goals WHERE user_id = %s)", (user_id,))
    conn.execute("DELETE FROM goal_history WHERE user_id = %s", (user_id,))
    conn.execute("DELETE FROM nutrition_logs WHERE user_id = %s", (user_id,))
    conn.execute("DELETE FROM activity_logs WHERE user_id = %s", (user_id,))
    conn.execute("DELETE FROM habit_logs WHERE user_id = %s", (user_id,))
    conn.execute("DELETE FROM health_metrics WHERE user_id = %s", (user_id,))
    conn.execute("DELETE FROM health_profile_history WHERE user_id = %s", (user_id,))
    conn.execute("DELETE FROM community_recipe_reviews WHERE user_id = %s", (user_id,))
    conn.execute("DELETE FROM user_generated_recipes WHERE user_id = %s", (user_id,))
    conn.execute("DELETE FROM meal_plans WHERE user_id = %s", (user_id,))
    conn.execute("DELETE FROM goals WHERE user_id = %s", (user_id,))
    conn.execute("DELETE FROM health_profiles WHERE user_id = %s", (user_id,))
    conn.execute("DELETE FROM privacy_settings WHERE user_id = %s", (user_id,))
    conn.execute("DELETE FROM settings_history WHERE user_id = %s", (user_id,))
    conn.execute("DELETE FROM consent_records WHERE user_id = %s", (user_id,))


# Seed Ana's development profile when the saved demo version is out of date
def seed_demo_user():
    if APP_ENV != "development":
        return
    from app import main

    seed_created_at = datetime.now(timezone.utc) - timedelta(days=60)
    with get_conn() as conn:
        user = conn.execute("SELECT id, created_at, demo_seed_version FROM users WHERE email = %s", (DEMO_EMAIL,)).fetchone()
        if user and user["demo_seed_version"] is not None and user["demo_seed_version"] >= DEMO_SEED_VERSION:
            return
        if user:
            user_id = user["id"]
            created_at = user["created_at"]
            clear_demo_user_data(conn, user_id)
            conn.execute(
                "UPDATE users SET email_verified = true, display_name = %s, unit_preference = 'metric', updated_at = now() WHERE id = %s",
                (encrypt_value("Ana Rivera"), user_id),
            )
        else:
            created_at = seed_created_at
            user = conn.execute(
                "INSERT INTO users (email, email_verified, password_hash, display_name, unit_preference, created_at, updated_at) VALUES (%s, true, %s, %s, 'metric', %s, %s) RETURNING id",
                (DEMO_EMAIL, main.password_hasher.hash(DEMO_PASSWORD), encrypt_value("Ana Rivera"), created_at, created_at),
            ).fetchone()
            user_id = user["id"]

    authorization = f"Bearer {main.create_access_token({'id': user_id, 'email': DEMO_EMAIL})}"
    onboarding_time = created_at.replace(hour=8)
    consent_rows = capture_seed_rows(user_id)["consent_records"]
    main.update_profile(
        main.ProfileUpdateInput(consents=main.ConsentInput(terms_of_service=True, health_data=True, ai_processing=True)),
        authorization,
    )
    settings = main.get_settings(authorization)
    shared_fields = set(settings["ai_allowed_fields"])
    shared_fields.update({"nutrition_history", "wellness_analytics"})
    main.update_settings(
        main.SettingsInput(
            display_name="Ana Rivera",
            allow_ai_processing=True,
            allow_public_profile=settings["allow_public_profile"],
            email_notifications=settings["email_notifications"],
            allow_notes_in_ai=False,
            ai_allowed_fields=sorted(shared_fields),
        ),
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

    # Use catalog recipes for Ana's nutrition history
    nutrition_profile = main.get_profile(authorization).get("profile") or {}
    _, nutrition_zone = main.nutrition_timezone(nutrition_profile)
    local_now = datetime.now(nutrition_zone)
    meal_times = [("breakfast", 8), ("lunch", 13), ("dinner", 19)]
    nutrition_days = [*range(1, 14), 20, 26, 29, 44, 58]
    nutrition_menus = [
        ("vitumbua", "ceviche", "nyama-choma"),
        ("ackee-and-saltfish", "tom-yum-goong", "harira"),
        ("ful-medames", "dal-tadka", "halaszle"),
        ("syrniki", "skabu-putra", "fanesca"),
        ("menemen", "qingzheng-yu", "olla-de-carne"),
        ("masala-dosa", "gazpacho", "kak-ik"),
        ("shakshuka", "sinigang", "garudhiya"),
    ]
    with get_conn() as conn:
        catalog_recipes = conn.execute(
            "SELECT id FROM recipes WHERE id = ANY(%s) AND calculated_nutrition_per_serving IS NOT NULL",
            (list(dict.fromkeys(recipe_id for menu in nutrition_menus for recipe_id in menu)),),
        ).fetchall()
        available_recipe_ids = {recipe["id"] for recipe in catalog_recipes}
        if any(recipe_id not in available_recipe_ids for menu in nutrition_menus for recipe_id in menu):
            raise RuntimeError("The demo nutrition seed needs all selected catalog recipes")

    nutrition_entries = []
    for day_offset in sorted(nutrition_days, reverse=True):
        log_date = local_now.date() - timedelta(days=day_offset)
        menu = nutrition_menus[day_offset % len(nutrition_menus)]
        day_entries = []
        for (meal_type, hour), recipe_id in zip(meal_times, menu):
            logged_at = datetime.combine(log_date, time(hour=hour), tzinfo=nutrition_zone)
            day_entries.append((logged_at, meal_type, recipe_id))
        nutrition_entries.extend(day_entries)
    # Route each dated log through the exact function called by its live API endpoint
    for event_time, kind, values in demo_events(local_now.date(), nutrition_zone):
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
    # Route each demo meal through the same Python calculator and history snapshot flow as a saved meal
    for event_time, meal_type, recipe_id in sorted(nutrition_entries):
        old_rows = capture_seed_rows(user_id)
        main.create_nutrition_log(
            main.NutritionLogInput(recipe_id=recipe_id, meal_type=meal_type, servings=1, logged_at=event_time),
            authorization,
        )
        with get_conn() as conn:
            set_new_row_dates(conn, user_id, old_rows, event_time)
    with get_conn() as conn:
        main.recalculate_wellness_score(conn, user_id, authorization=authorization)
    seed_demo_meal_plans(main, user_id, authorization, local_now.date(), nutrition_zone.key, nutrition_profile.get("preferred_meal_times") or {})
    seed_demo_community_reviews(user_id)
    with get_conn() as conn:
        conn.execute("UPDATE users SET demo_seed_version = %s WHERE id = %s", (DEMO_SEED_VERSION, user_id))
