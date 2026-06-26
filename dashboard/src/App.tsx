import axios from "axios";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import * as THREE from "three";

const API_BASE = import.meta.env.VITE_API_URL ?? "http://localhost:8000";
const POLL_MS = 3000;

const api = axios.create({
  baseURL: API_BASE,
  timeout: 5000,
  headers: { "Content-Type": "application/json" },
  withCredentials: true,   // sends httpOnly JWT cookie on every request
});

type HealthResponse = {
  status?: string;
  models_loaded?: boolean;
  org_id?: string;        // returned by /health if logged in
  tracked_ips?: number;
};

type ShapPair = [string, number];

type StatsResponse = {
  total_events?: number;
  tunnel_events?: number;
  benign_events?: number;
  open_alerts?: number;
  critical_alerts?: number;
  top_offending_ips?: { ip: string; alert_count: number }[];
  ip_summary?: {
    total_ips?: number;
    clean?: number;
    suspicious?: number;
    confirmed?: number;
    blocked?: number;
  };
  active_threats?: IpState[];
};

type TimelinePoint = {
  bucket?: string;
  tunnels?: number;
  benign?: number;
};

type EventRow = {
  id?: number;
  ts?: string;
  received_at?: string;   // ← add this
  src_ip?: string;
  domain?: string;
  score?: number;
  label?: number;
  verdict?: string;       // ← add this
  model_used?: string;
  shap_feat1?: string;
  shap_val1?: number;
  shap_feat2?: string;
  shap_val2?: number;
  shap_feat3?: string;
  shap_val3?: number;
};

type AlertRow = EventRow & {
  id: number;
  event_id?: number;
  severity?: "LOW" | "MEDIUM" | "HIGH" | "CRITICAL" | string;
  acknowledged?: number;
};

type ApiKeyResponse = {
  id: string;
  name: string;
  key_prefix: string;
  is_active: boolean;
  last_used_at: string | null;
  request_count: number;
};

type CreateKeyResponse = {
  id: string;
  name: string;
  key_prefix: string;
  raw_key: string;
  is_active: boolean;
  created_at: string;
};

type AuditRow = {
  id: number;
  event_type: string;
  actor_ip: string | null;
  detail: Record<string, unknown> | null;
  created_at: string;
};

type IpState = {
  ip: string;
  state?: "CLEAN" | "SUSPICIOUS" | "CONFIRMED" | "BLOCKED" | string;
  mean_score?: number;
  window_size?: number;
  streak?: number;
  total_queries?: number;
  flagged_queries?: number;
  confirmed_at?: string | null;
  blocked_at?: string | null;
};

type TooltipItem = {
  color?: string;
  name?: string | number;
  value?: string | number;
};

const stateColors: Record<string, string> = {
  CLEAN: "#22c55e",
  SUSPICIOUS: "#f59e0b",
  CONFIRMED: "#ef4444",
  BLOCKED: "#7f1d1d",
};

const severityColors: Record<string, string> = {
  LOW: "#06b6d4",
  MEDIUM: "#f59e0b",
  HIGH: "#ef4444",
  CRITICAL: "#a855f7",
};

async function getJson<T>(path: string): Promise<T | null> {
  try {
    const response = await api.get<T>(path);
    return response.data;
  } catch (error) {
    console.warn(`[api] GET ${path} failed`, error);
    return null;
  }
}

async function postJson<T>(path: string, body: unknown = {}): Promise<T | null> {
  try {
    const response = await api.post<T>(path, body);
    return response.data;
  } catch (error) {
    console.warn(`[api] POST ${path} failed`, error);
    return null;
  }
}

function formatInt(value?: number) {
  return Math.round(value ?? 0).toLocaleString();
}

function formatPct(value?: number) {
  return `${((value ?? 0) * 100).toFixed(1)}%`;
}

function formatScore(value?: number) {
  return (value ?? 0).toFixed(4);
}

function timeOnly(value?: string) {
  if (!value) return "--:--:--";
  const datePart = value.includes("T") ? value.split("T")[1] : value;
  return datePart.slice(0, 8);
}

function stateColor(state?: string) {
  return stateColors[state ?? ""] ?? "#94a3b8";
}

function severityColor(severity?: string) {
  return severityColors[severity ?? ""] ?? "#94a3b8";
}

function eventShap(row?: EventRow | null): ShapPair[] {
  if (!row) return [];
  const pairs: ShapPair[] = [];
  if (row.shap_feat1) pairs.push([row.shap_feat1, row.shap_val1 ?? 0]);
  if (row.shap_feat2) pairs.push([row.shap_feat2, row.shap_val2 ?? 0]);
  if (row.shap_feat3) pairs.push([row.shap_feat3, row.shap_val3 ?? 0]);
  return pairs;
}

function chartTime(bucket?: string) {
  if (!bucket) return "";
  return bucket.includes("T") ? bucket.split("T")[1]?.slice(0, 5) : bucket.slice(11, 16);
}

function normalizeIps(payload: unknown): IpState[] {
  if (Array.isArray(payload)) return payload as IpState[];
  if (payload && typeof payload === "object") {
    return Object.values(payload as Record<string, IpState>);
  }
  return [];
}

function ApiTooltip({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: TooltipItem[];
  label?: string | number;
}) {
  if (!active || !payload?.length) return null;

  return (
    <div className="chart-tip">
      <div className="chart-tip-label">{label}</div>
      {payload.map((item, index) => (
        <div className="chart-tip-row" key={`${item.name}-${index}`}>
          <span className="tip-dot" style={{ background: item.color ?? "#7c6af7" }} />
          <span>{item.name}</span>
          <strong>{item.value}</strong>
        </div>
      ))}
    </div>
  );
}

function NetworkScene({ risk }: { risk: number }) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const riskRef = useRef(risk);

  useEffect(() => {
    riskRef.current = risk;
  }, [risk]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return undefined;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(55, window.innerWidth / window.innerHeight, 0.1, 100);
    camera.position.set(0, 0.8, 8);

    const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    host.appendChild(renderer.domElement);

    const root = new THREE.Group();
    scene.add(root);

    const particleCount = 460;
    const positions = new Float32Array(particleCount * 3);
    const colors = new Float32Array(particleCount * 3);
    const colorA = new THREE.Color("#7c6af7");
    const colorB = new THREE.Color("#06b6d4");
    const colorC = new THREE.Color("#ef4444");

    for (let i = 0; i < particleCount; i += 1) {
      const radius = 1.3 + Math.random() * 2.9;
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      positions[i * 3] = radius * Math.sin(phi) * Math.cos(theta);
      positions[i * 3 + 1] = radius * Math.sin(phi) * Math.sin(theta) * 0.58;
      positions[i * 3 + 2] = radius * Math.cos(phi);

      const mixed = colorA.clone().lerp(Math.random() > 0.72 ? colorB : colorA, Math.random());
      colors[i * 3] = mixed.r;
      colors[i * 3 + 1] = mixed.g;
      colors[i * 3 + 2] = mixed.b;
    }

    const particles = new THREE.BufferGeometry();
    particles.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    particles.setAttribute("color", new THREE.BufferAttribute(colors, 3));

    const pointMesh = new THREE.Points(
      particles,
      new THREE.PointsMaterial({
        size: 0.026,
        transparent: true,
        opacity: 0.88,
        vertexColors: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    root.add(pointMesh);

    const ringMaterial = new THREE.LineBasicMaterial({
      color: "#7c6af7",
      transparent: true,
      opacity: 0.34,
      blending: THREE.AdditiveBlending,
    });

    const rings = [1.9, 2.55, 3.15].map((radius, index) => {
      const curve = new THREE.EllipseCurve(0, 0, radius, radius * (0.38 + index * 0.08));
      const points = curve
        .getPoints(160)
        .map((point: { x: number; y: number }) => new THREE.Vector3(point.x, point.y, 0));
      const geometry = new THREE.BufferGeometry().setFromPoints(points);
      const line = new THREE.LineLoop(geometry, ringMaterial.clone());
      line.rotation.x = 0.8 + index * 0.22;
      line.rotation.z = index * 0.7;
      root.add(line);
      return line;
    });

    const beamGeometry = new THREE.BufferGeometry();
    const beamPositions = new Float32Array([
      -5.8, -2.2, -2.5,
      5.8, 1.7, -2.5,
      -4.8, 2.0, -1.6,
      4.9, -1.4, -1.6,
      -3.4, -2.8, 0.2,
      3.4, 2.4, 0.2,
    ]);
    beamGeometry.setAttribute("position", new THREE.BufferAttribute(beamPositions, 3));
    const beams = new THREE.LineSegments(
      beamGeometry,
      new THREE.LineBasicMaterial({
        color: "#06b6d4",
        transparent: true,
        opacity: 0.18,
        blending: THREE.AdditiveBlending,
      }),
    );
    root.add(beams);

    let mouseX = 0;
    let mouseY = 0;
    let frame = 0;

    const onMouseMove = (event: MouseEvent) => {
      mouseX = (event.clientX / window.innerWidth - 0.5) * 2;
      mouseY = (event.clientY / window.innerHeight - 0.5) * 2;
    };

    const onResize = () => {
      camera.aspect = window.innerWidth / window.innerHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(window.innerWidth, window.innerHeight);
    };

    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("resize", onResize);

    const animate = () => {
      frame = window.requestAnimationFrame(animate);
      const riskLevel = Math.min(Math.max(riskRef.current, 0), 1);
      const pulse = 0.7 + Math.sin(performance.now() * 0.0018) * 0.08;

      colorA.lerpColors(new THREE.Color("#7c6af7"), colorC, riskLevel * 0.55);
      (pointMesh.material as THREE.PointsMaterial).opacity = 0.56 + riskLevel * 0.3;
      (pointMesh.material as THREE.PointsMaterial).size = 0.022 + riskLevel * 0.018;
      (beams.material as THREE.LineBasicMaterial).opacity = 0.12 + riskLevel * 0.22;

      root.rotation.y += 0.0018 + riskLevel * 0.001;
      root.rotation.x += (mouseY * 0.16 - root.rotation.x) * 0.025;
      root.rotation.z += (mouseX * 0.1 - root.rotation.z) * 0.025;
      pointMesh.rotation.y -= 0.0009;

      rings.forEach((ring, index) => {
        ring.rotation.z += (index % 2 === 0 ? 1 : -1) * (0.0019 + riskLevel * 0.0014);
        ring.scale.setScalar(pulse + index * 0.045);
        (ring.material as THREE.LineBasicMaterial).opacity = 0.18 + riskLevel * 0.24;
      });

      renderer.render(scene, camera);
    };

    animate();

    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("resize", onResize);
      particles.dispose();
      ringMaterial.dispose();
      rings.forEach((ring) => {
        ring.geometry.dispose();
        (ring.material as THREE.Material).dispose();
      });
      beamGeometry.dispose();
      (beams.material as THREE.Material).dispose();
      (pointMesh.material as THREE.Material).dispose();
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, []);

  return <div className="network-scene" ref={hostRef} aria-hidden="true" />;
}

function MetricTile({
  label,
  value,
  accent,
  meta,
}: {
  label: string;
  value: string;
  accent: string;
  meta?: string;
}) {
  return (
    <section className="metric-tile" style={{ "--tile-accent": accent } as React.CSSProperties}>
      <div className="metric-label">{label}</div>
      <div className="metric-value">{value}</div>
      {meta && <div className="metric-meta">{meta}</div>}
    </section>
  );
}

function StatusBadge({ value }: { value?: string }) {
  const color = stateColor(value);
  return (
    <span className="state-badge" style={{ color, borderColor: `${color}66`, background: `${color}18` }}>
      <span className="state-dot" style={{ background: color }} />
      {value ?? "CLEAN"}
    </span>
  );
}

function SeverityBadge({ value }: { value?: string }) {
  const color = severityColor(value);
  return (
    <span className="severity-badge" style={{ color, borderColor: `${color}66`, background: `${color}18` }}>
      {value ?? "LOW"}
    </span>
  );
}

export default function App() {
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [stats, setStats] = useState<StatsResponse | null>(null);
  const [timeline, setTimeline] = useState<TimelinePoint[]>([]);
  const [events, setEvents] = useState<EventRow[]>([]);
  const [alerts, setAlerts] = useState<AlertRow[]>([]);
  const [ips, setIps] = useState<IpState[]>([]);
  const [lastUpdated, setLastUpdated] = useState<string>("--:--:--");
  const [keys, setKeys] = useState<ApiKeyResponse[]>([]);
  const [tier, setTier] = useState<string>("");
  const [orgId, setOrgId] = useState<string>("");
  const [newKeyName, setNewKeyName] = useState("default");
  const [newKeyValue, setNewKeyValue] = useState<string | null>(null);
  const [audit, setAudit] = useState<AuditRow[]>([]);
  // const [_dailyUsage, setDailyUsage] = useState(0);

  const fetchAll = useCallback(async () => {
    const [healthData, statsData, timelineData, eventsData, alertsData, ipsData, keysData, meData, auditData] = await Promise.all([
      getJson<HealthResponse>("/health"),
      getJson<StatsResponse>("/api/stats"),
      getJson<TimelinePoint[]>("/api/timeline?hours=24&bucket_minutes=5"),
      getJson<EventRow[]>("/api/events?limit=80"),
      getJson<AlertRow[]>("/api/alerts?limit=80"),
      getJson<unknown>("/api/ips"),
      getJson<ApiKeyResponse[]>("/auth/keys"),
      getJson<{ tier: string; org_id: string; org_name: string }>("/auth/me"),
      getJson<AuditRow[]>("/api/audit"),
    ]);

    if (healthData) setHealth(healthData);
    if (statsData) setStats(statsData);
    if (timelineData) setTimeline(timelineData);
    if (eventsData) setEvents(eventsData);
    if (alertsData) setAlerts(alertsData);
    if (ipsData) setIps(normalizeIps(ipsData));
    if (keysData) setKeys(keysData);
    if (meData?.tier) setTier(meData.tier);
    if (meData?.org_id) setOrgId(meData.org_id);
    if (auditData) setAudit(auditData);
    // if (statsData?.total_events) setDailyUsage(statsData.total_events);
    setLastUpdated(new Date().toLocaleTimeString([], { hour12: false }));
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void fetchAll();
    const timer = window.setInterval(() => {
      void fetchAll();
    }, POLL_MS);
    return () => window.clearInterval(timer);
  }, [fetchAll]);

  const handleAck = async (id: number) => {
    await postJson(`/api/alerts/${id}/ack`, {});
    await fetchAll();
  };

  const handleBlock = async (ip: string) => {
    await postJson(`/api/ip/${encodeURIComponent(ip)}/block`, {});
    await fetchAll();
  };

  const handleReset = async (ip: string) => {
    await postJson(`/api/ip/${encodeURIComponent(ip)}/reset`, {});
    await fetchAll();
  };

  const handleDownloadConfig = () => {
    const configOrgId = orgId;
    const config = [
      `${newKeyValue ? `SENTINEL_API_KEY=${newKeyValue}` : `# SENTINEL_API_KEY=dnssentinel_<paste_full_key_here>  # prefix: ${keys[0]?.key_prefix ?? "none"}`}`,
      `SENTINEL_API_URL=${API_BASE}`,
      `SENTINEL_ORG_ID=${configOrgId}`,
      `SENTINEL_INTERFACE=eth0`,
      `SENTINEL_BATCH_SIZE=50`,
      `SENTINEL_FLUSH_INTERVAL=5`,
      `SENTINEL_VERIFY_TLS=true`,
    ].join("\n");

    const blob = new Blob([config], { type: "text/plain" });
    const url  = URL.createObjectURL(blob);
    const a    = document.createElement("a");
    a.href     = url;
    a.download = "sentinel-agent.env";
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCreateKey = async () => {
    const data = await postJson<CreateKeyResponse>("/auth/keys", { name: newKeyName });
    if (data?.raw_key) {
      setNewKeyValue(data.raw_key);
      await fetchAll();
    }
  };

  const handleRevokeKey = async (keyId: string) => {
    await api.delete(`/auth/keys/${keyId}`);
    if (newKeyValue) setNewKeyValue(null);
    await fetchAll();
  };

  const tunnelRate = useMemo(() => {
    const total = stats?.total_events ?? 0;
    return total > 0 ? (stats?.tunnel_events ?? 0) / total : 0;
  }, [stats]);

  const riskScore = useMemo(() => {
    const alertPressure = Math.min((stats?.open_alerts ?? 0) / 50, 1);
    const criticalPressure = Math.min((stats?.critical_alerts ?? 0) / 12, 1);
    return Math.min(tunnelRate * 0.55 + alertPressure * 0.28 + criticalPressure * 0.17, 1);
  }, [stats, tunnelRate]);

  const latestTunnelEvent = useMemo(() => events.find((event) => event.verdict === "TUNNEL") ?? null, [events]);

  const shapRows = useMemo<ShapPair[]>(() => {
    return eventShap(latestTunnelEvent);
  }, [latestTunnelEvent]);

  const shapChartData = useMemo(
    () => shapRows.map(([feature, value]) => ({ feature, value: Math.abs(value), signed: value })),
    [shapRows],
  );

  const timelineData = useMemo(
    () =>
      timeline.map((point) => ({
        ...point,
        time: chartTime(point.bucket),
        tunnels: point.tunnels ?? 0,
        benign: point.benign ?? 0,
      })),
    [timeline],
  );

  const topIp = stats?.top_offending_ips?.[0];
  const online = health?.status === "ok";
  const modelLoaded = health?.models_loaded !== false;

  return (
    <>
      <style>{`
        @import url("https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Orbitron:wght@500;700;800&family=Share+Tech+Mono&display=swap");

        *, *::before, *::after {
          box-sizing: border-box;
        }

        :root {
          --void: #02020e;
          --panel: rgba(9, 10, 27, 0.74);
          --panel-strong: rgba(13, 15, 38, 0.9);
          --stroke: rgba(124, 106, 247, 0.22);
          --stroke-soft: rgba(255, 255, 255, 0.08);
          --text: #f8fbff;
          --muted: rgba(216, 225, 245, 0.62);
          --faint: rgba(216, 225, 245, 0.36);
          --purple: #7c6af7;
          --violet: #a855f7;
          --cyan: #06b6d4;
          --green: #22c55e;
          --amber: #f59e0b;
          --red: #ef4444;
          --font-heading: "Orbitron", system-ui, sans-serif;
          --font-data: "Share Tech Mono", monospace;
          --font-body: "Inter", system-ui, sans-serif;
        }

        html {
          background: var(--void);
          scroll-behavior: smooth;
        }

        body {
          margin: 0;
          min-width: 320px;
          min-height: 100vh;
          background:
            linear-gradient(180deg, rgba(2, 2, 14, 0.62), var(--void) 32%, #050512 100%),
            radial-gradient(circle at 50% -20%, rgba(124, 106, 247, 0.2), transparent 38%);
          color: var(--text);
          font-family: var(--font-body);
          overflow-x: hidden;
        }

        button,
        input {
          font: inherit;
        }

        button {
          cursor: pointer;
        }

        .app-shell {
          position: relative;
          min-height: 100vh;
          isolation: isolate;
        }

        .network-scene {
          position: fixed;
          inset: 0;
          z-index: -3;
          pointer-events: none;
          opacity: 0.92;
        }

        .matrix-grid {
          position: fixed;
          inset: 0;
          z-index: -2;
          pointer-events: none;
          background-image:
            linear-gradient(rgba(124, 106, 247, 0.055) 1px, transparent 1px),
            linear-gradient(90deg, rgba(6, 182, 212, 0.04) 1px, transparent 1px);
          background-size: 72px 72px;
          mask-image: linear-gradient(to bottom, transparent, black 14%, black 78%, transparent);
        }

        .scanline {
          position: fixed;
          inset: 0;
          z-index: -1;
          pointer-events: none;
          background:
            linear-gradient(to bottom, transparent 0, rgba(255, 255, 255, 0.035) 50%, transparent 100%),
            repeating-linear-gradient(to bottom, rgba(255,255,255,0.018) 0 1px, transparent 1px 5px);
          opacity: 0.34;
          animation: scan 8s linear infinite;
        }

        @keyframes scan {
          from { transform: translateY(-12%); }
          to { transform: translateY(12%); }
        }

        .topbar {
          position: sticky;
          top: 0;
          z-index: 50;
          border-bottom: 1px solid var(--stroke);
          background: rgba(2, 2, 14, 0.78);
          backdrop-filter: blur(18px);
        }

        .topbar-inner {
          max-width: 1480px;
          margin: 0 auto;
          height: 64px;
          padding: 0 28px;
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 22px;
        }

        .brand {
          display: flex;
          align-items: center;
          gap: 12px;
          min-width: fit-content;
        }

        .brand-mark {
          width: 34px;
          height: 34px;
          position: relative;
          border: 1px solid rgba(6, 182, 212, 0.42);
          border-radius: 8px;
          background:
            linear-gradient(135deg, rgba(124, 106, 247, 0.22), rgba(6, 182, 212, 0.08)),
            rgba(255,255,255,0.02);
          box-shadow: 0 0 34px rgba(124, 106, 247, 0.24);
          overflow: hidden;
        }

        .brand-mark::before,
        .brand-mark::after {
          content: "";
          position: absolute;
          inset: 7px;
          border: 1px solid rgba(255,255,255,0.38);
          transform: rotate(45deg);
        }

        .brand-mark::after {
          inset: 12px;
          border-color: rgba(6, 182, 212, 0.68);
          animation: rotateMark 9s linear infinite;
        }

        @keyframes rotateMark {
          to { transform: rotate(405deg); }
        }

        .brand-title {
          font-family: var(--font-heading);
          font-weight: 800;
          font-size: 16px;
        }

        .brand-title span {
          color: var(--cyan);
        }

        .nav-pulse {
          flex: 1;
          display: flex;
          align-items: center;
          gap: 10px;
          min-width: 160px;
          color: var(--faint);
          font-family: var(--font-data);
          font-size: 12px;
          overflow: hidden;
          white-space: nowrap;
        }

        .nav-pulse::before {
          content: "";
          width: 100%;
          height: 1px;
          flex: 1;
          background: linear-gradient(90deg, transparent, rgba(124,106,247,0.72), rgba(6,182,212,0.54), transparent);
        }

        .health-pill {
          display: inline-flex;
          align-items: center;
          gap: 8px;
          padding: 7px 10px;
          border: 1px solid var(--stroke);
          border-radius: 8px;
          background: rgba(255,255,255,0.03);
          font-family: var(--font-data);
          font-size: 12px;
          color: var(--muted);
          white-space: nowrap;
        }

        .health-dot {
          width: 8px;
          height: 8px;
          border-radius: 50%;
          box-shadow: 0 0 18px currentColor;
        }

        .page {
          max-width: 1480px;
          margin: 0 auto;
          padding: 34px 28px 56px;
        }

        .hero-grid {
          display: grid;
          grid-template-columns: minmax(0, 1.1fr) minmax(360px, 0.9fr);
          gap: 18px;
          align-items: stretch;
          min-height: calc(100vh - 120px);
        }

        .hero-panel,
        .panel,
        .metric-tile {
          border: 1px solid var(--stroke);
          background:
            linear-gradient(180deg, rgba(255,255,255,0.05), rgba(255,255,255,0.015)),
            var(--panel);
          backdrop-filter: blur(18px);
          border-radius: 8px;
          box-shadow: 0 24px 80px rgba(0, 0, 0, 0.28);
        }

        .hero-panel {
          position: relative;
          overflow: hidden;
          padding: 34px;
          display: flex;
          flex-direction: column;
          justify-content: space-between;
          min-height: 620px;
        }

        .hero-panel::before,
        .panel::before,
        .metric-tile::before {
          content: "";
          position: absolute;
          inset: -1px;
          border-radius: inherit;
          padding: 1px;
          background: linear-gradient(135deg, rgba(124,106,247,0.75), rgba(6,182,212,0.2), transparent 45%, rgba(168,85,247,0.38));
          mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0);
          mask-composite: exclude;
          pointer-events: none;
          opacity: 0.58;
        }

        .hero-copy {
          max-width: 760px;
        }

        .eyebrow {
          color: var(--cyan);
          font-family: var(--font-data);
          font-size: 13px;
          margin: 0 0 18px;
        }

        h1 {
          margin: 0;
          max-width: 900px;
          font-family: var(--font-heading);
          font-size: clamp(42px, 7vw, 104px);
          line-height: 0.98;
          color: var(--text);
          text-wrap: balance;
        }

        .hero-sub {
          max-width: 620px;
          margin: 22px 0 0;
          color: var(--muted);
          font-size: 16px;
          line-height: 1.7;
        }

        .hero-status-row {
          display: grid;
          grid-template-columns: repeat(3, minmax(0, 1fr));
          gap: 10px;
          margin-top: 34px;
        }

        .status-frame {
          min-height: 92px;
          padding: 14px;
          border: 1px solid var(--stroke-soft);
          border-radius: 8px;
          background: rgba(255,255,255,0.025);
        }

        .status-frame label,
        .panel-kicker,
        .metric-label {
          display: block;
          margin-bottom: 8px;
          color: var(--faint);
          font-family: var(--font-data);
          font-size: 12px;
        }

        .status-frame strong {
          display: block;
          font-family: var(--font-heading);
          font-size: clamp(20px, 3vw, 34px);
          color: var(--text);
        }

        .status-frame small {
          display: block;
          margin-top: 6px;
          color: var(--muted);
          font-size: 12px;
        }

        .predictor-panel {
          position: relative;
          overflow: hidden;
          min-height: 620px;
          padding: 24px;
          display: flex;
          flex-direction: column;
          gap: 18px;
        }

        .risk-dial {
          position: relative;
          aspect-ratio: 1;
          width: min(100%, 360px);
          margin: 0 auto;
          display: grid;
          place-items: center;
        }

        .risk-dial::before {
          content: "";
          position: absolute;
          inset: 0;
          border-radius: 50%;
          background:
            conic-gradient(from 180deg, var(--green), var(--cyan), var(--purple), var(--violet), var(--red), var(--green));
          filter: drop-shadow(0 0 34px rgba(124,106,247,0.28));
          opacity: 0.86;
          animation: dialSpin 22s linear infinite;
        }

        .risk-dial::after {
          content: "";
          position: absolute;
          inset: 14px;
          border-radius: 50%;
          background: radial-gradient(circle, rgba(2,2,14,0.98), rgba(5,5,18,0.9));
          border: 1px solid rgba(255,255,255,0.08);
        }

        @keyframes dialSpin {
          to { transform: rotate(360deg); }
        }

        .dial-core {
          position: relative;
          z-index: 1;
          text-align: center;
        }

        .dial-core strong {
          display: block;
          font-family: var(--font-heading);
          font-size: clamp(44px, 7vw, 80px);
          color: var(--text);
        }

        .dial-core span {
          color: var(--muted);
          font-family: var(--font-data);
          font-size: 13px;
        }

        .predict-form {
          display: grid;
          grid-template-columns: minmax(0, 1.5fr) minmax(140px, 0.65fr) auto;
          gap: 10px;
        }

        .field {
          width: 100%;
          border: 1px solid var(--stroke-soft);
          border-radius: 8px;
          padding: 12px 13px;
          background: rgba(2, 2, 14, 0.62);
          color: var(--text);
          outline: none;
          transition: border-color 180ms ease, box-shadow 180ms ease, background 180ms ease;
        }

        .field:focus {
          border-color: rgba(6, 182, 212, 0.72);
          background: rgba(6, 182, 212, 0.055);
          box-shadow: 0 0 0 3px rgba(6, 182, 212, 0.1);
        }

        .field::placeholder {
          color: var(--faint);
        }

        .primary-button,
        .ghost-button,
        .danger-button {
          border-radius: 8px;
          min-height: 42px;
          padding: 0 16px;
          border: 1px solid transparent;
          color: var(--text);
          font-family: var(--font-heading);
          font-size: 12px;
          transition: transform 180ms ease, border-color 180ms ease, background 180ms ease, opacity 180ms ease;
        }

        .primary-button {
          background: linear-gradient(135deg, var(--purple), var(--violet));
          box-shadow: 0 14px 38px rgba(124, 106, 247, 0.28);
        }

        .ghost-button {
          background: rgba(255,255,255,0.025);
          border-color: var(--stroke);
          color: var(--cyan);
        }

        .danger-button {
          background: rgba(239, 68, 68, 0.12);
          border-color: rgba(239, 68, 68, 0.32);
          color: #fecaca;
        }

        .primary-button:hover,
        .ghost-button:hover,
        .danger-button:hover {
          transform: translateY(-1px);
          border-color: rgba(6, 182, 212, 0.58);
        }

        .primary-button:disabled {
          opacity: 0.5;
          transform: none;
        }

        .prediction-strip {
          display: grid;
          grid-template-columns: auto minmax(0, 1fr);
          gap: 18px;
          align-items: center;
          padding-top: 18px;
          border-top: 1px solid var(--stroke-soft);
        }

        .verdict-score {
          font-family: var(--font-heading);
          font-size: 42px;
          line-height: 1;
        }

        .verdict-meta {
          display: flex;
          flex-wrap: wrap;
          gap: 8px;
          margin-bottom: 10px;
        }

        .data-chip,
        .state-badge,
        .severity-badge {
          display: inline-flex;
          align-items: center;
          gap: 7px;
          height: 26px;
          padding: 0 9px;
          border: 1px solid var(--stroke-soft);
          border-radius: 7px;
          background: rgba(255,255,255,0.03);
          font-family: var(--font-data);
          font-size: 12px;
          white-space: nowrap;
        }

        .state-dot {
          width: 7px;
          height: 7px;
          border-radius: 50%;
          box-shadow: 0 0 12px currentColor;
        }

        .stats-grid {
          display: grid;
          grid-template-columns: repeat(4, minmax(0, 1fr));
          gap: 12px;
          margin: 18px 0;
        }

        .metric-tile {
          position: relative;
          overflow: hidden;
          padding: 18px;
          min-height: 118px;
        }

        .metric-tile::after {
          content: "";
          position: absolute;
          left: 18px;
          right: 18px;
          bottom: 14px;
          height: 2px;
          background: linear-gradient(90deg, var(--tile-accent), transparent);
          opacity: 0.8;
        }

        .metric-value {
          font-family: var(--font-heading);
          font-size: clamp(28px, 4vw, 48px);
          color: var(--text);
          line-height: 1;
        }

        .metric-meta {
          margin-top: 8px;
          color: var(--muted);
          font-family: var(--font-data);
          font-size: 12px;
        }

        .dashboard-grid {
          display: grid;
          grid-template-columns: minmax(0, 1.15fr) minmax(360px, 0.85fr);
          gap: 14px;
        }

        .panel {
          position: relative;
          overflow: hidden;
        }

        .panel-head {
          min-height: 58px;
          padding: 16px 18px;
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 14px;
          border-bottom: 1px solid var(--stroke-soft);
        }

        .panel-title {
          margin: 0;
          font-family: var(--font-heading);
          font-size: 16px;
        }

        .panel-body {
          padding: 16px 18px 18px;
        }

        .panel-stack {
          display: grid;
          gap: 14px;
        }

        .timeline-panel {
          min-height: 330px;
        }

        .feed-list,
        .alert-list,
        .ip-table-wrap {
          max-height: 440px;
          overflow: auto;
        }

        .feed-row,
        .alert-row {
          display: grid;
          align-items: center;
          gap: 12px;
          padding: 12px 18px;
          border-bottom: 1px solid rgba(255,255,255,0.055);
          transition: background 160ms ease;
        }

        .feed-row {
          grid-template-columns: 74px 120px minmax(0, 1fr) 86px 92px;
        }

        .feed-row:hover,
        .alert-row:hover,
        .ip-table tr:hover td {
          background: rgba(124, 106, 247, 0.06);
        }

        .feed-time,
        .mono {
          font-family: var(--font-data);
        }

        .feed-domain {
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }

        .empty-state {
          min-height: 180px;
          display: grid;
          place-items: center;
          color: var(--muted);
          font-family: var(--font-data);
          text-align: center;
        }

        .alert-row {
          grid-template-columns: 92px 118px minmax(0, 1fr) 82px auto;
        }

        .ip-table {
          width: 100%;
          border-collapse: collapse;
        }

        .ip-table th,
        .ip-table td {
          padding: 12px 14px;
          border-bottom: 1px solid rgba(255,255,255,0.055);
          text-align: left;
          vertical-align: middle;
        }

        .ip-table th {
          color: var(--faint);
          font-family: var(--font-data);
          font-size: 12px;
          font-weight: 400;
          background: rgba(255,255,255,0.025);
        }

        .ip-actions {
          display: flex;
          gap: 7px;
          justify-content: flex-end;
        }

        .shap-list {
          display: grid;
          gap: 12px;
        }

        .shap-row {
          display: grid;
          grid-template-columns: minmax(0, 1fr) 80px;
          gap: 12px;
          align-items: center;
          font-family: var(--font-data);
        }

        .shap-track {
          height: 8px;
          border-radius: 8px;
          overflow: hidden;
          background: rgba(255,255,255,0.06);
        }

        .shap-bar {
          height: 100%;
          border-radius: inherit;
          background: linear-gradient(90deg, var(--purple), var(--cyan));
        }

        .chart-tip {
          min-width: 150px;
          padding: 10px;
          border: 1px solid var(--stroke);
          border-radius: 8px;
          background: rgba(2, 2, 14, 0.95);
          box-shadow: 0 16px 42px rgba(0,0,0,0.4);
        }

        .chart-tip-label {
          margin-bottom: 8px;
          color: var(--cyan);
          font-family: var(--font-data);
          font-size: 12px;
        }

        .chart-tip-row {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          color: var(--muted);
          font-family: var(--font-data);
          font-size: 12px;
        }

        .tip-dot {
          width: 7px;
          height: 7px;
          border-radius: 50%;
        }

        .section-spacer {
          height: 18px;
        }

        .reveal-motion {
          animation: riseIn 700ms ease both;
        }

        @keyframes riseIn {
          from {
            opacity: 0;
            transform: translateY(18px);
          }
          to {
            opacity: 1;
            transform: translateY(0);
          }
        }

        @media (max-width: 1120px) {
          .hero-grid,
          .dashboard-grid {
            grid-template-columns: 1fr;
          }

          .hero-panel,
          .predictor-panel {
            min-height: auto;
          }

          .stats-grid {
            grid-template-columns: repeat(2, minmax(0, 1fr));
          }
        }

        @media (max-width: 760px) {
          .topbar-inner {
            height: auto;
            min-height: 64px;
            padding: 12px 16px;
            flex-wrap: wrap;
          }

          .nav-pulse {
            order: 3;
            flex-basis: 100%;
          }

          .page {
            padding: 18px 14px 42px;
          }

          .hero-panel {
            padding: 22px;
          }

          .hero-status-row,
          .stats-grid,
          .predict-form,
          .prediction-strip {
            grid-template-columns: 1fr;
          }

          .feed-row {
            grid-template-columns: 58px minmax(0, 1fr) 70px;
          }

          .feed-row span:nth-child(2),
          .feed-row span:nth-child(5) {
            display: none;
          }

          .alert-row {
            grid-template-columns: 1fr;
            gap: 8px;
          }

          .ip-table-wrap {
            overflow-x: auto;
          }

          .ip-table {
            min-width: 760px;
          }
        }
      `}</style>

      <div className="app-shell">
        <NetworkScene risk={riskScore} />
        <div className="matrix-grid" />
        <div className="scanline" />

        <header className="topbar">
          <div className="topbar-inner">
            <div className="brand">
              <div className="brand-mark" />
              <div className="brand-title">
                DNS<span>TUNNEL</span>
              </div>
            </div>

            <div className="nav-pulse">
              <span>poll {POLL_MS / 1000}s</span>
              <span>api {API_BASE}</span>
              <span>updated {lastUpdated}</span>
              <a
                href="/settings"
                style={{
                  color: 'var(--faint)',
                  fontFamily: 'var(--font-data)',
                  fontSize: 11,
                  textDecoration: 'none',
                  letterSpacing: 0.5,
                  padding: '3px 8px',
                  border: '1px solid rgba(255,255,255,0.08)',
                  borderRadius: 5,
                  transition: 'color 160ms ease-out, border-color 160ms ease-out',
                }}
                onMouseEnter={e => {
                  (e.currentTarget as HTMLAnchorElement).style.color = 'var(--cyan)'
                  ;(e.currentTarget as HTMLAnchorElement).style.borderColor = 'rgba(6,182,212,0.4)'
                }}
                onMouseLeave={_e => {
                  (_e.currentTarget as HTMLAnchorElement).style.color = 'var(--faint)'
                  ;(_e.currentTarget as HTMLAnchorElement).style.borderColor = 'rgba(255,255,255,0.08)'
                }}
              >
                ⚙ settings
              </a>
            </div>
            <div className="health-pill">
              <span
                className="health-dot"
                style={{ color: online && modelLoaded ? "var(--green)" : "var(--amber)", background: online ? "currentColor" : "var(--red)" }}
              />
              {online ? "online" : "offline"}
              
            </div>
            {tier && (
          <span style={{
            padding: "4px 10px",
            borderRadius: 6,
            border: `1px solid ${tier === "pro" ? "rgba(168,85,247,0.5)" : "rgba(0, 210, 247, 0.85)"}`,
            background: tier === "pro" ? "rgba(168,85,247,0.12)" : "rgba(255,255,255,0.04)",
            color: tier === "pro" ? "var(--violet)" : "var(--faint)",
            fontFamily: "var(--font-data)",
            fontSize: 11,
            letterSpacing: 1,
            textTransform: "uppercase" as const,
          }}>
            {tier}
          </span>
)}
            {tier === 'pro' || tier === 'enterprise' ? (
              <>
                <button
                    className="ghost-button"
                    onClick={handleDownloadConfig}
                    style={{ fontFamily: "var(--font-data)", fontSize: 12, whiteSpace: "nowrap" }}
                  >
                    ⬇ agent config
                  </button>
                <button
                    className="ghost-button"
                    onClick={async () => {
                      try {
                        const resp = await api.get('/api/agent/download', { responseType: 'blob' });
                        const url  = URL.createObjectURL(resp.data);
                        const a    = document.createElement('a');
                        a.href     = url;
                        a.download = 'dns-sentinel-agent';
                        a.click();
                        URL.revokeObjectURL(url);
                      } catch { alert('Agent binary not available. Contact support.'); }
                    }}
                    style={{ fontFamily: 'var(--font-data)', fontSize: 12, whiteSpace: 'nowrap' }}
                  >
                    ⬇ agent binary
                  </button>
              </>
            ) : (
              <label
                  className="ghost-button"
                  style={{ fontFamily: 'var(--font-data)', fontSize: 12, whiteSpace: 'nowrap', cursor: 'pointer' }}
                >
                  ⬆ upload pcap
                  <input
                    type="file"
                    accept=".pcap,.pcapng"
                    style={{ display: 'none' }}
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      const fd = new FormData();
                      fd.append('file', file);
                      try {
                        const resp = await api.post('/api/upload-pcap', fd, {
                          headers: { 'Content-Type': 'multipart/form-data' },
                          timeout: 120000,
                        });
                        const d = resp.data;
                        alert(`✓ PCAP analysed: ${d.processed} queries, ${d.tunnels} tunnels detected.`);
                        await fetchAll();
                        } catch (err: unknown) {
                        const detail = (err as {response?: {data?: {detail?: string}}; message?: string})?.response?.data?.detail
                          ?? (err as {message?: string})?.message
                          ?? 'Upload failed.'
                        alert(`Upload error: ${detail}`)
                      } finally {
                        e.target.value = '';
                      }
                    }}
                  />
                </label>
            )}
            <button
              className="ghost-button"
              style={{ fontSize: 12, padding: '6px 12px', minHeight: 36 }}
              onClick={async () => {
                await api.post('/auth/logout');
                window.location.href = '/login';
              }}
            >
              sign out
            </button>
          </div>

        </header>
      
        <main className="page">
          <section className="hero-grid reveal-motion">
            <div className="hero-panel">
              <div className="hero-copy">
                <p className="eyebrow">XGBoost + RandomForest ensemble</p>
                <h1>DNS tunnel command center</h1>
                <p className="hero-sub">
                  Live inference, alert triage, per-IP state tracking, timeline telemetry, and SHAP-ranked model reasoning in one operator surface.
                </p>
              </div>

              <div className="hero-status-row">
                <div className="status-frame">
                  <label>tunnel rate</label>
                  <strong>{formatPct(tunnelRate)}</strong>
                  <small>{formatInt(stats?.tunnel_events)} of {formatInt(stats?.total_events)} events</small>
                </div>
                <div className="status-frame">
                  <label>top source</label>
                  <strong>{topIp?.ip ?? "none"}</strong>
                  <small>{formatInt(topIp?.alert_count)} open alerts</small>
                </div>
                <div className="status-frame">
                  <label>tracked IPs</label>
                  <strong>{formatInt(stats?.ip_summary?.total_ips)}</strong>
                  <small>{formatInt(stats?.ip_summary?.blocked)} blocked</small>
                </div>
              </div>
            </div>

            <aside className="panel predictor-panel">
                <div>
                  <div className="panel-kicker">system risk</div>
                  <div className="risk-dial">
                    <div className="dial-core">
                      <strong>{formatPct(riskScore)}</strong>
                      <span>
                        {riskScore >= 0.7 ? "critical" : riskScore >= 0.4 ? "elevated" : "nominal"}
                      </span>
                    </div>
                  </div>
                </div>

                <div style={{ borderTop: "1px solid var(--stroke-soft)", paddingTop: 16 }}>
                  <div className="panel-kicker" style={{ marginBottom: 12 }}>
                    latest detections
                  </div>

                  {events.filter(e => e.label === 1).length === 0 ? (
                    <div className="empty-state" style={{ minHeight: 120 }}>
                      no tunnel detections yet
                    </div>
                  ) : (
                    <div style={{ display: "grid", gap: 10 }}>
                      {events
                        .filter(e => e.label === 1)
                        .slice(0, 5)
                        .map(e => (
                          <div
                            key={e.id ?? e.domain}
                            style={{
                              display: "grid",
                              gridTemplateColumns: "1fr auto",
                              gap: "6px 12px",
                              padding: "10px 12px",
                              border: "1px solid rgba(239,68,68,0.22)",
                              borderRadius: 8,
                              background: "rgba(239,68,68,0.05)",
                              animation: "riseIn 400ms ease both",
                            }}
                          >
                            <span
                              className="feed-domain"
                              style={{
                                fontFamily: "var(--font-data)",
                                fontSize: 12,
                                color: "var(--text)",
                              }}
                            >
                              {e.domain ?? "unknown"}
                            </span>
                            <strong
                              className="mono"
                              style={{ color: "var(--red)", fontSize: 12 }}
                            >
                              {formatScore(e.score)}
                            </strong>
                            <span
                              className="mono"
                              style={{ color: "var(--faint)", fontSize: 11 }}
                            >
                              {e.src_ip ?? "—"}
                            </span>
                            <span
                              className="mono"
                              style={{ color: "var(--faint)", fontSize: 11, textAlign: "right" }}
                            >
                              {timeOnly(e.received_at ?? e.ts)}
                            </span>
                          </div>
                        ))}
                    </div>
                  )}
                </div>

                <div style={{
                  marginTop: "auto",
                  paddingTop: 14,
                  borderTop: "1px solid var(--stroke-soft)",
                  display: "grid",
                  gridTemplateColumns: "1fr 1fr 1fr",
                  gap: 8,
                }}>
                  <div style={{ textAlign: "center" }}>
                    <div style={{ fontFamily: "var(--font-data)", fontSize: 11, color: "var(--faint)", marginBottom: 4 }}>
                      suspicious
                    </div>
                    <strong style={{ fontFamily: "var(--font-heading)", fontSize: 20, color: "var(--amber)" }}>
                      {formatInt(stats?.ip_summary?.suspicious)}
                    </strong>
                  </div>
                  <div style={{ textAlign: "center" }}>
                    <div style={{ fontFamily: "var(--font-data)", fontSize: 11, color: "var(--faint)", marginBottom: 4 }}>
                      confirmed
                    </div>
                    <strong style={{ fontFamily: "var(--font-heading)", fontSize: 20, color: "var(--red)" }}>
                      {formatInt(stats?.ip_summary?.confirmed)}
                    </strong>
                  </div>
                  <div style={{ textAlign: "center" }}>
                    <div style={{ fontFamily: "var(--font-data)", fontSize: 11, color: "var(--faint)", marginBottom: 4 }}>
                      blocked
                    </div>
                    <strong style={{ fontFamily: "var(--font-heading)", fontSize: 20, color: "#7f1d1d" }}>
                      {formatInt(stats?.ip_summary?.blocked)}
                    </strong>
                  </div>
                </div>
              </aside>

          </section>

          <div className="stats-grid reveal-motion">
            <MetricTile label="total events" value={formatInt(stats?.total_events)} accent="#06b6d4" meta={`${formatInt(stats?.benign_events)} benign`} />
            <MetricTile label="tunnel events" value={formatInt(stats?.tunnel_events)} accent="#ef4444" meta={formatPct(tunnelRate)} />
            <MetricTile label="open alerts" value={formatInt(stats?.open_alerts)} accent="#f59e0b" meta={`${formatInt(stats?.critical_alerts)} critical`} />
            <MetricTile label="confirmed IPs" value={formatInt(stats?.ip_summary?.confirmed)} accent="#a855f7" meta={`${formatInt(stats?.ip_summary?.suspicious)} suspicious`} />
          </div>

          <section className="dashboard-grid">
            <div className="panel-stack">
              <section className="panel timeline-panel reveal-motion">
                <div className="panel-head">
                  <div>
                    <p className="panel-kicker">last 24 hours</p>
                    <h2 className="panel-title">Timeline sparkline</h2>
                  </div>
                  <div className="verdict-meta">
                    <span className="data-chip" style={{ color: "var(--red)" }}>tunnel</span>
                    <span className="data-chip" style={{ color: "var(--green)" }}>benign</span>
                  </div>
                </div>
                <div className="panel-body">
                  {timelineData.length === 0 ? (
                    <div className="empty-state">no timeline events</div>
                  ) : (
                    <ResponsiveContainer width="100%" height={240}>
                      <LineChart data={timelineData}>
                        <CartesianGrid stroke="rgba(255,255,255,0.06)" strokeDasharray="4 6" />
                        <XAxis dataKey="time" tick={{ fill: "rgba(216,225,245,0.58)", fontSize: 12 }} minTickGap={28} />
                        <YAxis tick={{ fill: "rgba(216,225,245,0.58)", fontSize: 12 }} width={34} />
                        <Tooltip content={<ApiTooltip />} />
                        <Line type="monotone" dataKey="tunnels" stroke="#ef4444" strokeWidth={2.4} dot={false} activeDot={{ r: 5 }} />
                        <Line type="monotone" dataKey="benign" stroke="#22c55e" strokeWidth={1.7} dot={false} />
                      </LineChart>
                    </ResponsiveContainer>
                  )}
                </div>
              </section>
              {(tier === 'pro' || tier === 'enterprise') && (
              <section className="panel reveal-motion">
                <div className="panel-head">
                  <div>
                    <p className="panel-kicker">recent events</p>
                    <h2 className="panel-title">Live prediction feed</h2>
                  </div>
                  <span className="data-chip">{events.length} rows</span>
                </div>
                <div className="feed-list">
                  {events.length === 0 ? (
                    <div className="empty-state">no prediction events</div>
                  ) : (
                    events.map((event) => (
                      <div className="feed-row" key={event.id ?? `${event.ts}-${event.domain}`}>
                        <span className="feed-time">{timeOnly(event.ts)}</span>
                        <span className="mono">{event.src_ip ?? "0.0.0.0"}</span>
                        <span className="feed-domain">{event.domain ?? "unknown"}</span>
                        <span style={{ color: event.verdict === "TUNNEL" ? "var(--red)" : "var(--green)" }}>
                          {event.verdict ?? (event.label === 1 ? "TUNNEL" : "BENIGN")}
                        </span>
                        <strong className="mono" style={{ color: (event.score ?? 0) >= 0.65 ? "var(--red)" : "var(--cyan)" }}>
                          {formatScore(event.score)}
                        </strong>
                      </div>
                    ))
                  )}
                </div>
              </section>
              )}
              <section className="panel reveal-motion">
                <div className="panel-head">
                  <div>
                    <p className="panel-kicker">state machine</p>
                    <h2 className="panel-title">IP state table</h2>
                  </div>
                  <span className="data-chip">{ips.length} tracked</span>
                </div>
                <div className="ip-table-wrap">
                  {ips.length === 0 ? (
                    <div className="empty-state">no IP state records</div>
                  ) : (
                    <table className="ip-table">
                      <thead>
                        <tr>
                          <th>ip</th>
                          <th>state</th>
                          <th>score</th>
                          <th>streak</th>
                          <th>queries</th>
                          <th>flagged</th>
                          <th></th>
                        </tr>
                      </thead>
                      <tbody>
                        {ips.map((ip) => (
                          <tr key={ip.ip}>
                            <td className="mono">{ip.ip}</td>
                            <td><StatusBadge value={ip.state} /></td>
                            <td className="mono">{formatScore(ip.mean_score)}</td>
                            <td className="mono">{formatInt(ip.streak)}</td>
                            <td className="mono">{formatInt(ip.total_queries)}</td>
                            <td className="mono">{formatInt(ip.flagged_queries)}</td>
                            <td>
                              <div className="ip-actions">
                                <button className="danger-button" onClick={() => void handleBlock(ip.ip)}>block</button>
                                <button className="ghost-button" onClick={() => void handleReset(ip.ip)}>reset</button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              </section>
            </div>

            <aside className="panel-stack">
              <section className="panel reveal-motion">
                <div className="panel-head">
                  <div>
                    <p className="panel-kicker">open queue</p>
                    <h2 className="panel-title">Alert log</h2>
                  </div>
                  <span className="data-chip">{alerts.length} open</span>
                </div>
                <div className="alert-list">
                  {alerts.length === 0 ? (
                    <div className="empty-state">no open alerts</div>
                  ) : (
                    alerts.map((alert) => (
                      <div className="alert-row" key={alert.id}>
                        <SeverityBadge value={alert.severity} />
                        <span className="mono">{alert.src_ip}</span>
                        <span className="feed-domain">{alert.domain}</span>
                        <strong className="mono" style={{ color: severityColor(alert.severity) }}>{formatScore(alert.score)}</strong>
                        <button className="ghost-button" onClick={() => void handleAck(alert.id)}>ack</button>
                      </div>
                    ))
                  )}
                </div>
              </section>

              <section className="panel reveal-motion">
                <div className="panel-head">
                  <div>
                    <p className="panel-kicker">model reasoning</p>
                    <h2 className="panel-title">SHAP explainability</h2>
                  </div>
                  <span className="data-chip">{shapRows.length} features</span>
                </div>
                <div className="panel-body">
                  {shapRows.length === 0 ? (
                    <div className="empty-state">no tunnel explanation yet</div>
                  ) : (
                    <>
                      <ResponsiveContainer width="100%" height={180}>
                        <BarChart data={shapChartData} layout="vertical" margin={{ left: 4, right: 10 }}>
                          <CartesianGrid stroke="rgba(255,255,255,0.06)" strokeDasharray="4 6" horizontal={false} />
                          <XAxis type="number" hide />
                          <YAxis type="category" dataKey="feature" width={136} tick={{ fill: "rgba(216,225,245,0.72)", fontSize: 12 }} />
                          <Tooltip content={<ApiTooltip />} />
                          <Bar dataKey="value" radius={[0, 6, 6, 0]}>
                            {shapChartData.map((row) => (
                              <Cell key={row.feature} fill={row.signed >= 0 ? "#a855f7" : "#06b6d4"} />
                            ))}
                          </Bar>
                        </BarChart>
                      </ResponsiveContainer>
                      <div className="shap-list">
                        {shapRows.map(([feature, value]) => {
                          const maxValue = Math.max(...shapRows.map(([, shapValue]) => Math.abs(shapValue)), 0.0001);
                          return (
                            <div className="shap-row" key={feature}>
                              <div>
                                <span>{feature}</span>
                                <div className="shap-track">
                                  <div className="shap-bar" style={{ width: `${Math.min((Math.abs(value) / maxValue) * 100, 100)}%` }} />
                                </div>
                              </div>
                              <strong>{value.toFixed(4)}</strong>
                            </div>
                          );
                        })}
                      </div>
                    </>
                  )}
                </div>
              </section>
              {(tier === 'pro' || tier === 'enterprise') && (
              <section className="panel reveal-motion">
                <div className="panel-head">
                  <div>
                    <p className="panel-kicker">security</p>
                    <h2 className="panel-title">API keys</h2>
                  </div>
                  <span className="data-chip">{keys.length} keys</span>
                </div>
                <div className="panel-body" style={{ display: "flex", flexDirection: "column", gap: 12 }}>

                  {/* New key shown once after creation */}
                  {newKeyValue && (
                    <div style={{
                      padding: "10px 14px", borderRadius: 8,
                      background: "rgba(34,197,94,0.08)", border: "1px solid rgba(34,197,94,0.3)",
                      fontSize: 12, fontFamily: "var(--font-data)", wordBreak: "break-all"
                    }}>
                      <div style={{ color: "var(--green)", marginBottom: 4 }}>⚠ Copy now — shown once</div>
                      <div style={{ color: "var(--text)" }}>{newKeyValue}</div>
                      <button className="ghost-button" style={{ marginTop: 8, fontSize: 11 }}
                        onClick={() => { void navigator.clipboard.writeText(newKeyValue); }}>
                        copy
                      </button>
                    </div>
                  )}

                  {/* Existing keys */}
                  <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                    {keys.filter(k => k.is_active).map(k => (
                      <div key={k.id} style={{
                        display: "flex", alignItems: "center", justifyContent: "space-between",
                        padding: "8px 12px", borderRadius: 8,
                        background: "rgba(255,255,255,0.03)", border: "1px solid var(--stroke)",
                        gap: 10
                      }}>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontSize: 13, color: "var(--text)" }}>{k.name}</div>
                          <div style={{ fontSize: 11, fontFamily: "var(--font-data)", color: "var(--muted)" }}>
                            {k.key_prefix}... · {k.request_count} reqs
                            {k.last_used_at ? ` · last used ${timeOnly(k.last_used_at)}` : " · never used"}
                          </div>
                        </div>
                        <button className="danger-button" style={{ fontSize: 11, whiteSpace: "nowrap" }}
                          onClick={() => void handleRevokeKey(k.id)}>
                          revoke
                        </button>
                      </div>
                    ))}
                    {keys.filter(k => k.is_active).length === 0 && (
                      <div className="empty-state">no active keys</div>
                    )}
                  </div>

                  {/* Create new key */}
                  <div style={{ display: "flex", gap: 8, marginTop: 4 }}>
                    <input
                      value={newKeyName}
                      onChange={e => setNewKeyName(e.target.value)}
                      placeholder="key name"
                      style={{
                        flex: 1, padding: "7px 10px", borderRadius: 7, fontSize: 12,
                        background: "rgba(255,255,255,0.04)", border: "1px solid var(--stroke)",
                        color: "var(--text)", fontFamily: "var(--font-data)"
                      }}
                    />
                    <button className="ghost-button" style={{ fontSize: 12, whiteSpace: "nowrap" }}
                      onClick={() => void handleCreateKey()}>
                      + new key
                    </button>
                  </div>

                </div>
              </section>
              )}
              <section className="panel reveal-motion">
                <div className="panel-head">
                  <div>
                    <p className="panel-kicker">security</p>
                    <h2 className="panel-title">Audit log</h2>
                  </div>
                  <span className="data-chip">{audit.length} events</span>
                </div>
                <div className="panel-body" style={{ display: "flex", flexDirection: "column", gap: 8, maxHeight: 400, overflowY: "auto" }}>
                  {audit.length === 0 ? (
                    <div className="empty-state">no audit events</div>
                  ) : (
                    audit.map(row => (
                      <div key={row.id} style={{
                        padding: "8px 12px", borderRadius: 7,
                        background: "rgba(255,255,255,0.03)", border: "1px solid var(--stroke)",
                        fontSize: 11
                      }}>
                        <div style={{ color: "var(--text)", fontFamily: "var(--font-data)", marginBottom: 2 }}>
                          {row.event_type}
                        </div>
                        <div style={{ color: "var(--faint)", fontSize: 10, marginBottom: 4 }}>
                          {row.actor_ip && <span>{row.actor_ip} · </span>}
                          {timeOnly(row.created_at)}
                        </div>
                        {row.detail && (
                          <div style={{
                            color: "rgba(124,106,247,0.8)",
                            fontSize: 10,
                            fontFamily: "var(--font-data)",
                            opacity: 0.8
                          }}>
                            {typeof row.detail === "string" ? row.detail : JSON.stringify(row.detail)}
                          </div>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </section>

              <section className="panel reveal-motion">
                <div className="panel-head">
                  <div>
                    <p className="panel-kicker">distribution</p>
                    <h2 className="panel-title">Event composition</h2>
                  </div>
                  <span className="data-chip">live</span>
                </div>
                <div className="panel-body">
                  <ResponsiveContainer width="100%" height={190}>
                    <AreaChart
                      data={[
                        { name: "benign", value: stats?.benign_events ?? 0 },
                        { name: "tunnel", value: stats?.tunnel_events ?? 0 },
                        { name: "alerts", value: stats?.open_alerts ?? 0 },
                        { name: "critical", value: stats?.critical_alerts ?? 0 },
                      ]}
                    >
                      <defs>
                        <linearGradient id="compositionFill" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#7c6af7" stopOpacity={0.72} />
                          <stop offset="100%" stopColor="#06b6d4" stopOpacity={0.06} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid stroke="rgba(255,255,255,0.06)" strokeDasharray="4 6" />
                      <XAxis dataKey="name" tick={{ fill: "rgba(216,225,245,0.7)", fontSize: 12 }} />
                      <YAxis tick={{ fill: "rgba(216,225,245,0.58)", fontSize: 12 }} width={34} />
                      <Tooltip content={<ApiTooltip />} />
                      <Area type="monotone" dataKey="value" stroke="#7c6af7" fill="url(#compositionFill)" strokeWidth={2} />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </section>
            </aside>
          </section>
        </main>
      </div>
    </>
  );
}
