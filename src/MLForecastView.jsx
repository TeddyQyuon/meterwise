import { useEffect, useMemo, useState } from 'react';
import { Activity, CircleHelp, LoaderCircle, RefreshCw, Sun, Zap, Leaf } from 'lucide-react';
import { fetchMLForecast } from './ml-api';
import { forecastSeries, totals } from './forecast';
import { money, number, Panel } from './estate-ui';
import MLForecastChart from './MLForecastChart';

const modelNames = {
  hourly_profile: 'Historical average',
  gradient_boosting: 'Histogram gradient boosting',
  lightgbm: 'LightGBM',
  random_forest: 'Random forest',
};
const scenarios = {
  baseline: ['Baseline', 'Uses the forecast for each block without changes.'],
  lighting: ['Night dimming', 'Assumes 22% less common load from midnight through 05:59.'],
  solar: [
    'More solar',
    'Increases hourly solar generation by 50%. Only power used on site reduces grid imports.',
  ],
  shift: [
    'Shift evening load',
    'Moves 16% of 18:00–22:59 demand to 11:00–14:59, split equally across four hours.',
  ],
};
function Switch({ label, options, value, onChange }) {
  return (
    <div className="chart-tabs" role="group" aria-label={label}>
      {Object.entries(options).map(([key, name]) => (
        <button key={key} aria-pressed={key === value} onClick={() => onChange(key)}>
          {name}
        </button>
      ))}
    </div>
  );
}

function Results({ forecast, policy, mode, setMode, scenario, setScenario }) {
  const [bounds, setBounds] = useState(true);
  const baseline = useMemo(() => forecastSeries(forecast.blocks), [forecast]);
  const data = useMemo(
    () => (scenario === 'baseline' ? baseline : forecastSeries(forecast.blocks, scenario)),
    [forecast, scenario, baseline],
  );
  const summary = totals(data);
  const saved = totals(baseline).grid - summary.grid;
  const realBounds = !forecast.degraded && scenario === 'baseline' && mode !== 'grid';
  const cards = [
    [
      Zap,
      'Common load',
      summary.load,
      'Peak ' + number(summary.peakLoad.predicted_demand, 2) + ' kWh · ' + summary.peakLoad.label,
    ],
    [
      Sun,
      'Solar generation',
      summary.solar,
      summary.share === null ? 'No solar forecast' : number(summary.share, 1) + '% used on site',
    ],
    [Activity, 'Grid import', summary.grid, money(summary.grid * policy.tariff) + ' estimated cost'],
    [
      Leaf,
      'Grid emissions',
      summary.grid * policy.gridFactor,
      'Based on ' + policy.gridFactor + ' kg CO₂ / kWh',
    ],
  ];
  return (
    <>
      <div className="kpi-row forecast-kpis" aria-live="polite">
        {cards.map(([Icon, title, value, detail], i) => (
          <article className={'kpi ' + ['consumption', 'solar', 'peak', 'coverage'][i]} key={title}>
            <div className="kpi-title">
              <span>
                <Icon size={17} />
              </span>
              {title}
            </div>
            <div className="kpi-main">
              <strong>
                {number(value, 1)}
                <small>{i === 3 ? 'kg CO₂' : 'kWh'}</small>
              </strong>
            </div>
            <div className="kpi-note">{detail}</div>
          </article>
        ))}
      </div>
      <Panel
        className="forecast-plot"
        title="Hourly forecast"
        subtitle={data[0].label + ' – ' + data.at(-1).label + ' SGT'}
        action={
          <Switch
            label="Energy mode"
            value={mode}
            onChange={setMode}
            options={{ all: 'All', demand: 'Load', solar: 'Solar', grid: 'Grid' }}
          />
        }
      >
        <div className="scenario-controls">
          <Switch
            label="What-if scenarios"
            value={scenario}
            onChange={setScenario}
            options={Object.fromEntries(Object.entries(scenarios).map(([k, v]) => [k, v[0]]))}
          />
          {realBounds && (
            <label>
              <input type="checkbox" checked={bounds} onChange={(event) => setBounds(event.target.checked)} />{' '}
              Model bounds
            </label>
          )}
          <p>{scenarios[scenario][1]}</p>
          {scenario !== 'baseline' && (
            <strong role="status">
              {number(Math.abs(saved), 2)} kWh {saved < 0 ? 'more' : 'less'} grid energy ·{' '}
              {money(Math.abs(saved) * policy.tariff)} {saved < 0 ? 'extra cost' : 'saved'} ·{' '}
              {number(Math.abs(saved) * policy.gridFactor, 2)} kg CO₂ {saved < 0 ? 'added' : 'avoided'} over{' '}
              {data.length} hours
            </strong>
          )}
        </div>
        <MLForecastChart data={data} viewMode={mode} showConfidence={realBounds && bounds} />
      </Panel>
      <div className="estate-grid forecast-notes">
        <Panel title="Peak hours">
          <p>
            Common load peaks at <b>{number(summary.peakLoad.predicted_demand, 2)} kWh</b> on{' '}
            {summary.peakLoad.label} SGT.
          </p>
          {summary.solar > 0 && (
            <p>
              Solar generation peaks at <b>{number(summary.peakSolar.predicted_solar, 2)} kWh</b> on{' '}
              {summary.peakSolar.label} SGT. Across the period, {number(summary.used, 2)} kWh is used on site.
            </p>
          )}
          <p>
            Grid imports use the difference between load and solar for each block and hour. Exports earn no
            credit in this scenario.
          </p>
        </Panel>
        <Panel title="Forecast method">
          <p>
            <strong>{modelNames[forecast.model_type] ?? forecast.model_type}</strong> ·{' '}
            {forecast.blocks.length} {forecast.blocks.length === 1 ? 'block' : 'blocks'}
          </p>
          {forecast.degraded ? (
            <p>
              Each hour uses the mean of matching complete hours from 14 days of simulated readings. Both days
              of the 48-hour view repeat the same profile.
            </p>
          ) : (
            <>
              {forecast.imputed_readings > 0 && (
                <p>
                  The model filled {forecast.imputed_readings} missing{' '}
                  {forecast.imputed_readings === 1 ? 'reading' : 'readings'} using the same hour one day
                  earlier. Recorded totals remain unchanged.
                </p>
              )}
              <p>Mean absolute error per block on the test period</p>
              <p>
                Load {number(forecast.summary.average_load_mae, 2)} kWh · Solar{' '}
                {number(forecast.summary.average_solar_mae, 2)} kWh
              </p>
              <p>
                Bounds sum the per-block 90% model limits and apply only to the baseline. They do not measure
                overall forecast confidence.
              </p>
            </>
          )}
        </Panel>
      </div>
    </>
  );
}

export default function MLForecastView({ town, block, policy }) {
  const [hours, setHours] = useState('24');
  const [mode, setMode] = useState('all');
  const [scenario, setScenario] = useState('baseline');
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState(null);
  const key = JSON.stringify([town, block, hours, revision]);
  useEffect(() => {
    const request = new AbortController();
    const timeout = setTimeout(() => request.abort(), 45000);
    let active = true;
    fetchMLForecast(town, block, hours, request.signal)
      .then((data) => {
        if (!data?.blocks?.length || data.blocks.some((b) => b.hourly?.length !== Number(hours)))
          throw new Error('No complete forecast for this selection.');
        if (active) setResult({ key, data });
      })
      .catch((error) => {
        if (active)
          setResult({
            key,
            error: request.signal.aborted
              ? 'The forecast took too long. Try a smaller selection.'
              : error.message,
          });
      })
      .finally(() => clearTimeout(timeout));
    return () => {
      active = false;
      clearTimeout(timeout);
      request.abort();
    };
  }, [key, town, block, hours]);
  const loading = result?.key !== key;
  const forecast = loading ? null : result.data;
  return (
    <div className="forecast-view">
      <div className="forecast-toolbar">
        <Switch
          label="Forecast horizon"
          value={hours}
          onChange={setHours}
          options={{ 24: '24 hours', 48: '48 hours' }}
        />
        <button
          className="icon-button bordered"
          title="Refresh forecast"
          aria-label="Refresh forecast"
          disabled={loading}
          onClick={() => setRevision((v) => v + 1)}
        >
          <RefreshCw size={16} className={loading ? 'spin' : ''} />
        </button>
        {forecast?.degraded && (
          <span role="status">
            <CircleHelp size={16} />
            Live model unavailable. Showing historical hourly averages.
          </span>
        )}
      </div>
      {loading ? (
        <div className="data-status" role="status">
          <LoaderCircle size={18} className="spin" />
          Preparing the forecast…
        </div>
      ) : result.error ? (
        <div className="estate-notice error" role="alert">
          <span>{result.error}</span>
          <button className="button secondary" onClick={() => setRevision((v) => v + 1)}>
            Retry
          </button>
        </div>
      ) : (
        <Results {...{ forecast, policy, mode, setMode, scenario, setScenario }} />
      )}
    </div>
  );
}
