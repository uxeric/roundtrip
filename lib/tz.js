// A rough "where am I" from the system timezone, used to aim relay bearings
// until the user sets a location. Coordinates are the zone's namesake city.
const ZONES = {
  'America/New_York': [40.71, -74.01, 'New York'], 'America/Toronto': [43.65, -79.38, 'Toronto'],
  'America/Montreal': [45.5, -73.57, 'Montreal'], 'America/Detroit': [42.33, -83.05, 'Detroit'],
  'America/Chicago': [41.88, -87.63, 'Chicago'], 'America/Winnipeg': [49.9, -97.14, 'Winnipeg'],
  'America/Denver': [39.74, -104.99, 'Denver'], 'America/Edmonton': [53.55, -113.49, 'Edmonton'],
  'America/Phoenix': [33.45, -112.07, 'Phoenix'], 'America/Los_Angeles': [34.05, -118.24, 'Los Angeles'],
  'America/Vancouver': [49.28, -123.12, 'Vancouver'], 'America/Halifax': [44.65, -63.57, 'Halifax'],
  'America/St_Johns': [47.56, -52.71, "St. John's"], 'America/Anchorage': [61.22, -149.9, 'Anchorage'],
  'Pacific/Honolulu': [21.31, -157.86, 'Honolulu'], 'America/Mexico_City': [19.43, -99.13, 'Mexico City'],
  'America/Sao_Paulo': [-23.55, -46.63, 'São Paulo'], 'America/Argentina/Buenos_Aires': [-34.6, -58.38, 'Buenos Aires'],
  'America/Bogota': [4.71, -74.07, 'Bogotá'], 'America/Lima': [-12.05, -77.04, 'Lima'],
  'Europe/London': [51.51, -0.13, 'London'], 'Europe/Dublin': [53.35, -6.26, 'Dublin'],
  'Europe/Paris': [48.86, 2.35, 'Paris'], 'Europe/Berlin': [52.52, 13.4, 'Berlin'],
  'Europe/Madrid': [40.42, -3.7, 'Madrid'], 'Europe/Rome': [41.9, 12.5, 'Rome'],
  'Europe/Amsterdam': [52.37, 4.9, 'Amsterdam'], 'Europe/Brussels': [50.85, 4.35, 'Brussels'],
  'Europe/Zurich': [47.38, 8.54, 'Zurich'], 'Europe/Stockholm': [59.33, 18.07, 'Stockholm'],
  'Europe/Oslo': [59.91, 10.75, 'Oslo'], 'Europe/Copenhagen': [55.68, 12.57, 'Copenhagen'],
  'Europe/Helsinki': [60.17, 24.94, 'Helsinki'], 'Europe/Warsaw': [52.23, 21.01, 'Warsaw'],
  'Europe/Prague': [50.08, 14.44, 'Prague'], 'Europe/Vienna': [48.21, 16.37, 'Vienna'],
  'Europe/Lisbon': [38.72, -9.14, 'Lisbon'], 'Europe/Athens': [37.98, 23.73, 'Athens'],
  'Europe/Istanbul': [41.01, 28.98, 'Istanbul'], 'Europe/Kyiv': [50.45, 30.52, 'Kyiv'],
  'Europe/Moscow': [55.76, 37.62, 'Moscow'], 'Africa/Johannesburg': [-26.2, 28.05, 'Johannesburg'],
  'Africa/Lagos': [6.52, 3.38, 'Lagos'], 'Africa/Nairobi': [-1.29, 36.82, 'Nairobi'],
  'Africa/Cairo': [30.04, 31.24, 'Cairo'], 'Asia/Dubai': [25.2, 55.27, 'Dubai'],
  'Asia/Kolkata': [22.57, 88.36, 'Kolkata'], 'Asia/Singapore': [1.35, 103.82, 'Singapore'],
  'Asia/Hong_Kong': [22.32, 114.17, 'Hong Kong'], 'Asia/Shanghai': [31.23, 121.47, 'Shanghai'],
  'Asia/Tokyo': [35.68, 139.69, 'Tokyo'], 'Asia/Seoul': [37.57, 126.98, 'Seoul'],
  'Asia/Bangkok': [13.76, 100.5, 'Bangkok'], 'Asia/Jakarta': [-6.21, 106.85, 'Jakarta'],
  'Asia/Manila': [14.6, 120.98, 'Manila'], 'Asia/Taipei': [25.03, 121.57, 'Taipei'],
  'Australia/Sydney': [-33.87, 151.21, 'Sydney'], 'Australia/Melbourne': [-37.81, 144.96, 'Melbourne'],
  'Australia/Brisbane': [-27.47, 153.03, 'Brisbane'], 'Australia/Perth': [-31.95, 115.86, 'Perth'],
  'Pacific/Auckland': [-36.85, 174.76, 'Auckland'],
};

export function homeFromTimezone() {
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const z = ZONES[tz];
  return z ? { lat: z[0], lon: z[1], label: z[2], source: 'timezone' } : null;
}
