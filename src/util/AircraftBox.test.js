import { describe, it, expect } from '@jest/globals';
import { aircraftHtml, aircraftRows, clockOptions } from './AircraftBox.js';
import { hoverHtml, isAircraft, typeLine } from './HoverLabel.js';

const NOW = Date.parse('2026-12-17T22:00:00Z');
const CES = { map_layer: 'air', identity: '781684', callsign: 'CES788', airline_short: 'China Eastern', aircraft_type: 'A359',
  aircraft_name: 'Airbus A350-900', registration: 'B-307Y', altitude_m: 10058.4, vertical_rate_ms: 0, speed_kmh: 835.3,
  course_deg: 48, squawk: '2000', last_seen: '2026-12-17T21:59:50+00:00' };
const ROUTE = { origin_icao: 'EHAM', destination_icao: 'ZSPD', origin_name: 'Amsterdam Airport Schiphol',
  destination_name: 'Shanghai Pudong International Airport', route_source: 'adsbdb', arrival_estimated_at: '2026-12-18T08:30:00Z' };
const row = (a, k) => Object.fromEntries(aircraftRows(a))[k];

describe('isAircraft', () => {
  it('the air layers and a 24-bit address', () => {
    expect(isAircraft(CES)).toBe(true);
    expect(isAircraft({ map_layer: 'air_low', identity: '~2A00FF' })).toBe(true);
    for (const a of [undefined, {}, { ...CES, map_layer: 'air_warfare' }, { ...CES, map_layer: 'rail' },
      { ...CES, identity: 'm528437' }, { ...CES, identity: 781684 }]) expect(isAircraft(a)).toBe(false);
  });
});

describe('the hover box with no route', () => {
  it('says the type and the registration', () => {
    expect(typeLine(CES)).toBe('Airbus A350-900 \u00b7 B-307Y');
    expect(hoverHtml(CES, 'SALT aircraft 781684', NOW)).toBe('China Eastern 788<br>Airbus A350-900 \u00b7 B-307Y');
  });

  it('not when there is one', () => {
    expect(typeLine({ ...CES, ...ROUTE })).toBeNull();
    expect(hoverHtml({ ...CES, ...ROUTE }, '', NOW)).not.toContain('B-307Y');
  });

  it('under "New route", which names no airports', () => {
    expect(hoverHtml({ ...CES, route_check: 'implausible' }, '', NOW))
      .toBe('China Eastern 788<br>New route &lt; 24hrs old<br>Airbus A350-900 \u00b7 B-307Y');
  });

  it('the code without a name, a list\'s registration, and never the registration twice', () => {
    expect(typeLine({ ...CES, aircraft_name: undefined })).toBe('A359 \u00b7 B-307Y');
    expect(typeLine({ ...CES, registration: undefined, list_registration: 'N1007G' })).toBe('Airbus A350-900 \u00b7 N1007G');
    expect(typeLine({ ...CES, callsign: 'OHLVA', airline_short: undefined, registration: 'OH-LVA' })).toBe('Airbus A350-900');
    expect(typeLine({ map_layer: 'air', identity: 'abc123' })).toBeNull();
  });

  it('nothing for anything else on the map', () => {
    expect(hoverHtml({ map_layer: 'water', name: 'VIKING GRACE', registration: 'x' }, '', NOW)).toBe('VIKING GRACE');
  });
});

describe('the click box', () => {
  it('rows of what is known, in both units', () => {
    expect(aircraftRows(CES).slice(0, 8)).toEqual([
      ['Type', 'Airbus A350-900 (A359)'], ['Registration', 'B-307Y'], ['Operator', 'China Eastern'], ['Call sign', 'CES788'],
      ['Hex code', '781684'], ['Altitude', '33,000 ft (10,058 m), level'], ['Speed', '451 kt (835 km/h)'], ['Direction', 'NE (48\u00b0)'],
    ]);
    expect(row(CES, 'Last heard')).toMatch(/\d\d:59:50/);
  });

  it("the time as this viewer's Home Assistant writes it", () => {
    const at = { last_seen: '2026-12-17T21:59:50+00:00' };
    const say = (locale, config) => aircraftRows(at, clockOptions({ locale, config }))[0][1];
    const central = { time_zone: 'America/Chicago' };
    expect(say({ time_format: '24', time_zone: 'server' }, central)).toBe('15:59:50');
    expect(say({ time_format: '12', time_zone: 'server' }, central)).toMatch(/^0?3:59:50\s?PM$/);
    expect(aircraftRows({ last_seen: '2026-12-18T06:05:00Z' }, clockOptions({ locale: { time_format: '24', time_zone: 'server' }, config: central }))[0][1]).toBe('00:05:00');
    expect(clockOptions({ locale: { time_format: 'language', time_zone: 'local' }, config: central })).toEqual({});
    expect(clockOptions(undefined)).toEqual({});
  });

  it('an absent value has no row', () => {
    expect(aircraftRows({ map_layer: 'air', identity: 'abc123' })).toEqual([['Hex code', 'ABC123']]);
    expect(aircraftRows({})).toEqual([]);
    expect(row({ altitude_m: 'high', speed_kmh: NaN }, 'Altitude')).toBeUndefined();
  });

  it('the edges', () => {
    expect(row({ altitude_m: 0 }, 'Altitude')).toBe('0 ft (0 m)');
    expect(row({ altitude_m: 900, vertical_rate_ms: -6 }, 'Altitude')).toBe('2,953 ft (900 m), descending');
    expect(row({ altitude_m: 900, vertical_rate_ms: 1, climb_status: 'climbing' }, 'Altitude')).toContain('climbing');
    expect(row({ course_deg: 359 }, 'Direction')).toBe('N (359\u00b0)');
    expect(row({ heading_deg: 180 }, 'Direction')).toBe('S (180\u00b0)');
    expect(row({ identity: 'abc123', identity_hidden: true }, 'Hex code')).toBe('ABC123 (temporary, for privacy)');
    expect(row({ aircraft_type: 'B7XX', aircraft_name: 'Boeing (B7XX)' }, 'Type')).toBe('Boeing (B7XX)');
    expect(row({ callsign: 'N123AB' }, 'Call sign')).toBeUndefined(); // the box is named by it
  });

  it('the route with its time, airports and source', () => {
    const html = aircraftHtml({ ...CES, ...ROUTE }, 'China Eastern 788', NOW);
    expect(html).toContain('<div class="ltmc-title">China Eastern 788</div><div class="ltmc-route"><b>EHAM-ZSPD in 10 h 30 min</b>'
      + '<br>Amsterdam Airport Schiphol<br>to Shanghai Pudong International Airport<div class="ltmc-route-source">Route from adsbdb</div></div>');
    expect(aircraftHtml(CES, 'x', NOW)).not.toContain('ltmc-route');
  });

  it('feed text is never read as HTML', () => {
    const bad = '<img src=x onerror=alert(1)>';
    const html = aircraftHtml({ ...CES, ...ROUTE, operator: bad, registration: bad, aircraft_name: bad, squawk: bad, origin_name: bad }, bad, NOW);
    expect(html).not.toContain('<img');
    expect(hoverHtml({ ...CES, aircraft_name: bad }, '', NOW)).not.toContain('<img');
  });
});
