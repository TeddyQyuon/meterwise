"""Run python -m scripts.build_guest_snapshot to refresh the public, synthetic-only forecast."""
import json
from pathlib import Path

from backend.database import SQLiteDatabase
from backend.estate import BLOCKS
from backend.ml.service import get_ml_forecast
from backend.seed import provision_workspace


def main():
    # Construct the sample in memory. This path never opens a configured database.
    db = SQLiteDatabase()
    workspace = "guest-snapshot"
    try:
        provision_workspace(db, workspace)
        result = get_ml_forecast(
            db, {"workspace_id": workspace, "role": "manager"},
            {"model_type": "gradient_boosting", "horizon_hours": 24},
        )
    finally:
        db.close()

    addresses = {b["id"]: f'Blk {b["block"]} · {b["street"]}' for b in BLOCKS}
    blocks = []
    for forecast in result["blocks"]:
        blocks.append({
            "id": forecast["block_id"], "address": addresses[forecast["block_id"]],
            "town": forecast["town"], "loadR2": forecast["load_metrics"]["r2"],
            "hourly": [[p["hour"], p["predicted_load_kwh"], p["predicted_solar_kwh"],
                        p["predicted_grid_kwh"]] for p in forecast["hourly"]],
        })
    snapshot = {"firstHour": result["blocks"][0]["hourly"][0]["timestamp"],
                "model": result["model_type"], "blocks": blocks}
    path = Path(__file__).resolve().parents[1] / "src/guest-forecast.json"
    path.write_text(json.dumps(snapshot, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
