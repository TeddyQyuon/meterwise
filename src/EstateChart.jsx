import { useId } from 'react';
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

export const series = [
  { key: 'load', name: 'Common load', color: '#059b79' },
  { key: 'solar', name: 'Solar generation', color: '#f5a524' },
  { key: 'grid', name: 'Grid import', color: '#8176d9' },
];

function EnergyTooltip({ active, payload, visible }) {
  const point = payload?.[0]?.payload;
  if (!active || !point) return null;
  return (
    <div className="energy-tooltip">
      <strong>{point.label} SGT</strong>
      {series
        .filter((s) => visible.includes(s.key))
        .map((s) => (
          <div key={s.key}>
            <i style={{ background: s.color }} />
            {s.name}
            <b>{point[s.key] == null ? 'Unavailable' : number(point[s.key], 2) + ' kWh'}</b>
          </div>
        ))}
      {point.grid === null && <small>Incomplete readings</small>}
    </div>
  );
}

export default function EstateChart({ data, visible = ['load', 'solar', 'grid'], hourly = false }) {
  const id = useId().replace(/[^a-z0-9]/gi, '');
  const tick = { fontSize: 11.5, fill: '#65736f' };
  const dailyTicks = hourly && data.length > 24;
  const ticks = dailyTicks ? data.filter((p) => p.hour === 0).map((p) => p.label) : undefined;
  return (
    <ResponsiveContainer width="100%" height="100%" minWidth={0}>
      <ComposedChart data={data} margin={{ top: 10, right: 22, left: 0, bottom: 4 }}>
        <defs>
          {series.map((s) => (
            <linearGradient id={id + s.key} key={s.key} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={s.color} stopOpacity={0.22} />
              <stop offset="100%" stopColor={s.color} stopOpacity={0.015} />
            </linearGradient>
          ))}
        </defs>
        <CartesianGrid vertical={false} stroke="#e3eae8" strokeDasharray="4 4" />
        <XAxis
          dataKey="label"
          axisLine={false}
          tickLine={false}
          tick={tick}
          tickMargin={10}
          ticks={ticks}
          minTickGap={15}
          tickFormatter={(label) =>
            dailyTicks ? label.split(',')[0] : hourly ? label.split(', ')[1] : label
          }
        />
        <YAxis
          axisLine={false}
          tickLine={false}
          tick={tick}
          tickMargin={9}
          width={48}
          tickCount={5}
          tickFormatter={(v) => number(v, 2)}
        />
        <Tooltip
          cursor={{ stroke: '#99aca7', strokeDasharray: '4 3' }}
          isAnimationActive={false}
          filterNull={false}
          content={<EnergyTooltip visible={visible} />}
        />
        {series.map(({ key, name, color }) => {
          if (!visible.includes(key)) return null;
          const Curve = key === 'grid' ? Line : Area;
          return (
            <Curve
              key={key}
              type="monotone"
              name={name}
              dataKey={key}
              stroke={color}
              strokeDasharray={key === 'grid' ? '5 4' : undefined}
              fill={key === 'grid' ? 'none' : 'url(#' + id + key + ')'}
              fillOpacity={1}
              strokeWidth={key === 'grid' ? 1.8 : 2.4}
              dot={data.length <= 14 ? { r: 3, strokeWidth: 2, fill: 'white' } : false}
              activeDot={{ r: 4, stroke: '#fff', strokeWidth: 2 }}
              connectNulls={false}
              isAnimationActive={false}
            />
          );
        })}
      </ComposedChart>
    </ResponsiveContainer>
  );
}
