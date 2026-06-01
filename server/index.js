import cors from 'cors'
import express from 'express'
import bcrypt from 'bcryptjs'
import { fromUrl } from 'geotiff'
import jwt from 'jsonwebtoken'
import { DatabaseSync } from 'node:sqlite'
import { createServer } from 'node:http'
import { mkdir } from 'node:fs/promises'
import path from 'node:path'
import PDFDocument from 'pdfkit'
import proj4 from 'proj4'
import { fileURLToPath } from 'node:url'
import { Server } from 'socket.io'
import { z } from 'zod'

const app = express()
const httpServer = createServer(app)
const io = new Server(httpServer, {
  cors: { origin: '*' },
})

const port = process.env.PORT || 4100
const jwtSecret = process.env.JWT_SECRET || 'dev-precision-agriculture-secret'
const __dirname = path.dirname(fileURLToPath(import.meta.url))
const dataDir = path.join(__dirname, 'data')
const sqliteFile = path.join(dataDir, 'crop-monitoring.sqlite')
let db

app.use(cors())
app.use(express.json({ limit: '1mb' }))

const readingSchema = z.object({
  fieldId: z.string(),
  deviceId: z.string().default('manual-console'),
  soilMoisture: z.coerce.number().min(0).max(100),
  humidity: z.coerce.number().min(0).max(100),
  temperature: z.coerce.number().min(-10).max(60),
  ph: z.coerce.number().min(3).max(10),
})

const fieldSchema = z.object({
  name: z.string().min(2),
  crop: z.string().min(2),
  areaHa: z.coerce.number().positive(),
  latitude: z.coerce.number().min(-90).max(90),
  longitude: z.coerce.number().min(-180).max(180),
  soilType: z.string().default('Loam'),
  sowingDate: z.string().default('2026-05-01'),
  irrigationType: z.string().default('Drip'),
  boundary: z.any().optional(),
})

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6),
})

const registerSchema = loginSchema.extend({
  name: z.string().min(2),
  role: z.enum(['admin', 'farmer']).default('farmer'),
})

const defaultState = {
  users: [
    {
      id: 'admin-demo',
      name: 'Admin Demo',
      email: 'admin@farm.local',
      passwordHash: bcrypt.hashSync('admin123', 10),
      role: 'admin',
      createdAt: new Date().toISOString(),
    },
    {
      id: 'farmer-demo',
      name: 'Farmer Demo',
      email: 'farmer@farm.local',
      passwordHash: bcrypt.hashSync('farmer123', 10),
      role: 'farmer',
      createdAt: new Date().toISOString(),
    },
  ],
  fields: [
    {
      id: 'north-plot',
      ownerId: 'farmer-demo',
      name: 'North Plot',
      crop: 'Wheat',
      areaHa: 18.4,
      source: 'Sentinel-2 + IoT + weather',
      latitude: 28.611,
      longitude: 77.209,
      soilType: 'Alluvial loam',
      sowingDate: '2026-04-18',
      irrigationType: 'Drip',
      ndviSeries: [
        observation('2026-05-26', 0.63, 'seed'),
        observation('2026-05-27', 0.66, 'seed'),
        observation('2026-05-28', 0.68, 'seed'),
        observation('2026-05-29', 0.64, 'seed'),
        observation('2026-05-30', 0.58, 'seed'),
        observation('2026-05-31', 0.55, 'seed'),
        observation('2026-06-01', 0.57, 'seed'),
      ],
    },
    {
      id: 'east-block',
      ownerId: 'farmer-demo',
      name: 'East Block',
      crop: 'Paddy',
      areaHa: 23.1,
      source: 'Sentinel-2 + IoT + weather',
      latitude: 28.602,
      longitude: 77.221,
      soilType: 'Clay loam',
      sowingDate: '2026-04-08',
      irrigationType: 'Flood',
      ndviSeries: [
        observation('2026-05-26', 0.72, 'seed'),
        observation('2026-05-27', 0.75, 'seed'),
        observation('2026-05-28', 0.73, 'seed'),
        observation('2026-05-29', 0.7, 'seed'),
        observation('2026-05-30', 0.69, 'seed'),
        observation('2026-05-31', 0.67, 'seed'),
        observation('2026-06-01', 0.65, 'seed'),
      ],
    },
    {
      id: 'trial-strip',
      ownerId: 'farmer-demo',
      name: 'Trial Strip',
      crop: 'Mustard',
      areaHa: 9.7,
      source: 'Sentinel-2 + IoT + weather',
      latitude: 28.592,
      longitude: 77.198,
      soilType: 'Sandy loam',
      sowingDate: '2026-04-25',
      irrigationType: 'Sprinkler',
      ndviSeries: [
        observation('2026-05-26', 0.49, 'seed'),
        observation('2026-05-27', 0.51, 'seed'),
        observation('2026-05-28', 0.47, 'seed'),
        observation('2026-05-29', 0.44, 'seed'),
        observation('2026-05-30', 0.4, 'seed'),
        observation('2026-05-31', 0.39, 'seed'),
        observation('2026-06-01', 0.41, 'seed'),
      ],
    },
  ],
  sensorReadings: [
    {
      id: crypto.randomUUID(),
      fieldId: 'north-plot',
      deviceId: 'soil-node-001',
      createdAt: new Date(Date.now() - 1000 * 60 * 24).toISOString(),
      soilMoisture: 28,
      humidity: 55,
      temperature: 32,
      ph: 6.9,
    },
    {
      id: crypto.randomUUID(),
      fieldId: 'east-block',
      deviceId: 'soil-node-002',
      createdAt: new Date(Date.now() - 1000 * 60 * 18).toISOString(),
      soilMoisture: 44,
      humidity: 71,
      temperature: 29.4,
      ph: 6.3,
    },
    {
      id: crypto.randomUUID(),
      fieldId: 'trial-strip',
      deviceId: 'soil-node-003',
      createdAt: new Date(Date.now() - 1000 * 60 * 12).toISOString(),
      soilMoisture: 23,
      humidity: 47,
      temperature: 34.1,
      ph: 7.2,
    },
  ],
  weather: {},
  satelliteScenes: {},
  alerts: [],
  auditLog: [],
  lastRefreshAt: null,
}

let state = structuredClone(defaultState)

function observation(date, ndvi, source, sceneId = null) {
  return { id: crypto.randomUUID(), date, ndvi, source, sceneId }
}

async function loadState() {
  await mkdir(dataDir, { recursive: true })
  db = new DatabaseSync(sqliteFile)
  initializeDatabase()
  const hasFields = db.prepare('SELECT COUNT(*) AS count FROM fields').get().count > 0
  if (!hasFields) {
    state = structuredClone(defaultState)
    saveState()
    return
  }

  state = readStateFromDatabase()
}

function initializeDatabase() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS fields (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      crop TEXT NOT NULL,
      area_ha REAL NOT NULL,
      source TEXT NOT NULL,
      latitude REAL NOT NULL,
      longitude REAL NOT NULL,
      soil_type TEXT NOT NULL,
      sowing_date TEXT NOT NULL,
      irrigation_type TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS ndvi_observations (
      id TEXT PRIMARY KEY,
      field_id TEXT NOT NULL,
      date TEXT NOT NULL,
      ndvi REAL NOT NULL,
      source TEXT NOT NULL,
      scene_id TEXT,
      FOREIGN KEY (field_id) REFERENCES fields(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS sensor_readings (
      id TEXT PRIMARY KEY,
      field_id TEXT NOT NULL,
      device_id TEXT NOT NULL,
      created_at TEXT NOT NULL,
      soil_moisture REAL NOT NULL,
      humidity REAL NOT NULL,
      temperature REAL NOT NULL,
      ph REAL NOT NULL,
      FOREIGN KEY (field_id) REFERENCES fields(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS weather_snapshots (
      field_id TEXT PRIMARY KEY,
      payload TEXT NOT NULL,
      FOREIGN KEY (field_id) REFERENCES fields(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS satellite_scenes (
      field_id TEXT PRIMARY KEY,
      payload TEXT NOT NULL,
      FOREIGN KEY (field_id) REFERENCES fields(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS audit_log (
      id TEXT PRIMARY KEY,
      type TEXT NOT NULL,
      created_at TEXT NOT NULL,
      payload TEXT
    );

    CREATE TABLE IF NOT EXISTS app_state (
      key TEXT PRIMARY KEY,
      value TEXT
    );

    CREATE TABLE IF NOT EXISTS report_snapshots (
      id TEXT PRIMARY KEY,
      field_id TEXT,
      created_by TEXT,
      created_at TEXT NOT NULL,
      summary TEXT NOT NULL,
      fields TEXT NOT NULL,
      alerts TEXT NOT NULL
    );
  `)

  const columns = db.prepare('PRAGMA table_info(fields)').all().map((column) => column.name)
  if (!columns.includes('owner_id')) db.exec('ALTER TABLE fields ADD COLUMN owner_id TEXT')
  if (!columns.includes('boundary')) db.exec('ALTER TABLE fields ADD COLUMN boundary TEXT')
}

function readStateFromDatabase() {
  const fields = db
    .prepare('SELECT * FROM fields ORDER BY name')
    .all()
    .map((row) => ({
      id: row.id,
      name: row.name,
      crop: row.crop,
      areaHa: row.area_ha,
      source: row.source,
      latitude: row.latitude,
      longitude: row.longitude,
      soilType: row.soil_type,
      sowingDate: row.sowing_date,
      irrigationType: row.irrigation_type,
      ownerId: row.owner_id ?? 'farmer-demo',
      boundary: row.boundary ? JSON.parse(row.boundary) : null,
      ndviSeries: db
        .prepare('SELECT * FROM ndvi_observations WHERE field_id = ? ORDER BY date')
        .all(row.id)
        .map((item) => ({
          id: item.id,
          date: item.date,
          ndvi: item.ndvi,
          source: item.source,
          sceneId: item.scene_id,
        })),
    }))

  const sensorReadings = db
    .prepare('SELECT * FROM sensor_readings ORDER BY created_at')
    .all()
    .map((row) => ({
      id: row.id,
      fieldId: row.field_id,
      deviceId: row.device_id,
      createdAt: row.created_at,
      soilMoisture: row.soil_moisture,
      humidity: row.humidity,
      temperature: row.temperature,
      ph: row.ph,
    }))

  const weather = Object.fromEntries(
    db.prepare('SELECT * FROM weather_snapshots').all().map((row) => [row.field_id, JSON.parse(row.payload)]),
  )
  const satelliteScenes = Object.fromEntries(
    db.prepare('SELECT * FROM satellite_scenes').all().map((row) => [row.field_id, JSON.parse(row.payload)]),
  )
  const auditLog = db
    .prepare('SELECT * FROM audit_log ORDER BY created_at DESC LIMIT 100')
    .all()
    .map((row) => ({ id: row.id, type: row.type, createdAt: row.created_at, ...(row.payload ? JSON.parse(row.payload) : {}) }))
  const lastRefreshAt = db.prepare("SELECT value FROM app_state WHERE key = 'lastRefreshAt'").get()?.value ?? null
  const users = db
    .prepare('SELECT * FROM users ORDER BY created_at')
    .all()
    .map((row) => ({
      id: row.id,
      name: row.name,
      email: row.email,
      passwordHash: row.password_hash,
      role: row.role,
      createdAt: row.created_at,
    }))

  return {
    users,
    fields,
    sensorReadings,
    weather,
    satelliteScenes,
    alerts: [],
    auditLog,
    lastRefreshAt,
  }
}

function saveState() {
  db.exec('BEGIN')
  try {
    db.exec(`
      DELETE FROM ndvi_observations;
      DELETE FROM sensor_readings;
      DELETE FROM weather_snapshots;
      DELETE FROM satellite_scenes;
      DELETE FROM audit_log;
      DELETE FROM app_state;
      DELETE FROM report_snapshots;
      DELETE FROM fields;
      DELETE FROM users;
    `)

    const insertField = db.prepare(`
      INSERT INTO fields (id, name, crop, area_ha, source, latitude, longitude, soil_type, sowing_date, irrigation_type, owner_id, boundary)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    const insertUser = db.prepare(`
      INSERT INTO users (id, name, email, password_hash, role, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `)
    const insertNdvi = db.prepare(`
      INSERT INTO ndvi_observations (id, field_id, date, ndvi, source, scene_id)
      VALUES (?, ?, ?, ?, ?, ?)
    `)
    const insertReading = db.prepare(`
      INSERT INTO sensor_readings (id, field_id, device_id, created_at, soil_moisture, humidity, temperature, ph)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `)
    const insertWeather = db.prepare('INSERT INTO weather_snapshots (field_id, payload) VALUES (?, ?)')
    const insertScene = db.prepare('INSERT INTO satellite_scenes (field_id, payload) VALUES (?, ?)')
    const insertAudit = db.prepare('INSERT INTO audit_log (id, type, created_at, payload) VALUES (?, ?, ?, ?)')
    const insertAppState = db.prepare('INSERT INTO app_state (key, value) VALUES (?, ?)')

    for (const user of state.users) {
      insertUser.run(user.id, user.name, user.email, user.passwordHash, user.role, user.createdAt)
    }

    for (const field of state.fields) {
      insertField.run(
        field.id,
        field.name,
        field.crop,
        field.areaHa,
        field.source,
        field.latitude,
        field.longitude,
        field.soilType,
        field.sowingDate,
        field.irrigationType,
        field.ownerId ?? 'farmer-demo',
        JSON.stringify(field.boundary ?? fieldBoundary(field)),
      )
      for (const item of field.ndviSeries) {
        insertNdvi.run(item.id, field.id, item.date, item.ndvi, item.source, item.sceneId ?? null)
      }
    }

    for (const reading of state.sensorReadings) {
      insertReading.run(
        reading.id,
        reading.fieldId,
        reading.deviceId,
        reading.createdAt,
        reading.soilMoisture,
        reading.humidity,
        reading.temperature,
        reading.ph,
      )
    }

    for (const [fieldId, payload] of Object.entries(state.weather)) {
      insertWeather.run(fieldId, JSON.stringify(payload))
    }
    for (const [fieldId, payload] of Object.entries(state.satelliteScenes)) {
      insertScene.run(fieldId, JSON.stringify(payload))
    }
    for (const event of state.auditLog) {
      const { id, type, createdAt, ...payload } = event
      insertAudit.run(id, type, createdAt, JSON.stringify(payload))
    }
    insertAppState.run('lastRefreshAt', state.lastRefreshAt)

    db.exec('COMMIT')
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}

function round(value, places = 2) {
  return Math.round(value * 10 ** places) / 10 ** places
}

function fieldBbox(field) {
  const sideKm = Math.sqrt(field.areaHa * 0.01)
  const latDelta = sideKm / 111 / 2
  const lonScale = Math.max(0.2, Math.cos((field.latitude * Math.PI) / 180))
  const lonDelta = sideKm / (111 * lonScale) / 2
  return [
    round(field.longitude - lonDelta, 6),
    round(field.latitude - latDelta, 6),
    round(field.longitude + lonDelta, 6),
    round(field.latitude + latDelta, 6),
  ]
}

function fieldBoundary(field) {
  if (field.boundary?.geometry?.type === 'Polygon') return field.boundary
  const [west, south, east, north] = fieldBbox(field)
  return {
    type: 'Feature',
    properties: {
      id: field.id,
      name: field.name,
      crop: field.crop,
      areaHa: field.areaHa,
    },
    geometry: {
      type: 'Polygon',
      coordinates: [
        [
          [west, south],
          [east, south],
          [east, north],
          [west, north],
          [west, south],
        ],
      ],
    },
  }
}

function polygonCentroid(boundary) {
  const ring = boundary?.geometry?.coordinates?.[0]
  if (!Array.isArray(ring) || ring.length === 0) return null
  const usable = ring.slice(0, -1)
  const totals = usable.reduce(
    (sum, [longitude, latitude]) => ({
      longitude: sum.longitude + Number(longitude),
      latitude: sum.latitude + Number(latitude),
    }),
    { longitude: 0, latitude: 0 },
  )
  return {
    latitude: totals.latitude / usable.length,
    longitude: totals.longitude / usable.length,
  }
}

function polygonAreaHa(boundary) {
  const ring = boundary?.geometry?.coordinates?.[0]
  if (!Array.isArray(ring) || ring.length < 4) return null
  let area = 0
  for (let index = 0; index < ring.length - 1; index += 1) {
    const [lonA, latA] = ring[index]
    const [lonB, latB] = ring[index + 1]
    const xA = lonA * 111320 * Math.cos((latA * Math.PI) / 180)
    const yA = latA * 110540
    const xB = lonB * 111320 * Math.cos((latB * Math.PI) / 180)
    const yB = latB * 110540
    area += xA * yB - xB * yA
  }
  return round(Math.abs(area) / 2 / 10000, 2)
}

function signUser(user) {
  return jwt.sign({ sub: user.id, email: user.email, role: user.role, name: user.name }, jwtSecret, { expiresIn: '8h' })
}

function publicUser(user) {
  return { id: user.id, name: user.name, email: user.email, role: user.role }
}

function auth(optional = false) {
  return (request, response, next) => {
    const token = request.headers.authorization?.replace(/^Bearer\s+/i, '')
    if (!token) {
      if (optional) return next()
      response.status(401).json({ error: 'Authentication required' })
      return
    }

    try {
      request.user = jwt.verify(token, jwtSecret)
      next()
    } catch {
      response.status(401).json({ error: 'Invalid or expired token' })
    }
  }
}

function canAccessField(user, field) {
  return !user || user.role === 'admin' || field.ownerId === user.sub
}

function visibleFields(user) {
  return state.fields.filter((field) => canAccessField(user, field))
}

function makeFieldId(name) {
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '') || 'field'
  let id = base
  let suffix = 2
  while (state.fields.some((field) => field.id === id)) {
    id = `${base}-${suffix}`
    suffix += 1
  }
  return id
}

async function fetchJson(url, options = {}) {
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 9000)
  try {
    const response = await fetch(url, { ...options, signal: controller.signal })
    if (!response.ok) throw new Error(`${response.status} ${response.statusText}`)
    return await response.json()
  } finally {
    clearTimeout(timeout)
  }
}

async function refreshWeather(field) {
  const url = new URL('https://api.open-meteo.com/v1/forecast')
  url.searchParams.set('latitude', field.latitude)
  url.searchParams.set('longitude', field.longitude)
  url.searchParams.set('current', 'temperature_2m,relative_humidity_2m,precipitation,wind_speed_10m')
  url.searchParams.set('hourly', 'soil_moisture_0_to_1cm,et0_fao_evapotranspiration')
  url.searchParams.set('forecast_days', '1')
  url.searchParams.set('timezone', 'auto')

  const data = await fetchJson(url)
  const current = data.current ?? {}
  const latestSoilMoisture = data.hourly?.soil_moisture_0_to_1cm?.findLast((value) => typeof value === 'number')
  const latestEt0 = data.hourly?.et0_fao_evapotranspiration?.findLast((value) => typeof value === 'number')

  state.weather[field.id] = {
    provider: 'Open-Meteo',
    fetchedAt: new Date().toISOString(),
    temperature: current.temperature_2m ?? null,
    humidity: current.relative_humidity_2m ?? null,
    precipitation: current.precipitation ?? null,
    windSpeed: current.wind_speed_10m ?? null,
    soilMoistureEstimate: latestSoilMoisture == null ? null : round(latestSoilMoisture * 100, 1),
    evapotranspiration: latestEt0 ?? null,
  }
}

async function refreshSatelliteScene(field) {
  const now = new Date()
  const start = new Date(now)
  start.setDate(start.getDate() - 21)
  const body = {
    collections: ['sentinel-2-l2a'],
    bbox: fieldBbox(field),
    datetime: `${start.toISOString()}/${now.toISOString()}`,
    limit: 1,
    sortby: [{ field: 'properties.datetime', direction: 'desc' }],
    query: {
      'eo:cloud_cover': { lte: 60 },
    },
  }

  const data = await fetchJson('https://stac.dataspace.copernicus.eu/v1/search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const feature = data.features?.[0]
  if (!feature) {
    state.satelliteScenes[field.id] = {
      provider: 'Copernicus Data Space STAC',
      fetchedAt: new Date().toISOString(),
      status: 'No recent cloud-filtered Sentinel-2 scene found',
      sceneId: null,
    }
    return
  }

  state.satelliteScenes[field.id] = {
    provider: 'Copernicus Data Space STAC',
    fetchedAt: new Date().toISOString(),
    status: 'Scene found',
    sceneId: feature.id,
    datetime: feature.properties?.datetime ?? null,
    cloudCover: feature.properties?.['eo:cloud_cover'] ?? null,
    platform: feature.properties?.platform ?? 'sentinel-2',
    collection: feature.collection,
  }
}

async function searchEarthSearchScene(field) {
  const now = new Date()
  const start = new Date(now)
  start.setDate(start.getDate() - 30)
  const data = await fetchJson('https://earth-search.aws.element84.com/v1/search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      collections: ['sentinel-2-l2a'],
      bbox: fieldBbox(field),
      datetime: `${start.toISOString()}/${now.toISOString()}`,
      limit: 1,
      sortby: [{ field: 'properties.datetime', direction: 'desc' }],
      query: {
        'eo:cloud_cover': { lte: 55 },
      },
    }),
  })
  return data.features?.[0] ?? null
}

function fieldToProjectedPoint(field) {
  const zone = Math.floor((field.longitude + 180) / 6) + 1
  const hemisphere = field.latitude < 0 ? '+south ' : ''
  const utm = `+proj=utm +zone=${zone} ${hemisphere}+datum=WGS84 +units=m +no_defs`
  return proj4('+proj=longlat +datum=WGS84 +no_defs', utm, [field.longitude, field.latitude])
}

async function readBandWindow(url, field) {
  const tiff = await fromUrl(url)
  const image = await tiff.getImage()
  const [originX, originY] = image.getOrigin()
  const [resolutionX, resolutionY] = image.getResolution()
  const [x, y] = fieldToProjectedPoint(field)
  const centerX = Math.round((x - originX) / resolutionX)
  const centerY = Math.round((y - originY) / resolutionY)
  const size = 32
  const width = image.getWidth()
  const height = image.getHeight()
  const left = Math.max(0, centerX - size / 2)
  const top = Math.max(0, centerY - size / 2)
  const right = Math.min(width, centerX + size / 2)
  const bottom = Math.min(height, centerY + size / 2)

  if (right <= left || bottom <= top) {
    throw new Error('Field center is outside the Sentinel-2 raster bounds')
  }

  return image.readRasters({
    window: [left, top, right, bottom],
    interleave: true,
    pool: null,
  })
}

async function computeActualNdvi(field) {
  const scene = await searchEarthSearchScene(field)
  const redUrl = scene?.assets?.red?.href
  const nirUrl = scene?.assets?.nir?.href
  if (!scene || !redUrl || !nirUrl) return null

  const [redBand, nirBand] = await Promise.all([readBandWindow(redUrl, field), readBandWindow(nirUrl, field)])
  let sum = 0
  let count = 0
  const length = Math.min(redBand.length, nirBand.length)
  for (let index = 0; index < length; index += 1) {
    const red = redBand[index]
    const nir = nirBand[index]
    const denominator = nir + red
    if (red <= 0 || nir <= 0 || denominator === 0) continue
    const ndvi = (nir - red) / denominator
    if (Number.isFinite(ndvi) && ndvi >= -1 && ndvi <= 1) {
      sum += ndvi
      count += 1
    }
  }

  if (count === 0) return null
  return {
    ndvi: round(Math.max(0, Math.min(0.95, sum / count))),
    sceneId: scene.id,
    provider: 'Element84 Earth Search Sentinel-2 COG',
    capturedAt: scene.properties?.datetime ?? null,
    cloudCover: scene.properties?.['eo:cloud_cover'] ?? null,
  }
}

function latestSensor(field) {
  return [...state.sensorReadings].reverse().find((reading) => reading.fieldId === field.id)
}

function fallbackSensor(field) {
  return {
    id: `fallback-${field.id}`,
    fieldId: field.id,
    deviceId: 'fallback',
    createdAt: new Date().toISOString(),
    soilMoisture: state.weather[field.id]?.soilMoistureEstimate ?? 32,
    humidity: state.weather[field.id]?.humidity ?? 58,
    temperature: state.weather[field.id]?.temperature ?? 31,
    ph: 6.8,
  }
}

function estimateNdvi(field) {
  const sensor = latestSensor(field) ?? fallbackSensor(field)
  const weather = state.weather[field.id] ?? {}
  const scene = state.satelliteScenes[field.id] ?? {}
  const lastNdvi = field.ndviSeries.at(-1)?.ndvi ?? 0.55
  const moistureEffect = (sensor.soilMoisture - 35) / 500
  const heatEffect = Math.max(0, sensor.temperature - 31) / -600
  const cloudPenalty = scene.cloudCover == null ? 0 : Math.min(0.035, scene.cloudCover / 1800)
  const rainBoost = Math.min(0.025, (weather.precipitation ?? 0) / 80)
  const seasonalWave = Math.sin(Date.now() / 86400000 + field.latitude) * 0.012
  return round(Math.max(0.22, Math.min(0.9, lastNdvi + moistureEffect + heatEffect + rainBoost + seasonalWave - cloudPenalty)))
}

async function refreshExternalData() {
  const results = []
  for (const field of state.fields) {
    const fieldResult = { fieldId: field.id, weather: 'skipped', satellite: 'skipped', ndvi: 'skipped' }
    try {
      await refreshWeather(field)
      fieldResult.weather = 'ok'
    } catch (error) {
      fieldResult.weather = error instanceof Error ? error.message : 'failed'
    }

    try {
      await refreshSatelliteScene(field)
      fieldResult.satellite = 'ok'
    } catch (error) {
      fieldResult.satellite = error instanceof Error ? error.message : 'failed'
    }

    const scene = state.satelliteScenes[field.id]
    const today = new Date().toISOString().slice(0, 10)
    let ndvi = estimateNdvi(field)
    let ndviSource = scene?.sceneId ? 'copernicus-stac-estimate' : 'sensor-weather-estimate'
    let sceneId = scene?.sceneId ?? null
    try {
      const actualNdvi = await computeActualNdvi(field)
      if (actualNdvi) {
        ndvi = actualNdvi.ndvi
        ndviSource = 'sentinel-2-cog-ndvi'
        sceneId = actualNdvi.sceneId
        fieldResult.ndvi = `ok (${actualNdvi.provider})`
        state.satelliteScenes[field.id] = {
          ...(state.satelliteScenes[field.id] ?? {}),
          ndviProvider: actualNdvi.provider,
          ndviSceneId: actualNdvi.sceneId,
          ndviCapturedAt: actualNdvi.capturedAt,
          ndviCloudCover: actualNdvi.cloudCover,
        }
      }
    } catch (error) {
      fieldResult.ndvi = error instanceof Error ? error.message : 'failed'
    }
    field.ndviSeries = [
      ...field.ndviSeries.filter((item) => item.date !== today),
      observation(today, ndvi, ndviSource, sceneId),
    ].slice(-14)
    results.push(fieldResult)
  }

  state.lastRefreshAt = new Date().toISOString()
  state.auditLog = [
    { id: crypto.randomUUID(), type: 'refresh', createdAt: state.lastRefreshAt, results },
    ...state.auditLog,
  ].slice(0, 100)
  await saveState()
  return results
}

function analyzeField(field) {
  const sensor = latestSensor(field) ?? fallbackSensor(field)
  const weather = state.weather[field.id] ?? null
  const satellite = state.satelliteScenes[field.id] ?? null
  const latestNdvi = field.ndviSeries.at(-1)?.ndvi ?? 0
  const previousNdvi = field.ndviSeries.at(-2)?.ndvi ?? latestNdvi
  const ndviDrop = Math.max(0, previousNdvi - latestNdvi)
  const moistureStress = Math.max(0, 35 - sensor.soilMoisture) / 35
  const heatStress = Math.max(0, sensor.temperature - 30) / 15
  const humidityRisk = Math.max(0, sensor.humidity - 65) / 35
  const spectralStress = Math.max(0, 0.62 - latestNdvi) / 0.62
  const cloudUncertainty = satellite?.cloudCover == null ? 5 : Math.min(15, satellite.cloudCover / 4)
  const riskScore = Math.min(
    100,
    round(spectralStress * 42 + moistureStress * 25 + heatStress * 18 + humidityRisk * 15 + ndviDrop * 80 + cloudUncertainty),
  )
  const healthScore = Math.max(0, round(latestNdvi * 100 - riskScore * 0.35, 1))
  const status = riskScore > 58 ? 'Critical' : riskScore > 34 ? 'Watch' : 'Healthy'
  const recommendation =
    status === 'Critical'
      ? 'Dispatch a field technician, validate pest or water stress, and prioritize irrigation zones.'
      : status === 'Watch'
        ? 'Increase scouting frequency and compare next satellite pass with ground sensor readings.'
        : 'Continue normal irrigation, scouting, and automated monitoring schedule.'

  return {
    ...field,
    centroid: `${field.latitude.toFixed(3)}N, ${field.longitude.toFixed(3)}E`,
    boundary: fieldBoundary(field),
    latestNdvi,
    sensor,
    weather,
    satellite,
    healthScore,
    riskScore,
    status,
    recommendation,
    trend: field.ndviSeries.map((item) => ({
      day: new Date(item.date).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
      ndvi: item.ndvi,
      source: item.source,
    })),
    zones: Array.from({ length: 48 }, (_, index) => {
      const wave = Math.sin(index * 1.7 + field.areaHa) * 0.18
      const edgeStress = index % 8 === 0 || index > 39 ? 0.12 : 0
      const value = Math.max(0.2, Math.min(0.91, latestNdvi + wave - edgeStress))
      return { id: `${field.id}-zone-${index}`, value: round(value), risk: Math.round((1 - value) * 100) }
    }),
  }
}

function buildAnalysis(user = null) {
  const baseFields = visibleFields(user)
  const analyzed = baseFields.map(analyzeField)
  if (analyzed.length === 0) {
    return {
      generatedAt: new Date().toISOString(),
      lastRefreshAt: state.lastRefreshAt,
      realtime: true,
      summary: { avgHealth: 0, avgRisk: 0, criticalCount: 0, fieldsMonitored: 0, hectares: 0 },
      pipeline: [],
      fields: [],
      alerts: [],
      auditLog: state.auditLog.slice(0, 8),
    }
  }
  const avgHealth = Math.round(analyzed.reduce((sum, field) => sum + field.healthScore, 0) / analyzed.length)
  const avgRisk = Math.round(analyzed.reduce((sum, field) => sum + field.riskScore, 0) / analyzed.length)
  const alerts = analyzed
    .filter((field) => field.status !== 'Healthy')
    .map((field) => ({
      id: `alert-${field.id}`,
      fieldId: field.id,
      title: `${field.status} risk in ${field.name}`,
      message: field.recommendation,
      priority: field.status === 'Critical' ? 'High' : 'Medium',
      createdAt: new Date().toISOString(),
    }))

  state.alerts = alerts

  return {
    generatedAt: new Date().toISOString(),
    lastRefreshAt: state.lastRefreshAt,
    realtime: true,
    summary: {
      avgHealth,
      avgRisk,
      criticalCount: analyzed.filter((field) => field.status === 'Critical').length,
      fieldsMonitored: analyzed.length,
      hectares: round(baseFields.reduce((sum, field) => sum + field.areaHa, 0), 1),
    },
    pipeline: [
      { name: 'Field registry', detail: `${state.fields.length} geotagged fields stored locally`, state: 'Online' },
      { name: 'Weather ingest', detail: 'Live Open-Meteo weather and soil estimates', state: 'Online' },
      { name: 'Satellite catalog', detail: 'Copernicus Sentinel-2 scene lookup by field boundary', state: 'Online' },
      { name: 'NDVI processor', detail: 'Samples public Sentinel-2 red and NIR COG bands when available', state: 'Online' },
      { name: 'Sensor fusion', detail: `${state.sensorReadings.length} persisted IoT readings`, state: 'Online' },
      { name: 'Risk engine', detail: 'NDVI trend, heat, humidity, moisture, and cloud uncertainty model', state: 'Online' },
      { name: 'Realtime alerts', detail: 'Socket.IO broadcasts dashboard updates', state: 'Online' },
    ],
    fields: analyzed,
    alerts,
    auditLog: state.auditLog.slice(0, 8),
  }
}

async function broadcastAnalysis() {
  const analysis = buildAnalysis()
  saveState()
  io.emit('analysis:update', analysis)
  return analysis
}

app.get('/api/health', (_request, response) => {
  response.json({
    ok: true,
    service: 'crop-monitoring-api',
    realtime: true,
    lastRefreshAt: state.lastRefreshAt,
  })
})

app.post('/api/auth/register', async (request, response) => {
  const parsed = registerSchema.safeParse(request.body)
  if (!parsed.success) {
    response.status(400).json({ error: 'Invalid registration payload', issues: parsed.error.flatten() })
    return
  }
  if (state.users.some((user) => user.email.toLowerCase() === parsed.data.email.toLowerCase())) {
    response.status(409).json({ error: 'Email already registered' })
    return
  }
  const user = {
    id: crypto.randomUUID(),
    name: parsed.data.name,
    email: parsed.data.email.toLowerCase(),
    passwordHash: await bcrypt.hash(parsed.data.password, 10),
    role: parsed.data.role,
    createdAt: new Date().toISOString(),
  }
  state.users.push(user)
  saveState()
  response.status(201).json({ token: signUser(user), user: publicUser(user) })
})

app.post('/api/auth/login', async (request, response) => {
  const parsed = loginSchema.safeParse(request.body)
  if (!parsed.success) {
    response.status(400).json({ error: 'Invalid login payload', issues: parsed.error.flatten() })
    return
  }
  const user = state.users.find((item) => item.email.toLowerCase() === parsed.data.email.toLowerCase())
  if (!user || !(await bcrypt.compare(parsed.data.password, user.passwordHash))) {
    response.status(401).json({ error: 'Invalid email or password' })
    return
  }
  response.json({ token: signUser(user), user: publicUser(user) })
})

app.get('/api/auth/me', auth(), (request, response) => {
  const user = state.users.find((item) => item.id === request.user.sub)
  response.json({ user: user ? publicUser(user) : null })
})

app.get('/api/analysis', auth(true), (request, response) => {
  response.json(buildAnalysis(request.user ?? null))
})

app.get('/api/fields', auth(true), (request, response) => {
  response.json(visibleFields(request.user ?? null))
})

app.post('/api/fields', auth(true), async (request, response) => {
  const parsed = fieldSchema.safeParse(request.body)
  if (!parsed.success) {
    response.status(400).json({ error: 'Invalid field payload', issues: parsed.error.flatten() })
    return
  }

  const centroid = polygonCentroid(parsed.data.boundary)
  const areaFromBoundary = polygonAreaHa(parsed.data.boundary)
  const field = {
    id: makeFieldId(parsed.data.name),
    source: 'Sentinel-2 + IoT + weather',
    ndviSeries: [observation(new Date().toISOString().slice(0, 10), 0.52, 'field-created')],
    ...parsed.data,
    latitude: centroid?.latitude ?? parsed.data.latitude,
    longitude: centroid?.longitude ?? parsed.data.longitude,
    areaHa: areaFromBoundary ?? parsed.data.areaHa,
    boundary: parsed.data.boundary ?? null,
    ownerId: request.user?.role === 'admin' ? 'farmer-demo' : (request.user?.sub ?? 'farmer-demo'),
  }

  state.fields.push(field)
  const analysis = await broadcastAnalysis()
  response.status(201).json({ field, analysis })
})

app.put('/api/fields/:fieldId/boundary', auth(true), async (request, response) => {
  const field = state.fields.find((item) => item.id === request.params.fieldId)
  if (!field) {
    response.status(404).json({ error: 'Field not found' })
    return
  }
  if (!canAccessField(request.user, field)) {
    response.status(403).json({ error: 'You do not have access to this field' })
    return
  }
  const boundary = request.body?.boundary
  if (boundary?.type !== 'Feature' || boundary.geometry?.type !== 'Polygon') {
    response.status(400).json({ error: 'Boundary must be a GeoJSON Polygon Feature' })
    return
  }
  const centroid = polygonCentroid(boundary)
  const areaHa = polygonAreaHa(boundary)
  field.boundary = boundary
  if (centroid) {
    field.latitude = centroid.latitude
    field.longitude = centroid.longitude
  }
  if (areaHa) field.areaHa = areaHa
  const analysis = await broadcastAnalysis()
  response.json({ field, analysis })
})

app.post('/api/sensor-readings', async (request, response) => {
  const parsed = readingSchema.safeParse(request.body)
  if (!parsed.success) {
    response.status(400).json({ error: 'Invalid sensor payload', issues: parsed.error.flatten() })
    return
  }

  const field = state.fields.find((item) => item.id === parsed.data.fieldId)
  if (!field) {
    response.status(404).json({ error: 'Field not found' })
    return
  }

  const reading = {
    id: crypto.randomUUID(),
    createdAt: new Date().toISOString(),
    ...parsed.data,
  }

  state.sensorReadings.push(reading)
  state.sensorReadings = state.sensorReadings.slice(-1000)
  const today = new Date().toISOString().slice(0, 10)
  field.ndviSeries = [
    ...field.ndviSeries.filter((item) => item.date !== today),
    observation(today, estimateNdvi(field), 'iot-fusion'),
  ].slice(-14)

  const analysis = await broadcastAnalysis()
  response.status(201).json({ reading, analysis })
})

app.post('/api/run-analysis', async (_request, response) => {
  const refresh = await refreshExternalData()
  const analysis = await broadcastAnalysis()
  response.json({ refresh, analysis })
})

app.post('/api/ndvi/:fieldId', async (request, response) => {
  const field = state.fields.find((item) => item.id === request.params.fieldId)
  if (!field) {
    response.status(404).json({ error: 'Field not found' })
    return
  }

  let actualNdvi
  try {
    actualNdvi = await computeActualNdvi(field)
  } catch (error) {
    response.status(502).json({ error: error instanceof Error ? error.message : 'NDVI processing failed' })
    return
  }
  if (!actualNdvi) {
    response.status(404).json({ error: 'No public Sentinel-2 COG scene with red/NIR assets found for this field' })
    return
  }

  const today = new Date().toISOString().slice(0, 10)
  field.ndviSeries = [
    ...field.ndviSeries.filter((item) => item.date !== today),
    observation(today, actualNdvi.ndvi, 'sentinel-2-cog-ndvi', actualNdvi.sceneId),
  ].slice(-14)
  state.satelliteScenes[field.id] = {
    ...(state.satelliteScenes[field.id] ?? {}),
    ndviProvider: actualNdvi.provider,
    ndviSceneId: actualNdvi.sceneId,
    ndviCapturedAt: actualNdvi.capturedAt,
    ndviCloudCover: actualNdvi.cloudCover,
  }

  const analysis = await broadcastAnalysis()
  response.json({ ndvi: actualNdvi, analysis })
})

app.get('/api/satellite-scenes/:fieldId', (request, response) => {
  response.json(state.satelliteScenes[request.params.fieldId] ?? null)
})

app.get('/api/weather/:fieldId', (request, response) => {
  response.json(state.weather[request.params.fieldId] ?? null)
})

io.on('connection', (socket) => {
  socket.emit('analysis:update', buildAnalysis())
})

await loadState()

httpServer.listen(port, () => {
  console.log(`Crop monitoring API running on http://localhost:${port}`)
})

setInterval(async () => {
  try {
    await refreshExternalData()
    await broadcastAnalysis()
  } catch (error) {
    console.error('Scheduled refresh failed', error)
  }
}, 1000 * 60 * 10)
