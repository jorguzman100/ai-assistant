# Calculate recipe nutrition from the ingredient profiles stored in PostgreSQL
from decimal import Decimal

from psycopg.types.json import Jsonb


MACRONUTRIENTS = {
    'calories': 'kcal',
    'protein': 'g',
    'carbs': 'g',
    'fats': 'g',
}

MICRONUTRIENTS = {
    'iron': 'mg',
    'vitamin_d': 'µg',
    'vitamin_b12': 'µg',
    'calcium': 'mg',
    'magnesium': 'mg',
    'potassium': 'mg',
    'vitamin_c': 'mg',
    'omega_3': 'g',
}

MICRONUTRIENT_REFERENCES = {
    'iron': 18,
    'vitamin_d': 20,
    'vitamin_b12': 2.4,
    'calcium': 1300,
    'magnesium': 420,
    'potassium': 4700,
    'vitamin_c': 90,
    'omega_3': 1.6,
}

NUTRIENTS = {**MACRONUTRIENTS, **MICRONUTRIENTS}


class NutritionDataIncomplete(ValueError):
    pass


def ingredient_grams(quantity, unit, nutrition_profile):
    if quantity is None or quantity <= 0:
        return None
    if unit == 'g':
        return Decimal(str(quantity))
    if unit == 'ml':
        density = nutrition_profile.get('density_g_per_ml')
        if density is None or Decimal(str(density)) <= 0:
            return None
        return Decimal(str(quantity)) * Decimal(str(density))
    return None


# Calculate nutrition for catalog or generated recipe lines using database profiles
def calculate_ingredient_nutrition(conn, ingredient_lines, base_servings, servings=None):
    base_servings = Decimal(str(base_servings))
    requested_servings = base_servings if servings is None else Decimal(str(servings))
    if base_servings <= 0 or requested_servings <= 0:
        raise ValueError('Servings must be greater than zero')
    if not ingredient_lines:
        raise NutritionDataIncomplete('Recipe has no ingredients included in nutrition')

    ingredient_ids = list(dict.fromkeys(line['ingredient_id'] for line in ingredient_lines))
    rows = conn.execute(
        'SELECT id, name, nutrition_profile FROM ingredients WHERE id = ANY(%s)',
        (ingredient_ids,),
    ).fetchall()
    profiles = {row['id']: row for row in rows}
    if len(profiles) != len(ingredient_ids):
        raise NutritionDataIncomplete('An ingredient is missing from the catalog')

    base_totals = {name: Decimal('0') for name in NUTRIENTS}
    estimated_ingredients = {name: set() for name in NUTRIENTS}
    assumed_quantity_lines = []
    scale_factor = requested_servings / base_servings
    scaled_ingredients = []
    for line_number, line in enumerate(ingredient_lines, start=1):
        ingredient_id = line['ingredient_id']
        ingredient = profiles[ingredient_id]
        name = line.get('name') or ingredient['name']
        if line.get('quantity_metric') is None or line.get('unit_metric') not in {'g', 'ml'}:
            raise NutritionDataIncomplete(f'Quantity is unresolved for {name}')
        quantity = Decimal(str(line['quantity_metric']))
        unit = line['unit_metric']
        profile = ingredient['nutrition_profile'] or {}
        grams = ingredient_grams(quantity, unit, profile)
        if grams is None:
            raise NutritionDataIncomplete(f'Quantity is unresolved for {name}')
        # Scale the catalog's dry rice profile to the cooked weight before summing nutrients
        if 'cooked rice' in name.casefold():
            raw_calories = (profile.get('nutrition_per_100g') or {}).get('calories', {}).get('amount')
            if raw_calories:
                grams *= Decimal('130') / Decimal(str(raw_calories))
        quantity_status = line.get('quantity_status', 'assumed')
        if quantity_status == 'assumed' or (unit == 'ml' and profile.get('density_source') != 'USDA FoodData Central'):
            assumed_quantity_lines.append({
                'line_number': line.get('line_number', line_number),
                'ingredient_id': ingredient_id,
                'name': name,
                'quantity': float(quantity),
                'unit': unit,
                'assumption': 'recommended quantity' if quantity_status == 'assumed' else f"estimated density: {profile.get('density_g_per_ml')} g/ml",
                'note': line.get('note'),
            })
        nutrient_values = profile.get('nutrition_per_100g') or {}
        for nutrient_name in NUTRIENTS:
            value = nutrient_values.get(nutrient_name)
            if not value or value.get('amount') is None:
                raise NutritionDataIncomplete(f'{nutrient_name} is missing for {name}')
            amount = Decimal(str(value['amount']))
            base_totals[nutrient_name] += amount * grams / Decimal('100')
            if value.get('source') != 'USDA FoodData Central':
                estimated_ingredients[nutrient_name].add(ingredient_id)
        scaled_ingredients.append({
            'ingredient_id': ingredient_id,
            'name': name,
            'quantity_metric': float(quantity * scale_factor),
            'unit_metric': unit,
            'quantity_status': quantity_status,
            'note': line.get('note'),
        })

    totals = {name: float(value * scale_factor) for name, value in base_totals.items()}
    per_serving = {name: float(value / base_servings) for name, value in base_totals.items()}
    micronutrient_reference_total = sum(
        per_serving[name] / reference for name, reference in MICRONUTRIENT_REFERENCES.items()
    )
    micronutrients_per_serving = {
        name: {
            'amount': per_serving[name],
            'unit': unit,
            'estimated_ingredients': len(estimated_ingredients[name]),
            'total_ingredients': len(ingredient_lines),
            'reference_amount': MICRONUTRIENT_REFERENCES[name],
            'reference_percent': round(per_serving[name] / MICRONUTRIENT_REFERENCES[name] * 100, 1),
            'chart_percent': round(
                per_serving[name] / MICRONUTRIENT_REFERENCES[name] / micronutrient_reference_total * 100, 2
            ) if micronutrient_reference_total else 0,
        }
        for name, unit in MICRONUTRIENTS.items()
    }
    return {
        'servings': float(requested_servings),
        'complete': True,
        'nutrition_method': 'python_from_ingredient_profiles',
        'nutrient_units': NUTRIENTS,
        'totals': totals,
        'per_serving': {name: per_serving[name] for name in MACRONUTRIENTS},
        'micronutrients_per_serving': micronutrients_per_serving,
        'estimated_ingredients': {
            name: sorted(values, key=str.casefold)
            for name, values in estimated_ingredients.items()
        },
        'assumed_quantity_lines': assumed_quantity_lines,
        'excluded_ingredient_lines': 0,
        'scaled_ingredients': scaled_ingredients,
    }


# Calculate a stored catalog recipe from its normalized ingredient lines
def calculate_recipe_nutrition(conn, recipe_id, servings=None):
    recipe = conn.execute('SELECT servings FROM recipes WHERE id = %s', (recipe_id,)).fetchone()
    if recipe is None:
        raise ValueError('Recipe was not found')
    rows = conn.execute(
        'SELECT line_number, ingredient_id, name, quantity_metric, unit_metric, quantity_status, note, included_in_nutrition '
        'FROM recipe_ingredients WHERE recipe_id = %s ORDER BY line_number',
        (recipe_id,),
    ).fetchall()
    included_rows = [dict(row) for row in rows if row['included_in_nutrition']]
    nutrition = calculate_ingredient_nutrition(conn, included_rows, recipe['servings'], servings)
    nutrition['recipe_id'] = recipe_id
    nutrition['excluded_ingredient_lines'] = len(rows) - len(included_rows)
    return nutrition


# Save the current calculated values after seeding or an ingredient edit
def save_recipe_nutrition(conn, recipe_id):
    nutrition = calculate_recipe_nutrition(conn, recipe_id)
    conn.execute(
        'UPDATE recipes SET calculated_nutrition_per_serving = %s, updated_at = now() WHERE id = %s',
        (Jsonb(nutrition), recipe_id),
    )
    return nutrition


# Recalculate totals and ingredient amounts for the selected serving count
def scale_recipe_nutrition(conn, recipe_id, servings):
    return calculate_recipe_nutrition(conn, recipe_id, servings)
