'use client';

import { useMemo } from 'react';

type Stop = { id: string; label: string; lat: number | null; lng: number | null };
type Props = { encodedPolyline?: string | null; mapImageDataUrl?: string | null; stops: Stop[]; label: string };

function decodePolyline(encoded: string): Array<[number, number]> {
  const points: Array<[number, number]> = [];
  let index = 0, lat = 0, lng = 0;
  while (index < encoded.length) {
    let result = 0, shift = 0, byte: number;
    do { byte = encoded.charCodeAt(index++) - 63; result |= (byte & 0x1f) << shift; shift += 5; } while (byte >= 0x20 && index < encoded.length);
    lat += (result & 1) ? ~(result >> 1) : result >> 1;
    result = 0; shift = 0;
    do { byte = encoded.charCodeAt(index++) - 63; result |= (byte & 0x1f) << shift; shift += 5; } while (byte >= 0x20 && index < encoded.length);
    lng += (result & 1) ? ~(result >> 1) : result >> 1;
    points.push([lat / 1e5, lng / 1e5]);
  }
  return points;
}
function mercator(lat: number, lng: number): [number, number] {
  const safeLat = Math.max(-85.05112878, Math.min(85.05112878, lat));
  const sin = Math.sin(safeLat * Math.PI / 180);
  return [lng, Math.log((1 + sin) / (1 - sin)) / 2];
}
export default function DailyMobilityMap({ encodedPolyline, mapImageDataUrl, stops, label }: Props) {
  const drawing = useMemo(() => {
    if (!encodedPolyline) return null;
    const route = decodePolyline(encodedPolyline);
    if (route.length < 2) return null;
    const projected = route.map(([lat, lng]) => mercator(lat, lng));
    const projectedStops = stops.filter((stop) => typeof stop.lat === 'number' && typeof stop.lng === 'number')
      .map((stop) => ({ ...stop, point: mercator(stop.lat!, stop.lng!) }));
    const all = [...projected, ...projectedStops.map((stop) => stop.point)];
    const minX = Math.min(...all.map((point) => point[0]));
    const maxX = Math.max(...all.map((point) => point[0]));
    const minY = Math.min(...all.map((point) => point[1]));
    const maxY = Math.max(...all.map((point) => point[1]));
    const width = Math.max(maxX - minX, 0.00001), height = Math.max(maxY - minY, 0.00001);
    const project = (point: [number, number]) => [
      28 + ((point[0] - minX) / width) * 664,
      24 + ((maxY - point[1]) / height) * 232,
    ] as [number, number];
    return {
      path: projected.map((point, index) => { const [x,y] = project(point); return (index ? 'L' : 'M') + x.toFixed(1) + ',' + y.toFixed(1); }).join(' '),
      stops: projectedStops.map((stop, index) => ({ id: stop.id, label: stop.label, index: index + 1, point: project(stop.point) })),
      start: project(projected[0]), end: project(projected[projected.length - 1]),
    };
  }, [encodedPolyline, stops]);
  if (mapImageDataUrl) return <figure className="daily-mobility-map"><img className="daily-mobility-map-image" src={mapImageDataUrl} alt={label + ' road map with calculated route and stop markers'} /><figcaption><span><i className="start" />Start</span><span><i className="stop" />Numbered stops</span><span><i className="finish" />Return</span><small>Google Maps road map · traffic-aware route estimate</small></figcaption></figure>;
  if (!drawing) return <div className="daily-mobility-map-unavailable">Road geometry is not available for this route. The stop sequence remains available below.</div>;
  return <figure className="daily-mobility-map">
    <svg viewBox="0 0 720 280" role="img" aria-label={label + ' route map with calculated road geometry'}>
      <path className="daily-mobility-map-route-shadow" d={drawing.path} />
      <path className="daily-mobility-map-route" d={drawing.path} />
      <circle className="daily-mobility-map-anchor" cx={drawing.start[0]} cy={drawing.start[1]} r="7" />
      <circle className="daily-mobility-map-finish" cx={drawing.end[0]} cy={drawing.end[1]} r="7" />
      {drawing.stops.map((stop) => <g key={stop.id}>
        <circle className="daily-mobility-map-stop" cx={stop.point[0]} cy={stop.point[1]} r="10" />
        <text className="daily-mobility-map-stop-number" x={stop.point[0]} y={stop.point[1] + 3.5}>{stop.index}</text>
      </g>)}
    </svg>
    <figcaption><span><i className="start" />Start</span><span><i className="stop" />Stops</span><span><i className="finish" />Return</span><small>Google Routes road geometry · not a confirmed journey</small></figcaption>
  </figure>;
}
