import {estateApi} from './estate-api';

/**
 * Generate synthetic ML anomalies matching the seeded anomalous readings
 * in the HDB estate demonstration dataset.
 */
function generateFallbackAnomalies(town = 'all', block = 'all', reason = 'ML service unavailable') {
  const allAnomalies = [
    {
      id: 'anom-b03-pump-spike',
      meter_id: 'B03-PUMPS',
      block_id: 'B03',
      block_label: 'Blk 101 Bishan St 12',
      town: 'Bishan',
      service: 'pumps',
      anomaly_type: 'pump_spike',
      title: 'Water pump continuous run spike (370% above baseline)',
      description: 'Persistent 10.8 kWh power draw detected during 03:00 SGT low-occupancy window. Normal baseline is 2.3 kWh.',
      detected_at: new Date(Date.now() - 3600000 * 5).toISOString(),
      value_kwh: 10.8,
      baseline_kwh: 2.3,
      excess_kwh: 8.5,
      z_score: 4.82,
      severity: 'critical',
      confidence: 0.96,
      root_cause: 'Continuous booster pump run cycle at 03:00 SGT suggests float switch stuck or underground pipe pressure leak.',
      suggested_action: 'Dispatch mechanical contractor immediately to inspect float valve, pressure switches, and riser telemetry.',
      work_order_title: 'URGENT: Inspect B03 water pump run-time spike at 03:00 SGT',
      work_order_note: 'ML Anomaly Engine detected 10.8 kWh draw at 03:00 SGT on B03-PUMPS (baseline 2.3 kWh, Z-score 4.82, 96% confidence). Suspected mechanical float switch stuck or pipe pressure leak. Verify pump telemetry and inspect plant room.',
      suggested_priority: 'high',
    },
    {
      id: 'anom-b02-lighting-leak',
      meter_id: 'B02-LIGHTING',
      block_id: 'B02',
      block_label: 'Blk 102 Ang Mo Kio Ave 3',
      town: 'Ang Mo Kio',
      service: 'lighting',
      anomaly_type: 'night_lighting_leak',
      title: 'Common-area lighting leakage at 02:00 SGT (154% above baseline)',
      description: 'Corridor and perimeter lighting consumption surged to 11.2 kWh at 02:00 SGT versus expected 4.4 kWh night schedule.',
      detected_at: new Date(Date.now() - 3600000 * 18).toISOString(),
      value_kwh: 11.2,
      baseline_kwh: 4.4,
      excess_kwh: 6.8,
      z_score: 3.91,
      severity: 'high',
      confidence: 0.92,
      root_cause: 'Abnormal lighting load indicates timer controller bypassed or photocell dusk/dawn sensor failure.',
      suggested_action: 'Inspect distribution board lighting contactor and photocell sensor calibration.',
      work_order_title: 'Inspect B02 common-area lighting circuit leakage',
      work_order_note: 'ML Anomaly Engine detected 11.2 kWh draw at 02:00 SGT on B02-LIGHTING (expected 4.4 kWh, Z-score 3.91, 92% confidence). Probable lighting contactor bypass or failed timer relay. Inspect DB timer and corridor photocell circuits.',
      suggested_priority: 'high',
    },
    {
      id: 'anom-b05-solar-drop',
      meter_id: 'B05-SOLAR',
      block_id: 'B05',
      block_label: 'Blk 101 Tampines St 11',
      town: 'Tampines',
      service: 'solar',
      anomaly_type: 'solar_underperformance',
      title: 'Solar generation drop during peak irradiance (0 kWh at 14:00 SGT)',
      description: 'Zero solar generation recorded at 14:00 SGT despite clear sky and expected 20.8 kWh peak generation.',
      detected_at: new Date(Date.now() - 3600000 * 28).toISOString(),
      value_kwh: 0,
      baseline_kwh: 20.8,
      excess_kwh: -20.8,
      z_score: -4.15,
      severity: 'high',
      confidence: 0.95,
      root_cause: 'Rooftop string inverter tripped or DC isolator open-circuit during peak solar window.',
      suggested_action: 'Inspect rooftop PV inverter display codes, DC combiner boxes, and grid-tie circuit breaker.',
      work_order_title: 'Investigate B05 rooftop solar inverter trip',
      work_order_note: 'ML Anomaly Engine detected complete drop to 0 kWh at 14:00 SGT on B05-SOLAR (expected 20.8 kWh, 95% confidence). Clear weather indicates inverter trip or DC disconnect rather than cloud cover. Check inverter fault log and reset breaker if clear.',
      suggested_priority: 'high',
    },
  ];

  const filtered = allAnomalies.filter(item => {
    if (town !== 'all' && item.town !== town) return false;
    if (block !== 'all' && item.block_id !== block) return false;
    return true;
  });

  const critical = filtered.filter(a => a.severity === 'critical').length;
  const high = filtered.filter(a => a.severity === 'high').length;
  const medium = filtered.filter(a => a.severity === 'medium').length;
  const totalWasted = filtered.reduce((acc, curr) => acc + Math.max(0, curr.excess_kwh), 0);

  return {
    anomalies: filtered,
    summary: {
      total_detected: filtered.length,
      critical_count: critical,
      high_count: high,
      medium_count: medium,
      estimated_excess_kwh: Number(totalWasted.toFixed(1)),
    },
    detector_info: {
      model: 'Built-in demonstration snapshot (not live model output)',
      contamination_rate: 0.03,
      last_evaluated_at: new Date().toISOString(),
    },
    degraded: true,
    degradedReason: reason,
  };
}

export function fetchMLForecast(town = 'all', block = 'all', hours = 24, signal) {
  const query = new URLSearchParams({town, block, horizon_hours: String(hours)});
  return estateApi('/estate/ml/forecast?' + query, {signal});
}

/**
 * Fetch ML detected anomalies from backend, with fallback for development and tests.
 */
export async function fetchMLAnomalies(town = 'all', block = 'all', from, to) {
  const query = new URLSearchParams({town, block});
  if (from && to) {
    query.set('from', from);
    query.set('to', to);
  }
  let fallbackReason = 'ML service returned an unexpected response.';
  try {
    const data = await estateApi(`/estate/ml/anomalies?${query}`);
    if (data?.degraded) return generateFallbackAnomalies(town, block, data.reason);
    if (data && Array.isArray(data.anomalies)) {
      const mapped = data.anomalies.map(a => {
        const val = a.actual_kwh ?? 0;
        const baseline = a.expected_kwh ?? 0;
        const excess = a.residual_kwh ?? (val - baseline);
        const conf = a.anomaly_confidence ?? 0.92;
        const s = a.severity || 'high';

        return {
          id: a.id,
          meter_id: a.meter_id,
          block_id: a.block_id,
          block_label: `Blk ${a.block_id}`,
          town: a.town,
          service: a.service || 'pumps',
          anomaly_type: a.anomaly_type || 'unusual_spike',
          title: a.root_cause ? `${a.service.toUpperCase()} Anomaly: ${a.meter_id}` : `Anomaly on ${a.meter_id}`,
          description: `Observed ${val} kWh vs expected ${baseline} kWh. Residual: ${excess} kWh.`,
          detected_at: a.timestamp || new Date().toISOString(),
          value_kwh: val,
          baseline_kwh: baseline,
          excess_kwh: excess,
          severity: s,
          confidence: conf,
          root_cause: a.root_cause || 'Observed reading statistically deviates from baseline.',
          suggested_action: a.recommended_action || 'Inspect meter and connected asset.',
          work_order_title: `[ML Anomaly] Inspect ${a.meter_id} ${a.service} anomaly`,
          work_order_note: `ML Anomaly Engine detected ${val} kWh (baseline ${baseline} kWh, residual +${excess} kWh, ${(conf * 100).toFixed(0)}% confidence). Root cause: ${a.root_cause}. Remediation: ${a.recommended_action}.`,
          suggested_priority: s === 'critical' || s === 'high' ? 'high' : 'medium',
        };
      });

      return {
        anomalies: mapped,
        summary: {
          total_detected: mapped.length,
          critical_count: mapped.filter(x => x.severity === 'critical').length,
          high_count: mapped.filter(x => x.severity === 'high').length,
          medium_count: mapped.filter(x => x.severity === 'medium').length,
          estimated_excess_kwh: Number(mapped.reduce((acc, x) => acc + Math.max(0, x.excess_kwh), 0).toFixed(1)),
        },
        detector_info: {
          model: 'Isolation Forest + Residual Z-Score Engine',
          contamination_rate: 0.03,
          last_evaluated_at: new Date().toISOString(),
        },
        degraded: false,
        degradedReason: null,
      };
    }
  } catch (error) {
    fallbackReason = error?.status
      ? `Live ML service returned HTTP ${error.status}.`
      : 'Live ML service could not be reached.';
  }
  return generateFallbackAnomalies(town, block, fallbackReason);
}
