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


# Calculate calories, macros, and eight micronutrients from ingredient profiles
def calculate_recipe_nutrition(conn, recipe_id, servings=None):
    recipe = conn.execute(
        'SELECT servings FROM recipes WHERE id = %s',
        (recipe_id,),
    ).fetchone()
    if recipe is None:
        raise ValueError('Recipe was not found')

    base_servings = Decimal(str(recipe['servings']))
    requested_servings = base_servings if servings is None else Decimal(str(servings))
    if requested_servings <= 0:
        raise ValueError('Servings must be greater than zero')

    rows = conn.execute(
        'SELECT ri.line_number, ri.ingredient_id, ri.name, ri.quantity_metric, ri.unit_metric, ri.quantity_status, '
        'ri.note, ri.included_in_nutrition, i.nutrition_profile '
        'FROM recipe_ingredients ri JOIN ingredients i ON i.id = ri.ingredient_id '
        'WHERE ri.recipe_id = %s ORDER BY ri.line_number',
        (recipe_id,),
    ).fetchall()
    included_rows = [row for row in rows if row['included_in_nutrition']]
    if not included_rows:
        raise NutritionDataIncomplete('Recipe has no ingredients included in nutrition')

    base_totals = {name: Decimal('0') for name in NUTRIENTS}
    estimated_ingredients = {name: set() for name in NUTRIENTS}
    assumed_quantity_lines = []
    for row in included_rows:
        profile = row['nutrition_profile'] or {}
        grams = ingredient_grams(row['quantity_metric'], row['unit_metric'], profile)
        if grams is None:
            raise NutritionDataIncomplete(f"Quantity is unresolved for {row['name']}")
        if row['quantity_status'] == 'assumed' or (row['unit_metric'] == 'ml' and profile.get('density_source') != 'USDA FoodData Central'):
            assumed_quantity_lines.append({
                'line_number': row['line_number'],
                'ingredient_id': row['ingredient_id'],
                'name': row['name'],
                'quantity': float(row['quantity_metric']),
                'unit': row['unit_metric'],
                'assumption': 'recommended quantity' if row['quantity_status'] == 'assumed' else f"estimated density: {profile.get('density_g_per_ml')} g/ml",
                'note': row['note'],
            })
        nutrient_values = profile.get('nutrition_per_100g') or {}
        for name in NUTRIENTS:
            value = nutrient_values.get(name)
            if not value or value.get('amount') is None:
                raise NutritionDataIncomplete(f"{name} is missing for {row['name']}")
            amount = Decimal(str(value['amount']))
            base_totals[name] += amount * grams / Decimal('100')
            if value.get('source') != 'USDA FoodData Central':
                estimated_ingredients[name].add(row['ingredient_id'])

    factor = requested_servings / base_servings
    totals = {name: float(value * factor) for name, value in base_totals.items()}
    per_serving = {name: float(value / base_servings) for name, value in base_totals.items()}
    micronutrients_per_serving = {
        name: {
            'amount': per_serving[name],
            'unit': unit,
            'estimated_ingredients': len(estimated_ingredients[name]),
            'total_ingredients': len(included_rows),
        }
        for name, unit in MICRONUTRIENTS.items()
    }
    return {
        'recipe_id': recipe_id,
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
        'excluded_ingredient_lines': len(rows) - len(included_rows),
    }


# Save the current calculated values after seeding or an ingredient edit
def save_recipe_nutrition(conn, recipe_id):
    nutrition = calculate_recipe_nutrition(conn, recipe_id)
    conn.execute(
        'UPDATE recipes SET calculated_nutrition_per_serving = %s, updated_at = now() WHERE id = %s',
        (Jsonb(nutrition), recipe_id),
    )
    return nutrition


# Scale totals for the selected servings while keeping per-serving values
def scale_recipe_nutrition(conn, recipe_id, servings):
    recipe = conn.execute(
        'SELECT servings, calculated_nutrition_per_serving FROM recipes WHERE id = %s',
        (recipe_id,),
    ).fetchone()
    if recipe is None:
        raise ValueError('Recipe was not found')
    if recipe['calculated_nutrition_per_serving'] is None:
        raise NutritionDataIncomplete('Recipe nutrition has not been calculated')

    requested_servings = Decimal(str(servings))
    if requested_servings <= 0:
        raise ValueError('Servings must be greater than zero')

    nutrition = dict(recipe['calculated_nutrition_per_serving'])
    factor = requested_servings / Decimal(str(recipe['servings']))
    nutrition['servings'] = float(requested_servings)
    nutrition['totals'] = {
        key: float(Decimal(str(value)) * factor)
        for key, value in nutrition['totals'].items()
    }
    return nutrition
