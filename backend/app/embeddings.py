# Build catalog embeddings and rank only records cleared by exact filters
import hashlib
import json
import math
import os
import sys
from pathlib import Path

import httpx


MODEL = "text-embedding-3-small"
OPENROUTER_MODEL = "openai/text-embedding-3-small"
DIMENSIONS = 1536
BATCH_SIZE = 64
DATA_FOLDER = Path(__file__).parent / "database"
CATALOG_PATH = DATA_FOLDER / "recipes.json"
EMBEDDING_PATH = DATA_FOLDER / "embeddings.json"
OPENAI_API_KEY = os.getenv("OPENAI_API_KEY", "")
OPENROUTER_API_KEY = os.getenv("OPENROUTER_API_KEY", "")


class EmbeddingError(RuntimeError):
    pass


# Build the searchable text from the same catalog fields used by the seed
# Prices, quantities, allergens, and health data stay out of vectors

def build_catalog_texts(recipe_data, ingredient_metadata):
    country_cuisines = {
        country["code"]: country.get("cuisine", {}).get("en")
        for country in recipe_data.get("countries", [])
    }
    recipe_texts = {}
    for recipe in recipe_data.get("recipes", []):
        recipe_id = recipe["slug"]
        recipe_ingredients = [
            value.get("name", {}).get("en", value["id"])
            for value in recipe.get("ingredients", [])
        ]
        preparation = [
            step.get("text", {}).get("en", "")
            for step in recipe.get("steps", [])
        ]
        fields = [
            f"Title: {recipe.get('name', {}).get('en', recipe_id)}",
            f"Summary: {recipe.get('summary', {}).get('en', '')}",
            f"Cuisine: {country_cuisines.get(recipe.get('country'), '') or ''}",
            f"Meal type: {recipe.get('category', '') or ''}",
            f"Dietary tags: {', '.join(recipe.get('diets', []))}",
            f"Ingredients: {', '.join(recipe_ingredients)}",
            f"Preparation: {' '.join(preparation)}",
        ]
        recipe_texts[recipe_id] = "\n".join(fields)

    ingredient_texts = {}
    for ingredient in recipe_data.get("ingredients", []):
        ingredient_id = ingredient["id"]
        aliases = ingredient.get("aliases", [])
        _, _, shopping_category, _ = ingredient_metadata([
            ingredient.get("name", ingredient_id),
            *aliases,
        ])
        fields = [
            f"Ingredient: {ingredient.get('name', ingredient_id)}",
            f"Aliases: {', '.join(aliases)}",
            f"Shopping category: {shopping_category}",
        ]
        ingredient_texts[ingredient_id] = "\n".join(fields)

    if len(recipe_texts) < 500 or len(ingredient_texts) < 500:
        raise ValueError("The catalog needs at least 500 recipes and 500 ingredients")
    if len(recipe_texts) != len(recipe_data.get("recipes", [])):
        raise ValueError("The recipe catalog contains duplicate IDs")
    if len(ingredient_texts) != len(recipe_data.get("ingredients", [])):
        raise ValueError("The ingredient catalog contains duplicate IDs")
    return {"recipes": recipe_texts, "ingredients": ingredient_texts}


def valid_vector(vector):
    return (
        isinstance(vector, list)
        and len(vector) == DIMENSIONS
        and all(isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value) for value in vector)
    )


# Reject a provider response unless it matches the catalog model and vector size
def validate_embedding_response(data, expected_count, provider):
    response_model = data.get("model", "")
    if not isinstance(response_model, str) or response_model.removeprefix("openai/") != MODEL:
        raise EmbeddingError(f"{provider} returned a different embedding model")
    items = data.get("data")
    if not isinstance(items, list) or len(items) != expected_count:
        raise EmbeddingError(f"{provider} returned the wrong number of embeddings")
    if any(not isinstance(item, dict) for item in items):
        raise EmbeddingError(f"{provider} returned invalid embedding items")
    items = sorted(items, key=lambda item: item.get("index", -1))
    if [item.get("index") for item in items] != list(range(expected_count)):
        raise EmbeddingError(f"{provider} returned invalid embedding indexes")

    vectors = []
    for item in items:
        vector = item.get("embedding")
        if not valid_vector(vector):
            raise EmbeddingError(f"{provider} returned an invalid vector")
        vectors.append([float(value) for value in vector])
    return vectors


def provider_http_error(provider, status_code):
    if status_code == 401:
        return f"{provider} rejected the API key (401). Check the configured key."
    if status_code == 402:
        return f"{provider} has no available credit for this request (402)."
    if status_code == 403:
        return f"{provider} denied the request (403). Check the key limit and account access."
    if status_code == 429:
        return f"{provider} rate limited the request (429). Retry later."
    if status_code in {408, 504}:
        return f"{provider} timed out. Retry the embedding request."
    if status_code >= 500:
        return f"{provider} is temporarily unavailable ({status_code}). Retry later."
    return f"{provider} rejected the embedding request ({status_code}). Check the request settings."


# Send the same model, input text, and dimensions to either API

def request_embeddings(provider, texts):
    if provider == "OpenAI":
        api_key = OPENAI_API_KEY
        url = "https://api.openai.com/v1/embeddings"
        model = MODEL
        routing = None
    else:
        api_key = OPENROUTER_API_KEY
        url = "https://openrouter.ai/api/v1/embeddings"
        model = OPENROUTER_MODEL
        routing = {"only": ["OpenAI"], "allow_fallbacks": False}

    body = {"model": model, "input": texts, "dimensions": DIMENSIONS}
    if routing is not None:
        body["provider"] = routing
    try:
        response = httpx.post(
            url,
            headers={"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"},
            json=body,
            timeout=60,
        )
        response.raise_for_status()
        return validate_embedding_response(response.json(), len(texts), provider)
    except httpx.HTTPStatusError as error:
        raise EmbeddingError(provider_http_error(provider, error.response.status_code)) from None
    except httpx.TimeoutException:
        raise EmbeddingError(f"{provider} embedding request timed out. Retry later.") from None
    except httpx.TransportError:
        raise EmbeddingError(f"{provider} embedding service could not be reached. Retry later.") from None
    except json.JSONDecodeError:
        raise EmbeddingError(f"{provider} returned invalid response data. Retry later.") from None
    except EmbeddingError:
        raise
    except (AttributeError, KeyError, TypeError, ValueError):
        raise EmbeddingError(f"{provider} returned an invalid embedding response. Retry later.") from None


# Try direct OpenAI first, then the OpenAI provider through OpenRouter

def embed_texts(texts):
    if not texts:
        return [], ""

    direct_error = None
    if OPENAI_API_KEY:
        try:
            return request_embeddings("OpenAI", texts), "OpenAI"
        except EmbeddingError as error:
            direct_error = error

    if OPENROUTER_API_KEY:
        try:
            return request_embeddings("OpenRouter", texts), "OpenRouter"
        except EmbeddingError as error:
            if direct_error:
                raise EmbeddingError(f"{error} Direct OpenAI also failed.") from None
            raise

    if direct_error:
        raise EmbeddingError(f"{direct_error} OpenRouter is not configured.") from None
    raise EmbeddingError("Set OPENAI_API_KEY or OPENROUTER_API_KEY to create embeddings")


def record_hash(text):
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


# Generate changed catalog records and keep vectors keyed by their stable IDs

def create_catalog_embedding_seed(ingredient_metadata):
    recipe_data = json.loads(CATALOG_PATH.read_text(encoding="utf-8"))
    catalog_texts = build_catalog_texts(recipe_data, ingredient_metadata)
    artifact = {
        "metadata": {
            "model": MODEL,
            "dimensions": DIMENSIONS,
            "recipe_source": "UniTools World Recipes",
            "recipe_source_url": recipe_data.get("landingPage", "https://theunitools.com/en/data"),
            "recipe_license": recipe_data.get("license", "CC BY-SA 4.0"),
            "recipe_license_url": recipe_data.get("licenseUrl", "https://creativecommons.org/licenses/by-sa/4.0/"),
            "artifact_license": recipe_data.get("license", "CC BY-SA 4.0"),
            "artifact_license_url": recipe_data.get("licenseUrl", "https://creativecommons.org/licenses/by-sa/4.0/"),
            "attribution": recipe_data.get("attribution", "UniTools — theunitools.com"),
            "ingredient_sources": ["USDA FoodData Central (CC0 1.0)", "AI estimates labeled in the catalog"],
        },
        "recipes": {},
        "ingredients": {},
    }
    old_artifact = {}
    if EMBEDDING_PATH.exists():
        try:
            previous = json.loads(EMBEDDING_PATH.read_text(encoding="utf-8"))
            previous_metadata = previous.get("metadata", {})
            if previous_metadata.get("model") == MODEL and previous_metadata.get("dimensions") == DIMENSIONS:
                old_artifact = previous
        except (OSError, json.JSONDecodeError):
            old_artifact = {}

    providers_used = set()
    regenerated = {"recipes": 0, "ingredients": 0}
    for record_type, texts_by_id in catalog_texts.items():
        old_records = old_artifact.get(record_type, {})
        changed = []
        for record_id, text in texts_by_id.items():
            record = old_records.get(record_id) if isinstance(old_records, dict) else None
            if (
                isinstance(record, dict)
                and record.get("source_hash") == record_hash(text)
                and valid_vector(record.get("embedding"))
            ):
                artifact[record_type][record_id] = record
                provider = record.get("provider")
                if provider in {"OpenAI", "OpenRouter"}:
                    providers_used.add(provider)
            else:
                changed.append((record_id, text))

        regenerated[record_type] = len(changed)
        for start in range(0, len(changed), BATCH_SIZE):
            batch = changed[start:start + BATCH_SIZE]
            vectors, provider = embed_texts([text for _, text in batch])
            providers_used.add(provider)
            for (record_id, text), vector in zip(batch, vectors):
                artifact[record_type][record_id] = {
                    "source_hash": record_hash(text),
                    "embedding": vector,
                    "provider": provider,
                }

    artifact["metadata"]["providers_used"] = sorted(providers_used)
    EMBEDDING_PATH.write_text(
        json.dumps(artifact, ensure_ascii=False, separators=(",", ":"), sort_keys=True) + "\n",
        encoding="utf-8",
    )
    return len(artifact["recipes"]), len(artifact["ingredients"]), sorted(providers_used), regenerated


# Load only a complete artifact whose source text, IDs, model, and dimensions match

def load_catalog_embeddings(conn, recipe_data, ingredient_metadata):
    if not EMBEDDING_PATH.exists():
        raise FileNotFoundError("The tracked catalog embedding artifact is missing")

    artifact = json.loads(EMBEDDING_PATH.read_text(encoding="utf-8"))
    metadata = artifact.get("metadata", {})
    if metadata.get("model") != MODEL or metadata.get("dimensions") != DIMENSIONS:
        raise ValueError("The catalog embedding artifact uses the wrong model or dimensions")

    catalog_texts = build_catalog_texts(recipe_data, ingredient_metadata)
    for record_type, table in (("recipes", "recipes"), ("ingredients", "ingredients")):
        records = artifact.get(record_type)
        texts_by_id = catalog_texts[record_type]
        if not isinstance(records, dict) or set(records) != set(texts_by_id):
            raise ValueError(f"The {record_type} embedding IDs do not match the catalog")

        for record_id, text in texts_by_id.items():
            record = records[record_id]
            if record.get("source_hash") != record_hash(text):
                raise ValueError(f"The {record_type} embedding for {record_id} is out of date")
            vector = record.get("embedding")
            if not valid_vector(vector):
                raise ValueError(f"The {record_type} embedding for {record_id} is invalid")
            vector_text = "[" + ",".join(format(float(value), ".9g") for value in vector) + "]"
            updated = conn.execute(
                f"UPDATE {table} SET embedding = %s::vector, embedding_model = %s, embedding_source_hash = %s WHERE id = %s",
                (vector_text, MODEL, record["source_hash"], record_id),
            )
            if updated.rowcount != 1:
                raise ValueError(f"The {record_type} record {record_id} was not found")
    print(f"\033[1;32m[EMBEDDINGS] Catalog vectors loaded: {len(catalog_texts['recipes'])} recipes and {len(catalog_texts['ingredients'])} ingredients\033[0m", flush=True)


# Build a query from the live request and relevant soft preferences only
def build_query_text(query, soft_preferences=()):
    if not isinstance(query, str) or not query.strip():
        raise ValueError("A search request is required")
    preferences = [
        preference.strip()
        for preference in soft_preferences
        if isinstance(preference, str) and preference.strip()
    ]
    if preferences:
        return f"Request: {query.strip()}\nSoft preferences: {', '.join(preferences)}"
    return f"Request: {query.strip()}"


# Embed the live request once so recipe and ingredient retrieval share the same API call
def embed_query_vector(query, soft_preferences=()):
    query_vector, _ = embed_texts([build_query_text(query, soft_preferences)])
    return query_vector[0]


# Rank only stable IDs already returned by exact eligibility checks

def rank_eligible_recipes(conn, query, eligible_recipe_ids, soft_preferences=(), limit=3, query_vector=None):
    if eligible_recipe_ids is None:
        raise ValueError("Exact recipe eligibility checks must run before semantic ranking")
    eligible_ids = sorted(set(eligible_recipe_ids))
    if not eligible_ids:
        return []
    if limit < 1:
        raise ValueError("The result limit must be positive")

    vector = query_vector if query_vector is not None else embed_query_vector(query, soft_preferences)
    vector_text = "[" + ",".join(format(value, ".9g") for value in vector) + "]"
    candidates = conn.execute(
        "SELECT r.id, 1 - (r.embedding <=> %s::vector) AS similarity, "
        "COALESCE(c.average_rating, 0)::float8 AS average_rating, COALESCE(c.review_count, 0)::int AS review_count "
        "FROM recipes r LEFT JOIN ("
        "SELECT recipe_id, AVG(rating)::float8 AS average_rating, COUNT(*)::int AS review_count "
        "FROM community_recipe_reviews WHERE status = 'approved' AND recipe_id = ANY(%s) GROUP BY recipe_id"
        ") c ON c.recipe_id = r.id "
        "WHERE r.id = ANY(%s) AND r.embedding IS NOT NULL AND r.embedding_model = %s "
        "ORDER BY r.embedding <=> %s::vector LIMIT %s",
        (vector_text, eligible_ids, eligible_ids, MODEL, vector_text, limit * 3),
    ).fetchall()
    ranked = [dict(row) for row in candidates]
    for row in ranked:
        row["is_verified"] = row["review_count"] > 0
    ranked.sort(
        key=lambda row: (
            row["average_rating"] >= 4.0,
            row["average_rating"] if row["average_rating"] >= 4.0 else 0,
            row["similarity"],
        ),
        reverse=True,
    )
    return ranked[:limit]


# Rank only stable ingredient IDs already returned by exact eligibility checks

def rank_eligible_ingredients(conn, query, eligible_ingredient_ids, soft_preferences=(), limit=5, query_vector=None):
    if eligible_ingredient_ids is None:
        raise ValueError("Exact ingredient eligibility checks must run before semantic ranking")
    eligible_ids = sorted(set(eligible_ingredient_ids))
    if not eligible_ids:
        return []
    if limit < 1:
        raise ValueError("The result limit must be positive")

    vector = query_vector if query_vector is not None else embed_query_vector(query, soft_preferences)
    vector_text = "[" + ",".join(format(value, ".9g") for value in vector) + "]"
    return conn.execute(
        "SELECT id, 1 - (embedding <=> %s::vector) AS similarity "
        "FROM ingredients WHERE id = ANY(%s) AND embedding IS NOT NULL AND embedding_model = %s "
        "ORDER BY embedding <=> %s::vector LIMIT %s",
        (vector_text, eligible_ids, MODEL, vector_text, limit),
    ).fetchall()


# Build the tracked artifact from the catalog source file

def main():
    from app.database.seed import ingredient_metadata

    try:
        recipe_count, ingredient_count, providers, regenerated = create_catalog_embedding_seed(ingredient_metadata)
    except EmbeddingError as error:
        print(f"\033[1;31m[EMBEDDINGS] Catalog vector preparation failed: {error}\033[0m", file=sys.stderr, flush=True)
        raise SystemExit(1) from None
    print(
        f"\033[1;32m[EMBEDDINGS] Catalog vectors prepared: {recipe_count} recipes and {ingredient_count} ingredients "
        f"with {MODEL} at {DIMENSIONS} dimensions; regenerated "
        f"{regenerated['recipes']} recipes and {regenerated['ingredients']} ingredients "
        f"using {', '.join(providers)}\033[0m"
    )


if __name__ == "__main__":
    main()
