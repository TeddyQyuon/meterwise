import test from 'node:test';
import assert from 'node:assert/strict';
import { forecastSeries, totals } from '../../src/forecast.js';

const block = (load, solar) => ({
  hourly: Array.from({ length: 48 }, (_, i) => ({
    timestamp: new Date(Date.UTC(2026, 11, 1, i - 8)).toISOString(),
    hour: i % 24,
    predicted_load_kwh: load,
    predicted_solar_kwh: i % 24 === 12 ? solar : 0,
  })),
});

test('48 distinct hours retain imports across nights and blocks', () => {
  const points = forecastSeries([block(1, 50), block(2, 0)]);
  assert.equal(points.length, 48);
  assert.notEqual(points[12].label, points[36].label);
  assert.equal(points[12].net_predicted_grid, 2);
  const result = totals(points);
  assert.equal(result.grid, 142);
  assert.equal(result.used, 2);
  assert.equal(result.share, 2);
});

test('scenarios conserve shifted energy and exclude surplus from savings', () => {
  const input = [block(10, 30)];
  const base = totals(forecastSeries(input));
  const shifted = totals(forecastSeries(input, 'shift'));
  assert.equal(shifted.load, base.load);
  assert.ok(shifted.grid < base.grid);
  assert.equal(totals(forecastSeries(input, 'solar')).grid, base.grid);
  assert.equal(totals(forecastSeries(input, 'lighting')).load, 453.6);
  assert.equal(totals(forecastSeries([block(2, 0)])).share, null);
});
