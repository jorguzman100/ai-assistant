# Read the signed-in user's shared health records and calculate assistant-ready comparisons
import json
import math
from datetime import datetime, time, timedelta, timezone
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from cryptography.fernet import InvalidToken

from app.database.db import decrypt_value


ACTIVITY_TYPES = {"walk", "run", "cycle", "strength", "yoga", "swim", "sport", "other"}
ACTIVITY_INTENSITIES = {"light", "moderate", "vigorous"}
HEALTH_COMPONENT_LABELS = {
    "bmi": "BMI range",
    "activity": "Activity",
    "progress": "Goal progress",
    "habits": "Health habits",
    "nutrition": "Nutrition",
}
HEALTH_METRIC_COLUMNS = {
    "weight": ("weight_kg",),
    "bmi": ("bmi", "bmi_class"),
    "wellness_score": ("wellness_score", "score_components"),
}


# Keep health data failures in the same JSON shape as the other assistant tools
def conversation_tool_error(code, message):
    return {"status": "error", "error": {"code": code, "message": message}}


# Check AI consent before reading any private health data
def conversation_tool_permissions(conn, user_id):
    row = conn.execute(
        "SELECT allow_ai_processing, ai_allowed_fields FROM privacy_settings WHERE user_id = %s",
        (user_id,),
    ).fetchone()
    if not row or not row["allow_ai_processing"]:
        return None, conversation_tool_error("sharing_disabled", "AI data access is disabled in Privacy & Settings.")
    return set(row["ai_allowed_fields"] or []), None


# Read the saved timezone only to calculate the user's local calendar ranges
def conversation_user_timezone(conn, user_id):
    row = conn.execute("SELECT extra FROM health_profiles WHERE user_id = %s", (user_id,)).fetchone()
    try:
        extra_text = decrypt_value(row["extra"]) if row and row["extra"] else "{}"
        extra = json.loads(extra_text or "{}")
        name = extra.get("timezone") if isinstance(extra, dict) else None
        return ZoneInfo(name or "UTC")
    except (InvalidToken, TypeError, ValueError, ZoneInfoNotFoundError):
        return ZoneInfo("UTC")


def _date_bounds(conn, user_id, period, selected_date):
    zone = conversation_user_timezone(conn, user_id)
    today = datetime.now(timezone.utc).astimezone(zone).date()
    if period == "date":
        first_day = selected_date
    elif period == "month":
        first_day = today - timedelta(days=29)
    else:
        first_day = today - timedelta(days=6)
    last_day = selected_date + timedelta(days=1) if period == "date" else today + timedelta(days=1)
    start = datetime.combine(first_day, time.min, tzinfo=zone).astimezone(timezone.utc)
    end = datetime.combine(last_day, time.min, tzinfo=zone).astimezone(timezone.utc)
    return zone, first_day, last_day, start, end


def _read_number(value, minimum=None, maximum=None):
    if value is None:
        return None
    try:
        number = float(decrypt_value(value))
    except (InvalidToken, TypeError, ValueError, OverflowError):
        raise ValueError("A saved health value is unreadable.") from None
    if not math.isfinite(number) or (minimum is not None and number < minimum) or (maximum is not None and number > maximum):
        raise ValueError("A saved health value is outside its valid range.")
    return number


def _read_text(value):
    if value is None:
        return None
    try:
        return decrypt_value(value)
    except InvalidToken:
        raise ValueError("A saved profile value is unreadable.") from None


def _read_json(value, expected_type):
    if value is None:
        return expected_type()
    try:
        decoded = json.loads(decrypt_value(value))
    except (InvalidToken, TypeError, ValueError, json.JSONDecodeError):
        raise ValueError("A saved profile value is unreadable.") from None
    if not isinstance(decoded, expected_type):
        raise ValueError("A saved profile value has an invalid format.")
    return decoded


def _metric_fields(metrics, period):
    requested = ["weight", "bmi", "wellness_score", "activity"] if metrics == ["all"] else metrics
    required_fields = {
        "weight": {"weight_kg"},
        "bmi": {"wellness_analytics"},
        "wellness_score": {"wellness_analytics"},
        "activity": {"activity_history"},
    }
    if period != "current":
        for name in ("weight", "bmi", "wellness_score"):
            required_fields[name].add("metric_history")
    return requested, required_fields


def _goal_rows(conn, user_id):
    rows = conn.execute(
        "SELECT topic, metric, component_key, direction, start_value, target_value, target_date, status "
        "FROM goals WHERE user_id = %s AND status = 'active' ORDER BY created_at",
        (user_id,),
    ).fetchall()
    goals = []
    for row in rows:
        try:
            start = _read_number(row["start_value"], minimum=0)
            target = _read_number(row["target_value"], minimum=0)
            topic = _read_text(row["topic"])
            metric = _read_text(row["metric"])
            component = _read_text(row["component_key"])
            direction = _read_text(row["direction"])
            if start is None or target is None or not topic or not metric or direction not in {"increase", "decrease"}:
                raise ValueError("A saved goal is incomplete.")
            goals.append({
                "topic": topic,
                "metric": metric,
                "component_key": component,
                "direction": direction,
                "start_value": start,
                "target_value": target,
                "target_date": row["target_date"].isoformat() if row["target_date"] else None,
                "status": row["status"],
            })
        except (TypeError, ValueError):
            raise ValueError("A saved goal is incomplete or unreadable.") from None
    return goals


def _goal_for_metric(goals, metric_name):
    return next((goal for goal in goals if (goal["component_key"] or goal["metric"]) == metric_name), None)


def _metric_target(conn, user_id, name, value, permissions, goals):
    goal_metric = {"weight": "weight_kg", "bmi": "bmi", "wellness_score": "wellness_score"}.get(name)
    goal = _goal_for_metric(goals, goal_metric) if goal_metric and "goals" in permissions else None
    target_value = goal["target_value"] if goal else None
    if name == "weight" and "goals" in permissions and target_value is None:
        row = conn.execute(
            "SELECT target_weight_kg FROM health_profiles WHERE user_id = %s",
            (user_id,),
        ).fetchone()
        if row and row["target_weight_kg"] is not None:
            target_value = _read_number(row["target_weight_kg"], minimum=0)
    if target_value is None:
        return None
    direction = goal["direction"] if goal else "decrease"
    difference = target_value - value if direction == "increase" else value - target_value
    decimals = 1 if name in {"weight", "bmi"} else 0
    return {
        "value": round(target_value, decimals),
        "unit": "kg" if name == "weight" else None,
        "direction": direction,
        "difference_to_target": round(difference, decimals),
        "target_date": goal["target_date"] if goal else None,
    }


def _health_rows(conn, user_id, name, period, start, end):
    columns = HEALTH_METRIC_COLUMNS[name]
    selected_columns = ", ".join(("recorded_at", "source_type", *columns))
    conditions = ["user_id = %s", f"{columns[0]} IS NOT NULL"]
    params = [user_id]
    if name == "weight" or (name == "bmi" and period != "current"):
        conditions.append("source_type IN ('weight', 'seed')")
    if period == "current":
        where = " AND ".join(conditions)
        return conn.execute(
            f"SELECT {selected_columns} FROM health_metrics WHERE {where} ORDER BY recorded_at DESC, created_at DESC LIMIT 1",
            tuple(params),
        ).fetchall()
    conditions.extend(["recorded_at >= %s", "recorded_at < %s"])
    params.extend([start, end])
    where = " AND ".join(conditions)
    return conn.execute(
        f"SELECT {selected_columns} FROM health_metrics WHERE {where} ORDER BY recorded_at, created_at",
        tuple(params),
    ).fetchall()


def _decode_metric_row(name, row):
    columns = HEALTH_METRIC_COLUMNS[name]
    value = _read_number(
        row[columns[0]],
        minimum=0 if name == "wellness_score" else 0.000001,
        maximum=100 if name == "wellness_score" else None,
    )
    decimals = 1 if name in {"weight", "bmi"} else 0
    metric = {"value": round(value, decimals), "recorded_at": row["recorded_at"].isoformat()}
    if name == "weight":
        metric["unit"] = "kg"
    if name == "bmi":
        classification = _read_text(row["bmi_class"])
        if classification not in {"underweight", "normal", "overweight", "obese"}:
            raise ValueError("The saved BMI classification is missing or invalid.")
        metric["classification"] = classification
    if name == "wellness_score":
        if not row["score_components"]:
            metric["lowest_areas_unavailable"] = "The saved wellness score has no component breakdown."
        else:
            try:
                components = _read_json(row["score_components"], dict)
                checked = {}
                for key in HEALTH_COMPONENT_LABELS:
                    component_value = float(components[key])
                    if not math.isfinite(component_value) or not 0 <= component_value <= 100:
                        raise ValueError("Invalid score component")
                    checked[key] = round(component_value)
                lowest_score = min(checked.values())
                metric["score_components"] = checked
                metric["lowest_areas"] = [
                    {"key": key, "label": HEALTH_COMPONENT_LABELS[key], "score": score}
                    for key, score in checked.items()
                    if score == lowest_score
                ]
            except (InvalidToken, KeyError, TypeError, ValueError, OverflowError):
                metric["lowest_areas_unavailable"] = "The saved wellness score components are incomplete or invalid."
    return metric


def _metric_trend(name, rows, zone):
    if len(rows) < 2:
        return {"status": "unavailable", "message": "Fewer than two saved records are available for this period."}
    points = []
    for row in rows:
        value = _read_number(
            row[HEALTH_METRIC_COLUMNS[name][0]],
            minimum=0 if name == "wellness_score" else 0.000001,
            maximum=100 if name == "wellness_score" else None,
        )
        decimals = 1 if name in {"weight", "bmi"} else 0
        local_date = row["recorded_at"].astimezone(zone).date().isoformat()
        points.append({"date": local_date, "value": round(value, decimals)})
    first = points[0]["value"]
    last = points[-1]["value"]
    change = round(last - first, 1 if name in {"weight", "bmi"} else 0)
    direction = "increased" if change > 0 else "decreased" if change < 0 else "unchanged"
    return {
        "status": "ok",
        "first_value": first,
        "last_value": last,
        "change": change,
        "direction": direction,
        "points": points,
    }


def _activity_target(conn, user_id, permissions, goals, sessions, total_minutes, period_days, has_logs):
    if period_days <= 0 or period_days == 1:
        return None
    average_sessions = sessions * 7 / period_days
    average_minutes = total_minutes * 7 / period_days
    target = None
    if "goals" in permissions:
        session_goal = _goal_for_metric(goals, "weekly_activity_sessions") or _goal_for_metric(goals, "activity_sessions") or _goal_for_metric(goals, "activity_days")
        minute_goal = _goal_for_metric(goals, "weekly_activity_minutes")
        if session_goal:
            target = {"metric": "weekly_sessions", "value": session_goal["target_value"], "unit": "sessions"}
            if has_logs:
                target["logged_weekly_average"] = round(average_sessions, 1)
                target["difference_to_target"] = round(session_goal["target_value"] - average_sessions, 1)
        elif minute_goal:
            target = {"metric": "weekly_minutes", "value": minute_goal["target_value"], "unit": "minutes"}
            if has_logs:
                target["logged_weekly_average"] = round(average_minutes, 1)
                target["difference_to_target"] = round(minute_goal["target_value"] - average_minutes, 1)
    if target is None and "weekly_activity_frequency" in permissions:
        row = conn.execute(
            "SELECT weekly_activity_sessions FROM health_profiles WHERE user_id = %s",
            (user_id,),
        ).fetchone()
        if row and row["weekly_activity_sessions"] is not None:
            value = _read_number(row["weekly_activity_sessions"], minimum=0)
            target = {"metric": "weekly_sessions", "value": value, "unit": "sessions"}
            if has_logs:
                target["logged_weekly_average"] = round(average_sessions, 1)
                target["difference_to_target"] = round(value - average_sessions, 1)
    return target


# Read requested health metrics and calculate trends and target gaps in Python
def conversation_health_metrics(conn, user_id, metrics, period, selected_date=None):
    requested, required_fields = _metric_fields(metrics, period)
    permissions, error = conversation_tool_permissions(conn, user_id)
    if error:
        return error
    zone, first_day, last_day, start, end = _date_bounds(conn, user_id, period, selected_date)
    today = datetime.now(timezone.utc).astimezone(zone).date()
    if period == "date" and selected_date > today:
        return conversation_tool_error("invalid_value", "Choose today or an earlier date for health records.")

    results = {}
    missing = []
    not_shared = {}
    goals = []
    if "goals" in permissions:
        try:
            goals = _goal_rows(conn, user_id)
        except ValueError as error:
            return conversation_tool_error("incomplete_data", str(error))

    for name in requested:
        missing_fields = sorted(required_fields[name] - permissions)
        if missing_fields:
            not_shared[name] = missing_fields
            continue
        if name == "activity":
            rows = conn.execute(
                "SELECT activity_type, intensity, duration_minutes, performed_at FROM activity_logs "
                "WHERE user_id = %s AND performed_at >= %s AND performed_at < %s ORDER BY performed_at",
                (user_id, start, end),
            ).fetchall()
            daily = {}
            activities = []
            total_minutes = 0
            for row in rows:
                try:
                    duration = _read_number(row["duration_minutes"], minimum=1, maximum=600)
                    if not duration.is_integer():
                        raise ValueError("A saved activity duration is invalid.")
                    minutes = int(duration)
                    activity_type = _read_text(row["activity_type"])
                    intensity = _read_text(row["intensity"])
                    if activity_type not in ACTIVITY_TYPES or intensity not in ACTIVITY_INTENSITIES:
                        raise ValueError("A saved activity record has an invalid type or intensity.")
                    local_day = row["performed_at"].astimezone(zone).date().isoformat()
                    group = daily.setdefault(local_day, {"date": local_day, "sessions": 0, "minutes": 0})
                    group["sessions"] += 1
                    group["minutes"] += minutes
                    activities.append({
                        "type": activity_type,
                        "intensity": intensity,
                        "duration_minutes": minutes,
                        "performed_at": row["performed_at"].isoformat(),
                    })
                    total_minutes += minutes
                except (TypeError, ValueError):
                    return conversation_tool_error("incomplete_data", "One or more saved activity records are incomplete or unreadable.")
            period_days = (last_day - first_day).days
            try:
                target = _activity_target(conn, user_id, permissions, goals, len(activities), total_minutes, period_days, bool(activities))
            except (InvalidToken, TypeError, ValueError, OverflowError):
                return conversation_tool_error("incomplete_data", "The saved activity target is incomplete or unreadable.")
            results[name] = {
                "period_start": first_day.isoformat(),
                "period_end": (last_day - timedelta(days=1)).isoformat(),
                "sessions": len(activities),
                "total_minutes": total_minutes,
                "daily_activity": list(daily.values()),
                "recent_activities": activities[-20:][::-1],
                "target": target,
                "data_status": "ok" if activities else "no_logs",
            }
            if not activities:
                missing.append(name)
                results[name]["data_note"] = "No activity logs were saved for this period; this does not establish that no activity occurred."
            continue

        try:
            rows = _health_rows(conn, user_id, name, period, start, end)
            if not rows:
                if name == "weight" and period == "current":
                    profile_row = conn.execute(
                        "SELECT weight_kg, updated_at AS recorded_at FROM health_profiles WHERE user_id = %s",
                        (user_id,),
                    ).fetchone()
                    if profile_row and profile_row["weight_kg"] is not None:
                        rows = [{"recorded_at": profile_row["recorded_at"], "weight_kg": profile_row["weight_kg"]}]
                if not rows:
                    missing.append(name)
                    continue
            current_row = rows[-1] if period != "current" else rows[0]
            current = _decode_metric_row(name, current_row)
            if period != "current":
                current["period_start"] = first_day.isoformat()
                current["period_end"] = (last_day - timedelta(days=1)).isoformat()
                current["trend"] = _metric_trend(name, rows, zone)
            value = current["value"]
            current["target"] = _metric_target(conn, user_id, name, value, permissions, goals)
            results[name] = current
        except (InvalidToken, TypeError, ValueError, OverflowError):
            return conversation_tool_error("incomplete_data", f"The saved {name.replace('_', ' ')} data is incomplete or unreadable.")

    if not results and not not_shared:
        return conversation_tool_error("no_data", "No saved health records were found for that request.")
    if not results and not_shared:
        result = conversation_tool_error("sharing_disabled", "The requested health fields are not shared for AI use.")
        result["error"]["not_shared"] = not_shared
        return result
    result = {
        "status": "partial" if missing or not_shared else "ok",
        "period": period,
        "date": selected_date.isoformat() if selected_date else None,
        "metrics": results,
    }
    if missing:
        result["missing"] = missing
    if not_shared:
        result["not_shared"] = not_shared
    return result


PROFILE_FIELD_COLUMNS = {
    "activity_level": ("activity_level",),
    "weekly_activity_frequency": ("weekly_activity_sessions",),
    "occupation_type": ("occupation_type",),
    "fitness_assessment": (
        "fitness_level", "avg_session_length", "preferred_environment", "preferred_time_of_day",
        "exercise_types", "endurance_run_minutes", "endurance_walk_minutes", "strength_pushups", "strength_squats",
    ),
    "habit_targets": (
        "avg_sleep_hours", "stress_baseline", "water_goal_glasses", "calm_minutes", "meditation_minutes",
        "outdoor_minutes", "walking_minutes", "meals_per_day",
    ),
    "dietary_preferences": ("dietary_preferences", "extra"),
    "dietary_restrictions": ("dietary_restrictions",),
    "health_limitations": ("health_limitations",),
}
PROFILE_SECTIONS = {
    "activity": {"activity_level", "weekly_activity_frequency", "occupation_type", "fitness_assessment"},
    "fitness": {"fitness_assessment", "goals"},
    "goals": {"goals"},
    "preferences": {"fitness_assessment", "habit_targets", "dietary_preferences", "dietary_restrictions", "health_limitations"},
}


def _profile_value(field, value):
    if field in {"exercise_types", "dietary_preferences", "dietary_restrictions", "health_limitations"}:
        items = _read_json(value, list)
        if any(not isinstance(item, str) for item in items):
            raise ValueError("A saved profile list contains an invalid value.")
        return items
    if field == "extra":
        extra = _read_json(value, dict)
        selected = {key: extra[key] for key in ("cuisine_preferences", "disliked_ingredients") if key in extra}
        if any(not isinstance(items, list) or any(not isinstance(item, str) for item in items) for items in selected.values()):
            raise ValueError("A saved preference list contains an invalid value.")
        return selected
    if field in {"weekly_activity_sessions", "endurance_run_minutes", "endurance_walk_minutes", "strength_pushups", "strength_squats", "avg_sleep_hours", "stress_baseline", "water_goal_glasses", "calm_minutes", "meditation_minutes", "outdoor_minutes", "walking_minutes", "meals_per_day"}:
        return _read_number(value, minimum=0)
    return _read_text(value)


def _clean_goal_history(conn, user_id):
    rows = conn.execute(
        "SELECT event_type, goal_snapshot, recorded_at FROM goal_history WHERE user_id = %s ORDER BY recorded_at DESC LIMIT 20",
        (user_id,),
    ).fetchall()
    history = []
    for row in rows:
        try:
            snapshot = _read_json(row["goal_snapshot"], dict)
            allowed = ("topic", "metric", "component_key", "direction", "start_value", "target_value", "target_date", "status")
            clean = {key: snapshot[key] for key in allowed if key in snapshot}
            for key in ("start_value", "target_value"):
                if key in clean:
                    clean[key] = float(clean[key])
                    if not math.isfinite(clean[key]) or clean[key] < 0:
                        raise ValueError("A goal history value is invalid.")
            history.append({"event": row["event_type"], "recorded_at": row["recorded_at"].isoformat(), "goal": clean})
        except (TypeError, ValueError, OverflowError):
            raise ValueError("Saved goal history is incomplete or unreadable.") from None
    return history


# Read only the profile sections that the signed-in user shared with AI
# Assistant profile calls use selected fields and never load age, gender, email, or notes
def conversation_health_profile(conn, user_id, section):
    if section not in PROFILE_SECTIONS and section != "all":
        return conversation_tool_error("invalid_value", "Choose all, activity, goals, or preferences for a health profile request.")
    permissions, error = conversation_tool_permissions(conn, user_id)
    if error:
        return error
    requested = set(PROFILE_SECTIONS[section]) if section != "all" else set().union(*PROFILE_SECTIONS.values())
    shared_fields = sorted((requested - {"goals"}) & permissions)
    not_shared = sorted((requested - {"goals"}) - permissions)
    profile = {}
    if shared_fields:
        columns = sorted({column for field in shared_fields for column in PROFILE_FIELD_COLUMNS[field]})
        row = conn.execute(
            f"SELECT {', '.join(columns)} FROM health_profiles WHERE user_id = %s",
            (user_id,),
        ).fetchone()
        if row:
            try:
                for field in shared_fields:
                    for column in PROFILE_FIELD_COLUMNS[field]:
                        value = _profile_value(column, row[column])
                        if value is not None:
                            profile[column] = value
            except (InvalidToken, TypeError, ValueError, OverflowError):
                return conversation_tool_error("incomplete_data", "One or more shared profile values are incomplete or unreadable.")
    if "goals" in requested:
        if "goals" not in permissions:
            not_shared.append("goals")
        else:
            try:
                profile["active_goals"] = _goal_rows(conn, user_id)
                profile["goal_history"] = _clean_goal_history(conn, user_id)
            except (InvalidToken, TypeError, ValueError, OverflowError):
                return conversation_tool_error("incomplete_data", "Saved goals are incomplete or unreadable.")
    if not profile and not not_shared:
        return conversation_tool_error("no_data", "No saved health profile data was found for that request.")
    if not profile and not_shared:
        return conversation_tool_error("sharing_disabled", "Share the requested profile fields in Privacy & Settings before asking about them.")
    return {
        "status": "partial" if not_shared else "ok",
        "section": section,
        "profile": profile,
        "not_shared": not_shared,
    }
