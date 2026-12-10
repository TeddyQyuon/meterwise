import { useState } from 'react';
import EstateChart from './EstateChart';
import { Panel } from './estate-ui';
import snapshot from './guest-forecast.json';
import './guest-estate.css';

const forecastDay = new Intl.DateTimeFormat('en-SG', {
  timeZone: 'Asia/Singapore', dateStyle: 'long',
}).format(new Date(snapshot.firstHour));

export default function GuestEstate() {
  const [id, setId] = useState(snapshot.blocks[0].id);
  const block = snapshot.blocks.find(item => item.id === id);
  const points = block.hourly.map(([hour, load, solar, grid]) => ({
    label: String(hour).padStart(2, '0') + ':00', load, solar, grid,
  }));

  return (
    <main className="guest-estate">
      <header>
        <strong>MeterWise</strong>
        <a className="button secondary" href="/">Open full workspace</a>
      </header>
      <h1>Guest estate forecast</h1>
      <p>Explore a saved 24-hour forecast trained on simulated meter readings. Guest access is read-only.</p>
      <label htmlFor="guest-block">HDB block</label>
      <select id="guest-block" value={id} onChange={event => setId(event.target.value)}>
        {snapshot.blocks.map(item => (
          <option key={item.id} value={item.id}>{item.town} · {item.address}</option>
        ))}
      </select>
      <Panel title={block.address} subtitle={forecastDay + ' · Singapore time · kWh per hour'}>
        <div className="guest-chart" aria-hidden="true"><EstateChart data={points} /></div>
        <p>Common load, rooftop solar and grid imports. The table gives the values for each hour.</p>
        <details>
          <summary>Hourly forecast table</summary>
          <table>
            <caption>{block.address} · hourly energy (kWh)</caption>
            <thead><tr><th>Time (SGT)</th><th>Load</th><th>Solar</th><th>Grid import</th></tr></thead>
            <tbody>{points.map(point => (
              <tr key={point.label}><th scope="row">{point.label}</th><td>{point.load}</td><td>{point.solar}</td><td>{point.grid}</td></tr>
            ))}</tbody>
          </table>
        </details>
        <p>Model: histogram gradient boosting. One-step load holdout R²: {block.loadR2 ?? 'Unavailable'}.</p>
      </Panel>
    </main>
  );
}
