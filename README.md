# AI-Powered Precision Agriculture

Working crop monitoring application for field teams, agronomists, and farm operators:

- Live Open-Meteo weather ingest
- Copernicus Sentinel-2 scene lookup by field boundary
- Public Sentinel-2 Cloud-Optimized GeoTIFF red/NIR sampling for NDVI processing
- IoT/manual sensor ingestion API
- Field registration with crop, location, soil, sowing, and irrigation metadata
- OpenStreetMap field boundary map
- NDVI trend, zone health map, health score, and risk score
- Alert, recommendation, and printable agronomist report workflow
- Socket.IO realtime dashboard updates
- SQLite persistence in `server/data/crop-monitoring.sqlite`

## Run

```bash
npm install
npm run dev
```

Open:

```text
http://localhost:5173
```

The API runs on:

```text
http://localhost:4100
```

## Useful Commands

```bash
npm run build
npm run lint
npm run api
npm run web
```

## API

- `GET /api/health` checks API status.
- `GET /api/analysis` returns field health, risk, trends, zones, alerts, and pipeline state.
- `GET /api/fields` returns registered fields.
- `POST /api/fields` registers a new geotagged field.
- `POST /api/run-analysis` fetches weather, looks up Sentinel-2 metadata, samples public Sentinel-2 COG bands when available, and recalculates risk.
- `POST /api/sensor-readings` ingests a manual IoT reading and recalculates risk.
- `POST /api/ndvi/:fieldId` runs NDVI processing for one field from public Sentinel-2 COG red/NIR assets.
- `GET /api/weather/:fieldId` returns the latest Open-Meteo snapshot for a field.
- `GET /api/satellite-scenes/:fieldId` returns latest Copernicus/Earth Search metadata for a field.

Example sensor payload:

```json
{
  "fieldId": "north-plot",
  "soilMoisture": 28,
  "humidity": 62,
  "temperature": 33,
  "ph": 6.7
}
```

Run a full real-data refresh:

```powershell
Invoke-RestMethod http://localhost:4100/api/run-analysis -Method POST
```

Run NDVI processing for one field:

```powershell
Invoke-RestMethod http://localhost:4100/api/ndvi/north-plot -Method POST
```

The NDVI processor uses public Sentinel-2 COG assets when available. If public imagery is temporarily unavailable or cloudy for a field, the dashboard continues working with weather and sensor-based estimates.
