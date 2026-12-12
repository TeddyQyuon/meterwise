"""Same-hour baseline for hosts without the optional machine learning stack."""
from datetime import timedelta

from .core import ApiError, add_days, day_start, iso, now, rounded
from .estate import energy_balance, ensure_estate, permitted_blocks, workspace_blocks, workspace_estate_meters


def hourly_profile(db, access, query, body):
    params = {**query, **body}
    try:
        hours = int(params.get("horizon_hours", 24))
        if not 1 <= hours <= 72:
            raise ValueError
    except (ValueError, TypeError):
        raise ApiError(400, "Choose a horizon between 1 and 72 hours.") from None
    if params.get("model_type", "lightgbm") not in ("lightgbm", "gradient_boosting", "random_forest"):
        raise ApiError(400, "Unknown forecast model.")

    workspace = access["workspace_id"]
    town, block = params.get("town", "all"), params.get("block", "all")
    permitted = permitted_blocks(access["role"], workspace_blocks(db, workspace), access.get("permitted_town"))
    blocks = [b for b in permitted if town in ("all", b["town"]) and block in ("all", b["id"])]
    if not blocks:
        raise ApiError(404, "No permitted blocks match this selection.")

    end = ensure_estate(db, workspace)
    start = add_days(end, -13)
    next_day = day_start(add_days(end, 1))
    by_block = {b["id"]: [] for b in blocks}
    for meter in workspace_estate_meters(db, workspace):
        if meter["block_id"] in by_block:
            by_block[meter["block_id"]].append(meter)

    ids = [m["id"] for meters in by_block.values() for m in meters]
    if not all(by_block.values()):
        raise ApiError(422, "Select blocks with registered meters to generate a forecast.")
    readings = db.all("SELECT meter_id,recorded_at,consumption_kwh FROM estate_readings "
                      "WHERE workspace_id=? AND recorded_at>=? AND recorded_at<? AND meter_id IN ("
                      + ",".join("?" for _ in ids) + ")",
                      [workspace, iso(day_start(start)), iso(next_day), *ids])

    result = []
    for b in blocks:
        history = []
        energy_balance(readings, by_block[b["id"]], start, end, hourly=history)
        # Never fill a missing reading with zero. Use complete hours for this block only.
        means = []
        for hour in range(24):
            valid = [p for p in history[hour::24] if p["grid"] is not None]
            if not valid:
                raise ApiError(422, "Each block needs a complete reading for every hour of the day.")
            means.append([rounded(sum(p[k] for p in valid) / len(valid)) for k in ("load", "solar")])
        hourly = []
        for step in range(hours):
            dt = next_day + timedelta(hours=step)
            load, solar = means[dt.hour]
            hourly.append({"timestamp": iso(dt), "hour": dt.hour, "predicted_load_kwh": load,
                           "predicted_solar_kwh": solar, "predicted_grid_kwh": rounded(max(0, load - solar))})
        result.append({"block_id": b["id"], "town": b["town"], "hourly": hourly})
    return {"generated_at": iso(now()), "model_type": "hourly_profile", "horizon_hours": hours,
            "blocks": result, "degraded": True}
