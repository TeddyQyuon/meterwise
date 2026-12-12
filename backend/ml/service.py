"""Estate ML Service Layer.

Bridges the MeterWise database, estate metadata, LightGBM forecasting,
and Isolation Forest anomaly detection to provide high-performance ML analytics.
"""
from typing import Any, Dict, List, Optional

import pandas as pd

from ..core import ApiError, add_days, day_start, iso, now, rounded
from ..estate import ensure_estate, permitted_blocks, workspace_blocks, workspace_estate_meters
from .anomaly import EstateAnomalyDetector
from .forecasting import EnergyDemandSolarForecaster
from .schemas import (
    AnomalyResponse,
    AnomalySummary,
    BlockForecast,
    ForecastResponse,
    ForecastSummary,
)


def get_ml_forecast(
    db: Any,
    access: Dict[str, Any],
    query: Optional[Dict[str, Any]] = None,
    body: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """Train/infer energy demand and rooftop solar forecasts for permitted estate blocks."""
    query = query or {}
    body = body or {}

    block_param = body.get("block") or query.get("block", "all")
    horizon_param = body.get("horizon_hours") or query.get("horizon_hours", 24)
    model_type_param = body.get("model_type") or query.get("model_type", "lightgbm")

    try:
        horizon_hours = int(horizon_param)
        if not (1 <= horizon_hours <= 72):
            raise ValueError()
    except (ValueError, TypeError):
        raise ApiError(400, "Forecast horizon must be an integer between 1 and 72 hours.") from None

    if model_type_param not in ("lightgbm", "gradient_boosting", "random_forest"):
        raise ApiError(400, "Supported model types are 'lightgbm', 'gradient_boosting', or 'random_forest'.")

    workspace = access["workspace_id"]
    end = ensure_estate(db, workspace)
    all_blocks = workspace_blocks(db, workspace)
    all_meters = workspace_estate_meters(db, workspace)
    permitted = permitted_blocks(access["role"], all_blocks, access.get("permitted_town"))

    if block_param != "all" and not any(b["id"] == block_param for b in permitted):
        raise ApiError(404, "Requested block is not found or not in your permitted area view.")

    town = body.get("town") or query.get("town", "all")
    target_blocks = [b for b in permitted if (block_param == "all" or b["id"] == block_param)
                     and (town == "all" or b["town"] == town)]
    if not target_blocks:
        raise ApiError(404, "No permitted blocks match this selection.")
    target_meters = [m for m in all_meters if any(b["id"] == m["block_id"] for b in target_blocks)]

    # Fetch readings for targeted blocks
    sql = (
        "SELECT meter_id, recorded_at, consumption_kwh FROM estate_readings "
        "WHERE workspace_id=? AND meter_id IN ("
        + ",".join("?" for _ in target_meters)
        + ") ORDER BY recorded_at"
    )
    rows = db.all(sql, [workspace, *[m["id"] for m in target_meters]])
    if not rows:
        raise ApiError(404, "No meter readings available to build ML forecasts.")

    # Keep lag features aligned across blocks. Only the forecasting copy is
    # filled. Dashboard totals and exports continue to withhold incomplete data.
    index = pd.date_range(day_start(add_days(end, -13)), periods=14 * 24, freq="h").tz_convert("UTC")
    frame = pd.DataFrame(rows)
    frame["recorded_at"] = pd.to_datetime(frame["recorded_at"], utc=True)
    values = frame.pivot(index="recorded_at", columns="meter_id", values="consumption_kwh")
    values = values.reindex(index=index, columns=[m["id"] for m in target_meters])
    imputed = int(values.isna().sum().sum())
    if imputed:
        values = values.fillna(values.shift(24))
        if values.isna().any().any():
            raise ApiError(422, "Repair missing readings or select a block with sufficient history.")

    forecaster = EnergyDemandSolarForecaster(model_type=model_type_param)
    block_forecasts: List[BlockForecast] = []

    total_load = total_solar = total_grid = total_export = 0.0
    load_maes: List[float] = []
    solar_maes: List[float] = []

    for block in target_blocks:
        b_id = block["id"]
        meters = [m for m in target_meters if m["block_id"] == b_id]
        if not meters:
            raise ApiError(422, "Select a block with service meters.")
        load = [m["id"] for m in meters if m["service"] != "solar"]
        solar = [m["id"] for m in meters if m["service"] == "solar"]
        df_block_history = pd.DataFrame({
            "timestamp": index,
            "load_kwh": values[load].sum(axis=1).values,
            "solar_kwh": values[solar].sum(axis=1).values,
        })

        b_forecast = forecaster.forecast_block(df_block_history, block, horizon_hours=horizon_hours)
        block_forecasts.append(b_forecast)

        total_load += b_forecast.total_predicted_load_kwh
        total_solar += b_forecast.total_predicted_solar_kwh
        total_grid += b_forecast.total_predicted_grid_kwh
        total_export += b_forecast.total_predicted_export_kwh
        load_maes.append(b_forecast.load_metrics.mae)
        solar_maes.append(b_forecast.solar_metrics.mae)

    solar_offset = (total_solar / max(total_load, 0.001)) * 100.0

    summary = ForecastSummary(
        total_load_kwh=rounded(total_load, 2),
        total_solar_kwh=rounded(total_solar, 2),
        total_grid_kwh=rounded(total_grid, 2),
        total_export_kwh=rounded(total_export, 2),
        solar_offset_percentage=rounded(solar_offset, 1),
        blocks_count=len(block_forecasts),
        average_load_mae=rounded(float(sum(load_maes) / max(len(load_maes), 1)), 2),
        average_solar_mae=rounded(float(sum(solar_maes) / max(len(solar_maes), 1)), 2),
    )

    response = ForecastResponse(
        generated_at=iso(now()),
        horizon_hours=horizon_hours,
        model_type=forecaster.model_type,
        summary=summary,
        blocks=block_forecasts,
    )
    return {**response.model_dump(), "imputed_readings": imputed}


def get_ml_anomalies(
    db: Any,
    access: Dict[str, Any],
    query: Optional[Dict[str, Any]] = None,
    body: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """Run Isolation Forest and contextual residual anomaly detection across estate assets."""
    query = query or {}
    body = body or {}

    block_param = body.get("block") or query.get("block", "all")
    service_param = body.get("service") or query.get("service", "all")
    sens_param = body.get("sensitivity") or query.get("sensitivity", 0.05)
    from_date = body.get("from_date") or query.get("from")
    to_date = body.get("to_date") or query.get("to")

    try:
        sensitivity = float(sens_param)
        if not (0.01 <= sensitivity <= 0.25):
            raise ValueError()
    except (ValueError, TypeError):
        raise ApiError(400, "Sensitivity parameter must be between 0.01 and 0.25.") from None

    if service_param not in ("all", "lighting", "lifts", "pumps", "solar"):
        raise ApiError(400, "Service must be 'all', 'lighting', 'lifts', 'pumps', or 'solar'.")

    workspace = access["workspace_id"]
    ensure_estate(db, workspace)
    all_blocks = workspace_blocks(db, workspace)
    all_meters = workspace_estate_meters(db, workspace)
    permitted = permitted_blocks(access["role"], all_blocks, access.get("permitted_town"))

    if block_param != "all" and not any(b["id"] == block_param for b in permitted):
        raise ApiError(404, "Requested block is not found or not in your permitted area view.")

    town = body.get("town") or query.get("town", "all")
    target_blocks = [b for b in permitted if (block_param == "all" or b["id"] == block_param)
                     and (town == "all" or b["town"] == town)]
    if not target_blocks:
        raise ApiError(404, "No permitted blocks match this selection.")
    target_meters = [m for m in all_meters if any(b["id"] == m["block_id"] for b in target_blocks)]

    if service_param != "all":
        target_meters = [m for m in target_meters if m["service"] == service_param]

    sql = (
        "SELECT meter_id, recorded_at, consumption_kwh FROM estate_readings "
        "WHERE workspace_id=? AND meter_id IN ("
        + ",".join("?" for _ in target_meters)
        + ") "
    )
    params = [workspace, *[m["id"] for m in target_meters]]

    try:
        if from_date:
            sql += " AND recorded_at >= ?"
            params.append(iso(day_start(from_date)))
        if to_date:
            sql += " AND recorded_at < ?"
            params.append(iso(day_start(add_days(to_date, 1))))
    except (ValueError, TypeError, OverflowError):
        raise ApiError(400, "Choose a valid Singapore date range.") from None

    sql += " ORDER BY recorded_at"
    readings = db.all(sql, params)

    detector = EstateAnomalyDetector(sensitivity=sensitivity)
    anomalies = detector.detect_anomalies(
        readings=readings,
        meters=target_meters,
        blocks=target_blocks,
        service_filter=service_param,
        block_filter=block_param,
    )

    high_count = sum(1 for a in anomalies if a.severity == "high")
    med_count = sum(1 for a in anomalies if a.severity == "medium")
    low_count = sum(1 for a in anomalies if a.severity == "low")

    by_service: Dict[str, int] = {}
    by_block: Dict[str, int] = {}
    for a in anomalies:
        by_service[a.service] = by_service.get(a.service, 0) + 1
        by_block[a.block_id] = by_block.get(a.block_id, 0) + 1

    summary = AnomalySummary(
        total_detected=len(anomalies),
        high_severity=high_count,
        medium_severity=med_count,
        low_severity=low_count,
        by_service=by_service,
        by_block=by_block,
    )

    response = AnomalyResponse(
        detected_at=iso(now()),
        total_anomalies=len(anomalies),
        summary=summary,
        anomalies=anomalies,
    )
    return response.model_dump()
