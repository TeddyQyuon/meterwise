import {
  ResponsiveContainer,
  ComposedChart,
  Line,
  Area,
  CartesianGrid,
  XAxis,
  YAxis,
  Tooltip,
} from 'recharts';
import { number } from './estate-ui';

const fields = [
  { id: 'demand', label: 'Common load', key: 'predicted_demand', color: '#059b79' },
  { id: 'solar', label: 'Solar', key: 'predicted_solar', color: '#efa328' },
  { id: 'grid', label: 'Grid import', key: 'net_predicted_grid', color: '#8071cf' },
];
export default function MLForecastChart({ data, viewMode, showConfidence }) {
  const chartData = data.map((point) => ({
    ...point,
    demand_range: [point.demand_lower, point.demand_upper],
    solar_range: [point.solar_lower, point.solar_upper],
  }));
  const visible = fields.filter((s) => viewMode === 'all' || s.id === viewMode);
  return (
    <>
      <div className="series-key">
        {visible.map((s) => (
          <span key={s.id}>
            <i style={{ borderColor: s.color }} />
            {s.label}
          </span>
        ))}
        <span>kWh</span>
      </div>
      <div className="trend-plot" role="group" aria-label="Hourly energy forecast in kWh">
        <ResponsiveContainer width="100%" height="100%" minWidth={0}>
          <ComposedChart data={chartData} margin={{ top: 12, right: 25, left: 4, bottom: 8 }}>
            <CartesianGrid vertical={false} stroke="#e3eae8" strokeDasharray="4 4" />
            <XAxis
              dataKey="label"
              axisLine={false}
              tickLine={false}
              tick={{ fontSize: 11, fill: '#596a64' }}
              minTickGap={18}
              tickFormatter={(v) => v.slice(-5)}
            />
            <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: '#596a64' }} width={44} />
            <Tooltip
              isAnimationActive={false}
              content={({ active, payload }) => {
                const p = payload?.[0]?.payload;
                if (!active || !p) return null;
                return (
                  <div className="energy-tooltip">
                    <strong>{p.label} SGT</strong>
                    {visible.map((s) => (
                      <div key={s.id}>
                        <i style={{ background: s.color }} />
                        {s.label}
                        <b>{number(p[s.key], 2)} kWh</b>
                      </div>
                    ))}
                  </div>
                );
              }}
            />
            {showConfidence &&
              visible
                .filter((s) => s.id !== 'grid')
                .map((s) => (
                  <Area
                    key={s.id}
                    dataKey={s.id + '_range'}
                    stroke="none"
                    fill={s.color}
                    fillOpacity={0.14}
                    isAnimationActive={false}
                  />
                ))}
            {visible.map((s) => (
              <Line
                key={s.id}
                type="monotone"
                name={s.label}
                dataKey={s.key}
                stroke={s.color}
                strokeWidth={2.3}
                strokeDasharray={s.id === 'grid' ? '5 4' : undefined}
                dot={false}
                isAnimationActive={false}
              />
            ))}
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <details className="chart-data">
        <summary>View hourly forecast table</summary>
        <div
          className="table-scroll series-table"
          tabIndex={0}
          role="region"
          aria-label="Hourly forecast table"
        >
          <table>
            <thead>
              <tr>
                <th>Time (SGT)</th>
                {fields.map((s) => (
                  <th key={s.id}>{s.label} (kWh)</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {chartData.map((p) => (
                <tr key={p.timestamp}>
                  <td>{p.label}</td>
                  {fields.map((s) => (
                    <td key={s.id}>
                      {number(p[s.key], 2)}
                      {showConfidence && s.id !== 'grid' && (
                        <small className="table-sub">
                          Bounds {p[s.id + '_range'].map((n) => number(n, 2)).join(' – ')}
                        </small>
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </>
  );
}
