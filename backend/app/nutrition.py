# Calculate recipe nutrition from reviewed USDA ingredient records
from decimal import Decimal
import re


NUTRIENT_IDS = {
    "calories": 1008,
    "protein": 1003,
    "carbs": 1005,
    "fats": 1004,
}


class NutritionDataIncomplete(ValueError):
    pass


# Read the nutrient amount per 100 grams from a USDA record
def nutrient_amount(nutrients, nutrient_id):
    for item in nutrients:
        if item.get("id") == nutrient_id and item.get("amount") is not None:
            return Decimal(str(item["amount"]))
    return None


# Convert a liquid measure only when USDA provides a fluid portion weight
def grams_per_milliliter(portions):
    volume_ml = {
        "tsp": Decimal("4.92892"),
        "teaspoon": Decimal("4.92892"),
        "tbsp": Decimal("14.7868"),
        "tablespoon": Decimal("14.7868"),
        "cup": Decimal("236.588"),
        "fl oz": Decimal("29.5735"),
        "fluid ounce": Decimal("29.5735"),
        "pint": Decimal("473.176"),
        "quart": Decimal("946.353"),
        "gallon": Decimal("3785.41"),
    }
    for portion in portions:
        modifier = (portion.get("modifier") or "").casefold()
        value = portion.get("value") or portion.get("amount") or 1
        grams = portion.get("gramWeight") or portion.get("grams")
        if not grams:
            continue
        for unit, milliliters in volume_ml.items():
            if re.search(r"\b" + re.escape(unit) + r"s?\b", modifier):
                return Decimal(str(grams)) / (Decimal(str(value)) * milliliters)
    return None


# Convert recipe measures only when USDA provides a matching portion
def ingredient_grams(quantity, unit, portions):
    if not isinstance(quantity, (int, float, Decimal)) or quantity <= 0:
        return None
    if unit in {"g", "kg"}:
        return Decimal(str(quantity)) * (Decimal("1000") if unit == "kg" else Decimal("1"))
    if unit in {"ml", "l"}:
        density = grams_per_milliliter(portions)
        if density is None:
            return None
        volume = Decimal(str(quantity)) * (Decimal("1000") if unit == "l" else Decimal("1"))
        return volume * density

    unit_names = {
        "tsp": {"tsp", "teaspoon"},
        "tbsp": {"tbsp", "tablespoon"},
        "piece": {"piece", "pieces"},
        "clove": {"clove", "cloves"},
        "slice": {"slice", "slices"},
        "sprig": {"sprig", "sprigs"},
        "pinch": {"pinch", "pinches"},
    }.get(unit)
    if not unit_names:
        return None
    for portion in portions:
        modifier = (portion.get("modifier") or "").casefold()
        if not any(re.search(r"\b" + re.escape(name) + r"\b", modifier) for name in unit_names):
            continue
        value = portion.get("value") or portion.get("amount") or 1
        grams = portion.get("gramWeight") or portion.get("grams")
        if value and grams:
            return Decimal(str(quantity)) * Decimal(str(grams)) / Decimal(str(value))
    return None


# Calculate totals and per-serving values from stored ingredient quantities
def calculate_recipe_nutrition(conn, recipe_id, servings=None):
    recipe = conn.execute(
        "SELECT servings, source_nutrition_per_serving FROM recipes WHERE id = %s",
        (recipe_id,),
    ).fetchone()
    if recipe is None:
        raise ValueError("Recipe was not found")

    base_servings = Decimal(str(recipe["servings"]))
    requested_servings = base_servings if servings is None else Decimal(str(servings))
    if requested_servings <= 0:
        raise ValueError("Servings must be greater than zero")

    rows = conn.execute(
        "SELECT ri.name, ri.quantity_metric, ri.unit_metric, ri.source_quantity, ri.source_unit, ri.fdc_id, nf.nutrients, nf.portions "
        "FROM recipe_ingredients ri LEFT JOIN nutrition_foods nf ON nf.fdc_id = ri.fdc_id "
        "WHERE ri.recipe_id = %s ORDER BY ri.line_number",
        (recipe_id,),
    ).fetchall()
    if not rows:
        raise NutritionDataIncomplete("Recipe has no ingredient records")

    factor = requested_servings / base_servings
    totals = {key: Decimal("0") for key in NUTRIENT_IDS}
    micro_totals = {}
    micro_units = {}
    micro_coverage = {}
    missing = []

    for row in rows:
        if row["fdc_id"] is None or row["quantity_metric"] is None or not row["nutrients"]:
            missing.append(row["name"])
            continue

        portions = row["portions"] or []
        if row["quantity_metric"] is not None:
            quantity = ingredient_grams(row["quantity_metric"], row["unit_metric"], portions)
        else:
            quantity = ingredient_grams(row["source_quantity"], row["source_unit"], portions)
        if quantity is None:
            missing.append(row["name"])
            continue
        quantity *= factor

        for key, nutrient_id in NUTRIENT_IDS.items():
            amount = nutrient_amount(row["nutrients"], nutrient_id)
            if amount is None:
                missing.append(row["name"])
                break
            totals[key] += amount * quantity / Decimal("100")

        seen_micronutrients = set()
        for item in row["nutrients"]:
            nutrient_id = item.get("id")
            amount = item.get("amount")
            if nutrient_id not in NUTRIENT_IDS.values() and amount is not None and nutrient_id not in seen_micronutrients:
                seen_micronutrients.add(nutrient_id)
                micro_totals[nutrient_id] = micro_totals.get(nutrient_id, Decimal("0")) + (
                    Decimal(str(amount)) * quantity / Decimal("100")
                )
                micro_units[nutrient_id] = item.get("unit")
                micro_coverage[nutrient_id] = micro_coverage.get(nutrient_id, 0) + 1

    nutrition_method = "usda_ingredients"
    if missing:
        source = recipe["source_nutrition_per_serving"] or {}
        source_keys = {"calories": "calories", "protein": "protein", "carbs": "carbs", "fats": "fat"}
        if not all(source.get(source_key) is not None for source_key in source_keys.values()):
            names = ", ".join(dict.fromkeys(missing))
            raise NutritionDataIncomplete(f"Nutrition data needs review for: {names}")
        totals = {
            key: Decimal(str(source[source_key])) * requested_servings
            for key, source_key in source_keys.items()
        }
        nutrition_method = "unitools_per_serving_estimate"

    per_serving = {key: value / requested_servings for key, value in totals.items()}
    micronutrients = {
        str(nutrient_id): {
            "amount": float(micro_totals[nutrient_id] / requested_servings)
            if micro_coverage[nutrient_id] == len(rows) else None,
            "unit": micro_units[nutrient_id],
            "covered_ingredients": micro_coverage[nutrient_id],
            "total_ingredients": len(rows),
        }
        for nutrient_id in micro_totals
    }
    return {
        "recipe_id": recipe_id,
        "servings": float(requested_servings),
        "nutrition_method": nutrition_method,
        "totals": {key: float(value) for key, value in totals.items()},
        "per_serving": {key: float(value) for key, value in per_serving.items()},
        "micronutrients_per_serving": micronutrients,
    }
