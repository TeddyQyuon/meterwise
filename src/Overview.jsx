import { lazy, Suspense, useEffect, useId, useState } from 'react';
import {
  Activity,
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ClipboardCheck,
  ChartNoAxesCombined,
  ShieldCheck,
  Sun,
  Table2,
  TriangleAlert,
  Zap,
  Sparkles,
} from 'lucide-react';
import { fetchMLAnomalies } from './ml-api';
import { number, Panel, Pill } from './estate-ui';
import { serviceLabels } from '../shared/estate';

const EstateChart = lazy(() => import('./EstateChart'));
const MLAnomalyPanel = lazy(() => import('./MLAnomalyPanel'));
const services = { lighting: '#0b9879', lifts: '#78d6b5', pumps: '#f6b548' };
const hourLabel = (hour) => String(hour).padStart(2, '0') + ':00';

function Sparkline({ points, field }) {
  const id = useId().replace(/[^a-z0-9]/gi, '');
  const values = points.map((p) => p[field]);
  if (values.length < 2) return null;
  const low = Math.min(...values);
  const span = Math.max(...values) - low;
  const path = values
    .map((v, i) => [(i * 96) / (values.length - 1), span ? 30 - ((v - low) * 25) / span : 16].join(','))
    .join(' ');
  return (
    <svg aria-hidden="true" className="kpi-spark" viewBox="0 0 96 40" preserveAspectRatio="none">
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop stopColor="currentColor" stopOpacity=".24" />
          <stop offset="1" stopColor="currentColor" stopOpacity="0" />
        </linearGradient>
      </defs>
      <polygon points={'0,40 ' + path + ' 96,40'} fill={'url(#' + id + ')'} />
      <polyline
        points={path}
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="round"
        strokeLinecap="round"
        fill="none"
      />
    </svg>
  );
}

function Metric({ icon: Icon, title, value, unit = 'kWh', children, graphic, tone }) {
  return (
    <article className={'kpi ' + tone}>
      <div className="kpi-title">
        <span>
          <Icon size={17} strokeWidth={2} />
        </span>
        {title}
      </div>
      <div className="kpi-main">
        <strong>
          {value}
          <small>{unit}</small>
        </strong>
        {graphic}
      </div>
      <div className="kpi-note">{children}</div>
    </article>
  );
}

function Metrics({ data, onQuality, canWrite }) {
  const { metrics: m, chart, hourly = [] } = data;
  const missing = m.expected - m.received;
  const peak = hourly.reduce((best, p) => (p.received && (!best || best.load < p.load) ? p : best), null);
  const gaps = missing + ' missing reading' + (missing === 1 ? '' : 's');
  return (
    <section className="kpi-row" aria-label="Energy summary">
      <Metric
        title="Common load"
        icon={Zap}
        tone="consumption"
        value={number(m.load)}
        graphic={<Sparkline points={chart} field="load" />}
      >
        {m.change == null
          ? number(m.load / chart.length, 1) + ' kWh / day'
          : (m.change > 0 ? '+' : '') + m.change + '% vs previous period'}
      </Metric>
      <Metric
        title="Solar generation"
        icon={Sun}
        tone="solar"
        value={number(m.solar)}
        graphic={<Sparkline points={chart} field="solar" />}
      >
        {number(m.solar / chart.length, 1)} kWh / day
      </Metric>
      <Metric
        title="Peak hourly load"
        icon={Activity}
        tone="peak"
        value={peak ? number(peak.load, 2) : '—'}
        graphic={
          <Sparkline
            points={chart.map((day) => ({
              peak: Math.max(0, ...hourly.filter((h) => h.date === day.date).map((h) => h.load)),
            }))}
            field="peak"
          />
        }
      >
        {peak
          ? chart.find((p) => p.date === peak.date)?.label + ' · ' + hourLabel(peak.hour) + ' SGT'
          : 'No readings yet'}
      </Metric>
      <Metric
        title="Meter coverage"
        icon={ShieldCheck}
        tone="coverage"
        unit="%"
        value={number(m.coverage, 2)}
        graphic={
          <svg className="kpi-gauge" viewBox="0 0 52 52" aria-hidden="true">
            <circle cx="26" cy="26" r="21" fill="none" stroke="#e4eee9" strokeWidth="5" />
            <circle
              cx="26"
              cy="26"
              r="21"
              fill="none"
              stroke="currentColor"
              strokeWidth="5"
              pathLength="100"
              transform="rotate(-90 26 26)"
              strokeDasharray={m.coverage + ' 100'}
            />
            {m.complete ? (
              <path
                d="m17 26 6 6 12-13"
                fill="none"
                stroke="currentColor"
                strokeWidth="3"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            ) : (
              <path d="M26 16v11m0 7v1" stroke="#b87914" strokeWidth="4" strokeLinecap="round" />
            )}
          </svg>
        }
      >
        {missing ? (
          canWrite ? (
            <button onClick={onQuality}>
              {gaps} <ArrowRight size={14} />
            </button>
          ) : (
            gaps
          )
        ) : m.complete ? (
          number(m.received) + ' of ' + number(m.expected) + ' readings'
        ) : (
          'No meters registered'
        )}
      </Metric>
    </section>
  );
}

function EnergyTrend({ data, canWrite, onQuality }) {
  const [mode, setMode] = useState('hourly');
  const [table, setTable] = useState(false);
  const [selection, setVisible] = useState(['load', 'solar', 'grid']);
  const hourly = mode === 'hourly' && !!data.hourly?.length;
  const days = new Map(data.chart.map((p) => [p.date, p.label]));
  const points = hourly
    ? data.hourly.map((p) => ({ ...p, label: days.get(p.date) + ', ' + hourLabel(p.hour) }))
    : data.chart;
  const m = data.metrics;
  const showGrid = points.some((point) => point.grid != null);
  const visible =
    !showGrid && selection.length === 1 && selection[0] === 'grid' ? ['load', 'solar'] : selection;
  const toggle = (key) =>
    setVisible(visible.includes(key) ? visible.filter((k) => k !== key) : [...visible, key]);
  return (
    <Panel
      className="energy-trend"
      title="Energy balance"
      action={
        <div className="chart-controls">
          <div className="chart-tabs" role="group" aria-label="Chart interval">
            <button aria-pressed={hourly} disabled={!data.hourly?.length} onClick={() => setMode('hourly')}>
              Hourly
            </button>
            <button aria-pressed={!hourly} onClick={() => setMode('daily')}>
              Daily
            </button>
          </div>
          <button
            className="chart-switch"
            aria-label={table ? 'Show chart' : 'View chart data'}
            title={table ? 'Show chart' : 'View chart data'}
            onClick={() => setTable((v) => !v)}
          >
            {table ? <ChartNoAxesCombined size={17} /> : <Table2 size={17} />}
          </button>
        </div>
      }
    >
      {!table ? (
        <>
          <div className="series-key" role="group" aria-label="Visible series">
            {[
              ['load', 'Common load'],
              ['solar', 'Solar'],
              ['grid', 'Grid import'],
            ]
              .filter(([key]) => showGrid || key !== 'grid')
              .map(([key, label]) => (
                <button
                  key={key}
                  onClick={() => toggle(key)}
                  aria-pressed={visible.includes(key)}
                  disabled={
                    visible.filter((k) => showGrid || k !== 'grid').length === 1 && visible.includes(key)
                  }
                >
                  <i className={'line-' + key} />
                  {label}
                </button>
              ))}
            <span>kWh</span>
          </div>
          <div
            className="trend-plot"
            role="group"
            aria-label="Energy in kWh, Singapore time. Use View chart data for exact values."
          >
            <Suspense
              fallback={
                <div className="data-status" role="status">
                  Loading chart…
                </div>
              }
            >
              <EstateChart data={points} visible={visible} hourly={hourly} />
            </Suspense>
          </div>
        </>
      ) : (
        <div
          className="table-scroll series-table"
          tabIndex={0}
          role="region"
          aria-label="Energy balance in kWh"
        >
          <table>
            <thead>
              <tr>
                <th>Time (SGT)</th>
                <th>Load kWh</th>
                <th>Solar kWh</th>
                <th>Grid kWh</th>
              </tr>
            </thead>
            <tbody>
              {points.map((p) => (
                <tr key={p.label}>
                  <td>{p.label}</td>
                  <td>{number(p.load, 2)}</td>
                  <td>{number(p.solar, 2)}</td>
                  <td>{p.grid === null ? 'Withheld' : number(p.grid, 2)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {m.complete ? (
        <div className="balance-note complete">
          <CheckCircle2 size={16} />
          <span>
            Grid import <b>{number(m.grid)} kWh</b> · Solar used <b>{number(m.selfConsumed)} kWh</b> · Export{' '}
            <b>{number(m.exported)} kWh</b>
          </span>
        </div>
      ) : (
        <div className="balance-note">
          <TriangleAlert size={16} />
          <span>
            {m.expected
              ? 'Missing readings prevent a full grid import total.'
              : 'Register a meter to start tracking energy.'}
          </span>
          {canWrite && m.expected > 0 && (
            <button onClick={onQuality}>
              Repair data <ArrowRight size={14} />
            </button>
          )}
        </div>
      )}
    </Panel>
  );
}

function ServiceMix({ data }) {
  const [focus, setFocus] = useState(null);
  const items = data.services.filter((s) => s.service !== 'solar');
  const total = items.reduce((sum, s) => sum + s.kwh, 0);
  const selected = items.find((s) => s.service === focus);
  let offset = 0;
  return (
    <Panel className="service-mix" title="Load by service" action={<span className="unit-label">kWh</span>}>
      <div className="load-ring">
        <svg viewBox="0 0 200 200" aria-hidden="true">
          {!total && <circle cx="100" cy="100" r="85" stroke="#e6ede9" strokeWidth="24" fill="none" />}
          {total > 0 &&
            items.map(({ service, kwh }) => {
              const fraction = (100 * kwh) / total,
                start = offset;
              offset += fraction;
              const gap = fraction === 100 ? 0 : Math.min(0.65, fraction / 3);
              return (
                <circle
                  key={service}
                  cx="100"
                  cy="100"
                  r="85"
                  stroke={services[service]}
                  fill="none"
                  pathLength="100"
                  strokeWidth={focus === service ? 28 : 23}
                  opacity={focus && focus !== service ? 0.45 : 1}
                  strokeDasharray={fraction - gap + ' 100'}
                  strokeDashoffset={-start}
                  transform="rotate(-90 100 100)"
                  onMouseEnter={() => setFocus(service)}
                  onMouseLeave={() => setFocus(null)}
                />
              );
            })}
        </svg>
        <div>
          <strong>{number(selected?.kwh ?? total)}</strong>
          <small>{selected ? serviceLabels[selected.service] : 'Total load'}</small>
        </div>
      </div>
      <div className="service-list">
        {items.map(({ service, kwh }) => (
          <div key={service} onMouseEnter={() => setFocus(service)} onMouseLeave={() => setFocus(null)}>
            <i style={{ background: services[service] }} />
            <span>{serviceLabels[service]}</span>
            <b>{number(kwh)}</b>
            <small>{total ? number((kwh / total) * 100, 1) + '%' : '—'}</small>
          </div>
        ))}
      </div>
    </Panel>
  );
}

function BlockSummary({ data, onBlocks, onChoose }) {
  const max = Math.max(1, ...data.blocks.map((b) => b.load));
  return (
    <Panel
      className="block-summary"
      title="Block performance"
      action={
        <button className="text-button" onClick={onBlocks}>
          View blocks <ArrowUpRight size={15} />
        </button>
      }
    >
      <div className="table-scroll" role="region" tabIndex={0} aria-label="Block performance">
        <table>
          <thead>
            <tr>
              <th>Block</th>
              <th>Common load</th>
              <th>kWh / unit</th>
              <th>Coverage</th>
            </tr>
          </thead>
          <tbody>
            {data.blocks.map((b) => (
              <tr key={b.id}>
                <td>
                  <button className="block-link" onClick={() => onChoose(b.id)} title={b.street}>
                    Blk {b.block} · {b.town}
                    <ChevronRight size={13} />
                  </button>
                </td>
                <td>
                  <span className="load-bar">
                    <i style={{ width: (100 * b.load) / max + '%' }} />
                  </span>
                  {number(b.load)} kWh
                </td>
                <td>{b.kwhPerUnit === null ? '—' : number(b.kwhPerUnit, 2)}</td>
                <td>
                  <Pill tone={b.complete ? 'green' : 'amber'}>{b.coverage}%</Pill>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}

function Inspections({ data, canWrite, onIssue, onOrders }) {
  return (
    <Panel
      className="inspection-list"
      title="Needs review"
      action={<Pill tone={data.issues.length ? 'amber' : 'green'}>{data.issues.length}</Pill>}
    >
      <div className="estate-issues">
        {data.issues.length ? (
          data.issues.map((issue) => (
            <div className="estate-issue" key={issue.key}>
              <span className={'alert-icon ' + issue.priority}>
                {issue.kind === 'missing' ? <Activity size={16} /> : <TriangleAlert size={16} />}
              </span>
              <div>
                <strong>{issue.title}</strong>
                <small>
                  {issue.meter_id} · {data.catalogue.find((b) => b.id === issue.block_id)?.town}
                </small>
              </div>
              {canWrite && (
                <button
                  className="text-button"
                  aria-label={'Create work order for ' + issue.meter_id + ' ' + issue.kind}
                  onClick={() => onIssue(issue)}
                >
                  Inspect <ChevronRight size={14} />
                </button>
              )}
            </div>
          ))
        ) : (
          <div className="estate-empty">
            <CheckCircle2 size={25} />
            No exceptions in this selection.
          </div>
        )}
      </div>
      <button className="orders-link" onClick={onOrders}>
        <ClipboardCheck size={17} />
        Work orders · {data.metrics.openOrders} open{' '}
        {data.metrics.overdueOrders > 0 && ' · ' + data.metrics.overdueOrders + ' overdue'}
        <ArrowRight size={15} />
      </button>
    </Panel>
  );
}

export default function Overview(props) {
  const { data, town, block, ready, canWrite, onIssue, onOrders, onForecast } = props;
  const [open, setOpen] = useState(false);
  const [result, setResult] = useState(null);
  // Train the anomaly detector only when the detail panel is requested.
  useEffect(() => {
    if (!open || !ready || result?.data === data) return;
    let active = true;
    fetchMLAnomalies(town, block, data.from, data.to).then((res) => {
      if (!active) return;
      const permitted = new Map(data.blocks.map((item) => [item.id, item]));
      const anomalies = res.anomalies
        .filter((item) => permitted.has(item.block_id))
        .map((item) => {
          const registered = permitted.get(item.block_id);
          return {
            ...item,
            town: registered.town,
            block_label: 'Blk ' + registered.block + ' ' + registered.street,
          };
        });
      setResult({ data, anomalies, degraded: res.degraded, reason: res.degradedReason });
    });
    return () => {
      active = false;
    };
  }, [open, ready, data, town, block, result]);
  const active = ready && result?.data === data ? result : null;
  const anomalies = active?.anomalies ?? [];
  const anomaliesDegraded = active?.degraded;
  return (
    <>
      <Metrics {...props} />
      <div className="dashboard-grid">
        <EnergyTrend {...props} />
        <ServiceMix data={data} />
        <BlockSummary {...props} />
        <Inspections {...props} />
      </div>
      <section className="insight-disclosure">
        <button
          className="insight-toggle"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-controls="estate-insight-details"
        >
          <Sparkles size={18} />
          <strong>{anomaliesDegraded ? 'Demo insights' : 'Anomaly insights'}</strong>
          {(open || active) && <span>{active ? anomalies.length : 'Checking…'}</span>}
          <ChevronDown size={18} />
        </button>
        <button className="text-button" onClick={onForecast}>
          View forecasts <ArrowUpRight size={14} />
        </button>
        {open && (
          <div id="estate-insight-details">
            <Suspense fallback={<div role="status">Loading insights…</div>}>
              <MLAnomalyPanel
                anomalies={anomalies}
                loading={!active}
                degraded={anomaliesDegraded}
                degradedReason={active?.reason}
                canWrite={canWrite}
                onDispatchOrder={(issue) =>
                  onIssue(
                    anomaliesDegraded
                      ? {
                          ...issue,
                          work_order_note:
                            'Demo inspection example for ' +
                            issue.meter_id +
                            '. Verify against the latest readings before proceeding.',
                        }
                      : issue,
                  )
                }
                onOpenOrders={onOrders}
                policy={data.policy}
              />
            </Suspense>
          </div>
        )}
      </section>
    </>
  );
}
