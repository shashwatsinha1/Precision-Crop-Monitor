CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  email TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin', 'farmer')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS fields (
  id TEXT PRIMARY KEY,
  owner_id UUID REFERENCES users(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  crop TEXT NOT NULL,
  area_ha NUMERIC NOT NULL,
  source TEXT NOT NULL,
  latitude NUMERIC NOT NULL,
  longitude NUMERIC NOT NULL,
  soil_type TEXT NOT NULL,
  sowing_date DATE NOT NULL,
  irrigation_type TEXT NOT NULL,
  boundary GEOMETRY(POLYGON, 4326) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS fields_boundary_gix ON fields USING GIST (boundary);

CREATE TABLE IF NOT EXISTS ndvi_observations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  field_id TEXT NOT NULL REFERENCES fields(id) ON DELETE CASCADE,
  date DATE NOT NULL,
  ndvi NUMERIC NOT NULL,
  source TEXT NOT NULL,
  scene_id TEXT
);

CREATE TABLE IF NOT EXISTS sensor_readings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  field_id TEXT NOT NULL REFERENCES fields(id) ON DELETE CASCADE,
  device_id TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  soil_moisture NUMERIC NOT NULL,
  humidity NUMERIC NOT NULL,
  temperature NUMERIC NOT NULL,
  ph NUMERIC NOT NULL
);

CREATE TABLE IF NOT EXISTS weather_snapshots (
  field_id TEXT PRIMARY KEY REFERENCES fields(id) ON DELETE CASCADE,
  payload JSONB NOT NULL
);

CREATE TABLE IF NOT EXISTS satellite_scenes (
  field_id TEXT PRIMARY KEY REFERENCES fields(id) ON DELETE CASCADE,
  payload JSONB NOT NULL
);

CREATE TABLE IF NOT EXISTS report_snapshots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  field_id TEXT REFERENCES fields(id) ON DELETE SET NULL,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  summary JSONB NOT NULL,
  fields JSONB NOT NULL,
  alerts JSONB NOT NULL
);

