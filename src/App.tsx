import { useEffect, useMemo, useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Bell,
  ClipboardList,
  Droplets,
  FileText,
  Leaf,
  Loader2,
  Map,
  Plus,
  Radar,
  RefreshCw,
  Satellite,
  Send,
  Sprout,
  ThermometerSun,
  Wifi,
  WifiOff,
} from 'lucide-react'
import { io } from 'socket.io-client'
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import './App.css'

type FieldStatus = 'Healthy' | 'Watch' | 'Critical'

type Field = {
  id: string
  name: string
  crop: string
  areaHa: number
  source: string
  latitude?: number
  longitude?: number
  soilType?: string
  sowingDate?: string
  irrigationType?: string
  centroid: string
  latestNdvi: number
  healthScore: number
  riskScore: number
  status: FieldStatus
  recommendation: string
  sensor: {
    id: string
    deviceId: string
    createdAt: string
    soilMoisture: number
    humidity: number
    temperature: number
    ph: number
  }
  weather: {
    provider: string
    fetchedAt: string
    temperature: number | null
    humidity: number | null
    precipitation: number | null
    windSpeed: number | null
    soilMoistureEstimate: number | null
    evapotranspiration: number | null
  } | null
  satellite: {
    provider: string
    fetchedAt: string
    status: string
    sceneId: string | null
    datetime?: string | null
    cloudCover?: number | null
    platform?: string | null
    collection?: string | null
  } | null
  boundary?: {
    type: 'Feature'
    properties: Record<string, string | number>
    geometry: {
      type: 'Polygon'
      coordinates: number[][][]
    }
  }
  trend: Array<{ day: string; ndvi: number }>
  zones: Array<{ id: string; value: number; risk: number }>
}

type Analysis = {
  generatedAt: string
  lastRefreshAt: string | null
  realtime: boolean
  summary: {
    avgHealth: number
    avgRisk: number
    criticalCount: number
    fieldsMonitored: number
    hectares: number
  }
  pipeline: Array<{ name: string; detail: string; state: string }>
  fields: Field[]
  alerts: Array<{ id: string; title: string; message: string; priority: string }>
  auditLog?: Array<{ id: string; type: string; createdAt: string }>
}

const statusClass: Record<FieldStatus, string> = {
  Healthy: 'status-healthy',
  Watch: 'status-watch',
  Critical: 'status-critical',
}

const statusTone: Record<FieldStatus, string> = {
  Healthy: 'Healthy',
  Watch: 'Watch',
  Critical: 'Critical',
}

function zoneColor(value: number) {
  if (value >= 0.68) return '#4f8f37'
  if (value >= 0.52) return '#b6a747'
  if (value >= 0.42) return '#d77c35'
  return '#b8463a'
}

function App() {
  const [analysis, setAnalysis] = useState<Analysis | null>(null)
  const [selectedFieldId, setSelectedFieldId] = useState('north-plot')
  const [loading, setLoading] = useState(true)
  const [submitting, setSubmitting] = useState(false)
  const [showFieldForm, setShowFieldForm] = useState(false)
  const [connected, setConnected] = useState(false)
  const [error, setError] = useState('')
  const [form, setForm] = useState({
    soilMoisture: '29',
    humidity: '61',
    temperature: '32',
    ph: '6.7',
  })
  const [fieldForm, setFieldForm] = useState({
    name: '',
    crop: '',
    areaHa: '',
    latitude: '',
    longitude: '',
    soilType: 'Loam',
    sowingDate: new Date().toISOString().slice(0, 10),
    irrigationType: 'Drip',
  })

  async function loadAnalysis() {
    setError('')
    const response = await fetch('/api/analysis')
    if (!response.ok) throw new Error('Unable to load crop analysis')
    const data = (await response.json()) as Analysis
    setAnalysis(data)
    setSelectedFieldId((current) => data.fields.find((field) => field.id === current)?.id ?? data.fields[0].id)
  }

  useEffect(() => {
    loadAnalysis()
      .catch((reason: Error) => setError(reason.message))
      .finally(() => setLoading(false))
  }, [])

  useEffect(() => {
    const socket = io('/', { path: '/socket.io' })
    socket.on('connect', () => setConnected(true))
    socket.on('disconnect', () => setConnected(false))
    socket.on('analysis:update', (nextAnalysis: Analysis) => {
      setAnalysis(nextAnalysis)
      setLoading(false)
    })

    return () => {
      socket.disconnect()
    }
  }, [])

  const selectedField = useMemo(() => {
    return analysis?.fields.find((field) => field.id === selectedFieldId) ?? analysis?.fields[0] ?? null
  }, [analysis, selectedFieldId])

  async function runAnalysis() {
    setSubmitting(true)
    setError('')
    try {
      const response = await fetch('/api/run-analysis', { method: 'POST' })
      if (!response.ok) throw new Error('Analysis run failed')
      const payload = (await response.json()) as { analysis: Analysis }
      setAnalysis(payload.analysis)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Analysis run failed')
    } finally {
      setSubmitting(false)
    }
  }

  async function submitSensorReading(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!selectedField) return
    setSubmitting(true)
    setError('')

    try {
      const response = await fetch('/api/sensor-readings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fieldId: selectedField.id, ...form }),
      })
      if (!response.ok) throw new Error('Sensor reading rejected')
      const payload = (await response.json()) as { analysis: Analysis }
      setAnalysis(payload.analysis)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Sensor reading rejected')
    } finally {
      setSubmitting(false)
    }
  }

  async function submitField(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSubmitting(true)
    setError('')

    try {
      const response = await fetch('/api/fields', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(fieldForm),
      })
      const payload = (await response.json()) as { field?: Field; analysis?: Analysis; error?: string }
      if (!response.ok || !payload.analysis || !payload.field) {
        throw new Error(payload.error || 'Field registration failed')
      }

      setAnalysis(payload.analysis)
      setSelectedFieldId(payload.field.id)
      setShowFieldForm(false)
      setFieldForm({
        name: '',
        crop: '',
        areaHa: '',
        latitude: '',
        longitude: '',
        soilType: 'Loam',
        sowingDate: new Date().toISOString().slice(0, 10),
        irrigationType: 'Drip',
      })
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Field registration failed')
    } finally {
      setSubmitting(false)
    }
  }

  function printReport() {
    window.print()
  }

  if (loading) {
    return (
      <main className="loading-screen">
        <Loader2 className="spin" size={34} />
        <span>Loading crop intelligence system</span>
      </main>
    )
  }

  if (!analysis || !selectedField) {
    return (
      <main className="loading-screen">
        <AlertTriangle size={34} />
        <span>{error || 'No field data available'}</span>
      </main>
    )
  }

  const riskChartData = analysis.fields.map((field) => ({
    name: field.name.replace(' ', '\n'),
    risk: field.riskScore,
    health: field.healthScore,
  }))
  const auditLog = analysis.auditLog ?? []

  return (
    <main className="app-shell">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark">
            <Sprout size={23} />
          </span>
          <div>
            <strong>Precision Crop Monitor</strong>
            <small>Realtime field intelligence and alert console</small>
          </div>
        </div>
        <div className="topbar-actions">
          <span className={`connection-pill ${connected ? 'online' : 'offline'}`}>
            {connected ? <Wifi size={16} /> : <WifiOff size={16} />}
            {connected ? 'Live' : 'Offline'}
          </span>
          <button className="icon-button" type="button" onClick={runAnalysis} disabled={submitting} title="Run analysis">
            {submitting ? <Loader2 className="spin" size={18} /> : <RefreshCw size={18} />}
            <span>Analyze</span>
          </button>
          <button className="icon-button secondary" type="button" onClick={printReport} title="Print report">
            <FileText size={18} />
            <span>Report</span>
          </button>
        </div>
      </header>

      <section className="hero-panel">
        <div className="hero-copy">
          <span className="eyebrow">
            <Satellite size={16} /> Satellite + IoT fusion
          </span>
          <h1>Crop stress detection with field-ready recommendations</h1>
          <p>
            Ingest multispectral imagery and sensor readings, calculate vegetation indices, score crop risk, and route
            alerts to agronomists, field technicians, farmers, and researchers with realtime websocket updates.
          </p>
        </div>
        <div className="summary-grid" aria-label="Monitoring summary">
          <Metric label="Avg health" value={`${analysis.summary.avgHealth}%`} icon={<Leaf size={19} />} />
          <Metric label="Avg risk" value={`${analysis.summary.avgRisk}%`} icon={<Radar size={19} />} />
          <Metric label="Fields" value={analysis.summary.fieldsMonitored.toString()} icon={<Map size={19} />} />
          <Metric label="Hectares" value={analysis.summary.hectares.toFixed(1)} icon={<Activity size={19} />} />
        </div>
      </section>

      {error && <p className="error-banner">{error}</p>}

      <section className="workspace">
        <aside className="field-list" aria-label="Fields">
          <div className="section-heading">
            <h2>Fields</h2>
            <span>{new Date(analysis.generatedAt).toLocaleTimeString()}</span>
          </div>
          {analysis.fields.map((field) => (
            <button
              className={`field-row ${selectedField.id === field.id ? 'selected' : ''}`}
              type="button"
              key={field.id}
              onClick={() => setSelectedFieldId(field.id)}
            >
              <span>
                <strong>{field.name}</strong>
                <small>
                  {field.crop} / {field.areaHa} ha
                </small>
              </span>
              <span className={`status-pill ${statusClass[field.status]}`}>{statusTone[field.status]}</span>
            </button>
          ))}

          <button className="add-field-button" type="button" onClick={() => setShowFieldForm((value) => !value)}>
            <Plus size={17} />
            <span>{showFieldForm ? 'Close registry' : 'Register field'}</span>
          </button>

          {showFieldForm && (
            <form className="field-form" onSubmit={submitField}>
              <label>
                Field name
                <input
                  value={fieldForm.name}
                  onChange={(event) => setFieldForm({ ...fieldForm, name: event.target.value })}
                  required
                  placeholder="South Orchard"
                />
              </label>
              <label>
                Crop
                <input
                  value={fieldForm.crop}
                  onChange={(event) => setFieldForm({ ...fieldForm, crop: event.target.value })}
                  required
                  placeholder="Maize"
                />
              </label>
              <label>
                Area (ha)
                <input
                  value={fieldForm.areaHa}
                  onChange={(event) => setFieldForm({ ...fieldForm, areaHa: event.target.value })}
                  type="number"
                  min="0.1"
                  step="0.1"
                  required
                />
              </label>
              <label>
                Latitude
                <input
                  value={fieldForm.latitude}
                  onChange={(event) => setFieldForm({ ...fieldForm, latitude: event.target.value })}
                  type="number"
                  min="-90"
                  max="90"
                  step="0.000001"
                  required
                />
              </label>
              <label>
                Longitude
                <input
                  value={fieldForm.longitude}
                  onChange={(event) => setFieldForm({ ...fieldForm, longitude: event.target.value })}
                  type="number"
                  min="-180"
                  max="180"
                  step="0.000001"
                  required
                />
              </label>
              <label>
                Soil type
                <input
                  value={fieldForm.soilType}
                  onChange={(event) => setFieldForm({ ...fieldForm, soilType: event.target.value })}
                />
              </label>
              <label>
                Sowing date
                <input
                  value={fieldForm.sowingDate}
                  onChange={(event) => setFieldForm({ ...fieldForm, sowingDate: event.target.value })}
                  type="date"
                />
              </label>
              <label>
                Irrigation
                <input
                  value={fieldForm.irrigationType}
                  onChange={(event) => setFieldForm({ ...fieldForm, irrigationType: event.target.value })}
                />
              </label>
              <button className="submit-button compact-submit" type="submit" disabled={submitting}>
                {submitting ? <Loader2 className="spin" size={17} /> : <Send size={17} />}
                <span>Save field</span>
              </button>
            </form>
          )}

          <div className="pipeline">
            <div className="section-heading">
              <h2>Pipeline</h2>
            </div>
            {analysis.pipeline.map((step) => (
              <div className="pipeline-step" key={step.name}>
                <span className="step-dot" />
                <div>
                  <strong>{step.name}</strong>
                  <small>{step.detail}</small>
                </div>
              </div>
            ))}
          </div>
        </aside>

        <section className="dashboard">
          <div className="field-header">
            <div>
              <span className="eyebrow compact">
                <BarChart3 size={15} /> {selectedField.source}
              </span>
              <h2>{selectedField.name}</h2>
              <p>
                {selectedField.crop} / {selectedField.centroid} / NDVI {selectedField.latestNdvi.toFixed(2)}
              </p>
            </div>
            <span className={`status-pill large ${statusClass[selectedField.status]}`}>{selectedField.status}</span>
          </div>

          <div className="insight-grid">
            <Metric label="Health score" value={`${selectedField.healthScore}%`} icon={<Leaf size={19} />} />
            <Metric label="Risk score" value={`${selectedField.riskScore}%`} icon={<AlertTriangle size={19} />} />
            <Metric label="Soil moisture" value={`${selectedField.sensor.soilMoisture}%`} icon={<Droplets size={19} />} />
            <Metric
              label="Temperature"
              value={`${selectedField.sensor.temperature}C`}
              icon={<ThermometerSun size={19} />}
            />
          </div>

          <div className="source-grid">
            <section className="source-panel">
              <strong>Weather</strong>
              <span>{selectedField.weather?.provider ?? 'Waiting for provider'}</span>
              <p>
                Rain {selectedField.weather?.precipitation ?? 0} mm / Wind {selectedField.weather?.windSpeed ?? 'n/a'} km/h
              </p>
            </section>
            <section className="source-panel">
              <strong>Satellite</strong>
              <span>{selectedField.satellite?.provider ?? 'Waiting for provider'}</span>
              <p>
                {selectedField.satellite?.sceneId
                  ? `Scene ${selectedField.satellite.sceneId.slice(0, 34)}`
                  : (selectedField.satellite?.status ?? 'No scene loaded yet')}
              </p>
            </section>
            <section className="source-panel">
              <strong>IoT Device</strong>
              <span>{selectedField.sensor.deviceId}</span>
              <p>Last reading {new Date(selectedField.sensor.createdAt).toLocaleString()}</p>
            </section>
            <section className="source-panel">
              <strong>Field Plan</strong>
              <span>{selectedField.soilType ?? 'Soil type pending'}</span>
              <p>
                {selectedField.irrigationType ?? 'Irrigation pending'} / Sown {selectedField.sowingDate ?? 'not recorded'}
              </p>
            </section>
          </div>

          <section className="recommendation-panel">
            <ClipboardList size={22} />
            <div>
              <strong>Recommended field action</strong>
              <p>{selectedField.recommendation}</p>
            </div>
          </section>

          <div className="main-grid">
            <section className="panel map-tile-panel">
              <div className="section-heading">
                <h2>Field Boundary Map</h2>
                <span>OpenStreetMap + stored GPS boundary</span>
              </div>
              <FieldMap fields={analysis.fields} selectedFieldId={selectedField.id} />
            </section>

            <section className="panel map-panel">
              <div className="section-heading">
                <h2>Health Map</h2>
                <span>NDVI zone model</span>
              </div>
              <div className="health-map">
                {selectedField.zones.map((zone) => (
                  <span
                    key={zone.id}
                    title={`NDVI ${zone.value}, risk ${zone.risk}%`}
                    style={{ backgroundColor: zoneColor(zone.value) }}
                  />
                ))}
              </div>
              <div className="legend">
                <span><i className="good" /> Vigorous</span>
                <span><i className="mid" /> Watch</span>
                <span><i className="bad" /> Stress</span>
              </div>
            </section>

            <section className="panel">
              <div className="section-heading">
                <h2>Vegetation Trend</h2>
                <span>Last 7 captures</span>
              </div>
              <ResponsiveContainer width="100%" height={230}>
                <AreaChart data={selectedField.trend}>
                  <defs>
                    <linearGradient id="ndviFill" x1="0" x2="0" y1="0" y2="1">
                      <stop offset="0%" stopColor="#4f8f37" stopOpacity={0.55} />
                      <stop offset="100%" stopColor="#4f8f37" stopOpacity={0.06} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid stroke="#dfe3db" strokeDasharray="3 3" />
                  <XAxis dataKey="day" />
                  <YAxis domain={[0.2, 0.9]} />
                  <Tooltip />
                  <Area type="monotone" dataKey="ndvi" stroke="#3d7d31" fill="url(#ndviFill)" strokeWidth={3} />
                </AreaChart>
              </ResponsiveContainer>
            </section>
          </div>

          <div className="main-grid">
            <section className="panel">
              <div className="section-heading">
                <h2>Field Comparison</h2>
                <span>Risk vs health</span>
              </div>
              <ResponsiveContainer width="100%" height={250}>
                <BarChart data={riskChartData}>
                  <CartesianGrid stroke="#dfe3db" strokeDasharray="3 3" />
                  <XAxis dataKey="name" />
                  <YAxis />
                  <Tooltip />
                  <Bar dataKey="health" fill="#4f8f37" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="risk" fill="#c85f3b" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </section>

            <section className="panel action-panel">
              <div className="section-heading">
                <h2>Sensor Ingest</h2>
                <span>Manual IoT reading</span>
              </div>
              <form onSubmit={submitSensorReading}>
                <label>
                  Soil moisture
                  <input
                    value={form.soilMoisture}
                    onChange={(event) => setForm({ ...form, soilMoisture: event.target.value })}
                    type="number"
                    min="0"
                    max="100"
                  />
                </label>
                <label>
                  Humidity
                  <input
                    value={form.humidity}
                    onChange={(event) => setForm({ ...form, humidity: event.target.value })}
                    type="number"
                    min="0"
                    max="100"
                  />
                </label>
                <label>
                  Temperature
                  <input
                    value={form.temperature}
                    onChange={(event) => setForm({ ...form, temperature: event.target.value })}
                    type="number"
                    min="-10"
                    max="60"
                  />
                </label>
                <label>
                  pH
                  <input
                    value={form.ph}
                    onChange={(event) => setForm({ ...form, ph: event.target.value })}
                    type="number"
                    min="3"
                    max="10"
                    step="0.1"
                  />
                </label>
                <button className="submit-button" type="submit" disabled={submitting}>
                  {submitting ? <Loader2 className="spin" size={18} /> : <Send size={18} />}
                  <span>Send reading</span>
                </button>
              </form>
            </section>
          </div>

          <section className="panel alerts-panel">
            <div className="section-heading">
              <h2>Alerts & Recommendations</h2>
              <span>{analysis.alerts?.length || 'No'} active</span>
            </div>
            {(analysis.alerts?.length ?? 0) === 0 ? (
              <p className="quiet">All monitored fields are within expected health thresholds.</p>
            ) : (
              analysis.alerts.map((alert) => (
                <div className="alert-row" key={alert.id}>
                  <Bell size={19} />
                  <div>
                    <strong>{alert.title}</strong>
                    <p>{alert.message}</p>
                  </div>
                  <span>{alert.priority}</span>
                </div>
              ))
            )}
          </section>

          <section className="panel audit-panel">
            <div className="section-heading">
              <h2>System Activity</h2>
              <span>Last refresh {analysis.lastRefreshAt ? new Date(analysis.lastRefreshAt).toLocaleString() : 'pending'}</span>
            </div>
            {auditLog.length === 0 ? (
              <p className="quiet">No external refresh has run yet. Press Analyze to pull live data.</p>
            ) : (
              auditLog.map((event) => (
                <div className="audit-row" key={event.id}>
                  <span>{event.type}</span>
                  <p>{new Date(event.createdAt).toLocaleString()}</p>
                </div>
              ))
            )}
          </section>
        </section>
      </section>
    </main>
  )
}

function Metric({ label, value, icon }: { label: string; value: string; icon: ReactNode }) {
  return (
    <div className="metric">
      <span>{icon}</span>
      <div>
        <strong>{value}</strong>
        <small>{label}</small>
      </div>
    </div>
  )
}

function FieldMap({ fields, selectedFieldId }: { fields: Field[]; selectedFieldId: string }) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const mapRef = useRef<L.Map | null>(null)
  const layerRef = useRef<L.FeatureGroup | null>(null)

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return

    const map = L.map(containerRef.current, {
      zoomControl: true,
      attributionControl: true,
    })
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap contributors',
    }).addTo(map)
    const layer = L.featureGroup().addTo(map)
    mapRef.current = map
    layerRef.current = layer

    return () => {
      map.remove()
      mapRef.current = null
      layerRef.current = null
    }
  }, [])

  useEffect(() => {
    const map = mapRef.current
    const layer = layerRef.current
    if (!map || !layer) return

    layer.clearLayers()
    const bounds = L.latLngBounds([])

    for (const field of fields) {
      if (!field.boundary) continue
      const coordinates = field.boundary.geometry.coordinates[0].map(([longitude, latitude]) => [latitude, longitude]) as [
        number,
        number,
      ][]
      const isSelected = field.id === selectedFieldId
      const polygon = L.polygon(coordinates, {
        color: isSelected ? '#255f3c' : '#5d7f94',
        fillColor: isSelected ? '#4f8f37' : '#9db77b',
        fillOpacity: isSelected ? 0.32 : 0.18,
        opacity: 0.95,
        weight: isSelected ? 3 : 2,
      }).bindPopup(`${field.name} / ${field.crop} / ${field.areaHa} ha`)
      polygon.addTo(layer)
      bounds.extend(polygon.getBounds())
    }

    if (bounds.isValid()) {
      map.fitBounds(bounds, { padding: [22, 22], maxZoom: 15 })
    } else if (fields[0]) {
      map.setView([fields[0].latitude ?? 28.61, fields[0].longitude ?? 77.2], 13)
    }
  }, [fields, selectedFieldId])

  return <div className="leaflet-map" ref={containerRef} />
}

export default App
