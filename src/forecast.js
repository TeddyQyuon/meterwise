const dt = new Intl.DateTimeFormat('en-SG', {
  day: 'numeric',
  month: 'short',
  timeZone: 'Asia/Singapore',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});
const round = (value) => Math.round(value * 100) / 100;

// Use a block's own solar only in the matching hour. The second day of a
// 48-hour horizon has the same hour numbers but different timestamps.
export function forecastSeries(blocks, scenario = 'baseline') {
  const hours = new Map();
  for (const block of blocks) {
    const shifted = new Map();
    if (scenario === 'shift') {
      for (const p of block.hourly) {
        if (p.hour >= 18 && p.hour <= 22) {
          const day = Date.parse(p.timestamp) - p.hour * 3600000;
          shifted.set(day, (shifted.get(day) || 0) + p.predicted_load_kwh * 0.16);
        }
      }
    }
    for (const p of block.hourly) {
      const hour = p.hour;
      let load = p.predicted_load_kwh;
      let solar = p.predicted_solar_kwh;
      if (scenario === 'lighting' && hour < 6) load *= 0.78;
      if (scenario === 'solar') solar *= 1.5;
      if (scenario === 'shift') {
        if (hour >= 18 && hour <= 22) load *= 0.84;
        if (hour >= 11 && hour <= 14)
          load += (shifted.get(Date.parse(p.timestamp) - hour * 3600000) || 0) / 4;
      }
      const entry = hours.get(p.timestamp) ?? {
        timestamp: p.timestamp,
        hour,
        label: dt.format(new Date(p.timestamp)),
        predicted_demand: 0,
        predicted_solar: 0,
        net_predicted_grid: 0,
        demand_lower: 0,
        demand_upper: 0,
        solar_lower: 0,
        solar_upper: 0,
      };
      entry.predicted_demand += load;
      entry.predicted_solar += solar;
      entry.net_predicted_grid += Math.max(0, load - solar);
      entry.demand_lower += p.load_lower_kwh ?? 0;
      entry.demand_upper += p.load_upper_kwh ?? 0;
      entry.solar_lower += p.solar_lower_kwh ?? 0;
      entry.solar_upper += p.solar_upper_kwh ?? 0;
      hours.set(p.timestamp, entry);
    }
  }
  return [...hours.values()].sort((a, b) => a.timestamp.localeCompare(b.timestamp));
}

export function totals(series) {
  const sum = (key) => series.reduce((acc, p) => acc + p[key], 0);
  const peak = (key) => series.reduce((a, b) => (b[key] > a[key] ? b : a));
  const load = sum('predicted_demand'),
    solar = sum('predicted_solar'),
    grid = sum('net_predicted_grid');
  const used = Math.min(solar, Math.max(0, load - grid));
  return {
    load: round(load),
    solar: round(solar),
    grid: round(grid),
    used: round(used),
    share: solar ? round((100 * used) / solar) : null,
    peakLoad: peak('predicted_demand'),
    peakSolar: peak('predicted_solar'),
  };
}
