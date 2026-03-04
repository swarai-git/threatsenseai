import { BrowserRouter, Routes, Route, Link, useLocation } from "react-router-dom";
import { useState, useEffect, useRef } from "react";
import axios from "axios";
import {
  LineChart, Line, XAxis, YAxis, Tooltip,
  ResponsiveContainer, CartesianGrid
} from "recharts";


// TYPES
interface Threat {
  person_id:      number;
  bbox:           [number, number, number, number];
  in_zone:        boolean;
  loiter_seconds: number;
  threat_score:   number;
  risk_level:     "Low" | "Medium" | "High";
  explanation:    string;
}

interface Alert {
  id:          number;
  timestamp:   string;
  person_id:   number;
  zone:        string;
  loiter_sec:  number;
  score:       number;
  risk:        "Low" | "Medium" | "High";
  explanation: string;
}

interface CurrentStatus {
  mode:           "live" | "demo";
  active_persons: number;
  threats:        Threat[];
  latest_alert:   Alert | null;
  video_file:     string;
}


// API
const BASE = "http://127.0.0.1:5000";

const api = {
  getStatus: () =>
    axios.get<{ status: string; data: CurrentStatus }>(`${BASE}/current_status`)
         .then(r => r.data.data),
  getAlerts: () =>
    axios.get<{ status: string; count: number; alerts: Alert[] }>(`${BASE}/alerts`)
         .then(r => r.data),
  getVideos: () =>
    axios.get<{ status: string; videos: string[] }>(`${BASE}/videos`)
         .then(r => r.data.videos),
  setMode: (mode: "live" | "demo", video?: string) =>
    axios.post(`${BASE}/set_mode`, { mode, video }).then(r => r.data),
};


// POLLING HOOK
function usePolling<T>(fetcher: () => Promise<T>, interval = 1000) {
  const [data,    setData]    = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [error,   setError]   = useState(false);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  const run = async () => {
    try {
      setData(await fetcher());
      setError(false);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    run();
    timer.current = setInterval(run, interval);
    return () => { if (timer.current) clearInterval(timer.current); };
  }, [interval]);

  return { data, loading, error };
}

// RISK HELPERS
const riskColor = {
  Low:    "#00ff88",
  Medium: "#ffaa00",
  High:   "#ff3344",
} as const;

const riskBg = {
  Low:    "rgba(0,255,136,0.08)",
  Medium: "rgba(255,170,0,0.08)",
  High:   "rgba(255,51,68,0.08)",
} as const;

const riskBorder = {
  Low:    "rgba(0,255,136,0.25)",
  Medium: "rgba(255,170,0,0.25)",
  High:   "rgba(255,51,68,0.35)",
} as const;


// COMPONENTS

// Threat Score SVG Ring
function ThreatGauge({ score, risk }: { score: number; risk: "Low"|"Medium"|"High" }) {
  const r    = 44;
  const circ = 2 * Math.PI * r;
  const off  = circ - (score / 100) * circ;
  const col  = riskColor[risk];
  return (
    <div style={{ display:"flex", flexDirection:"column", alignItems:"center", gap:8 }}>
      <svg width="120" height="120" viewBox="0 0 120 120">
        <circle cx="60" cy="60" r={r} fill="none" stroke="#1a2a35" strokeWidth="9"/>
        <circle cx="60" cy="60" r={r} fill="none" stroke={col} strokeWidth="9"
          strokeLinecap="round"
          strokeDasharray={circ} strokeDashoffset={off}
          transform="rotate(-90 60 60)"
          style={{ transition:"stroke-dashoffset 0.8s ease, stroke 0.4s" }}/>
        <text x="60" y="56" textAnchor="middle" fill={col}
          fontSize="24" fontFamily="Orbitron,sans-serif" fontWeight="900">{score}</text>
        <text x="60" y="72" textAnchor="middle" fill="#5a7a8a"
          fontSize="8" fontFamily="Share Tech Mono,monospace" letterSpacing="1">THREAT SCORE</text>
      </svg>
      <span style={{ fontFamily:"Orbitron,sans-serif", fontSize:11, color:col,
                     letterSpacing:3, fontWeight:700 }}>{risk.toUpperCase()} RISK</span>
    </div>
  );
}

// Stat Card
function StatCard({ label, value, color }: { label:string; value:number; color:string }) {
  return (
    <div style={{ background:"#0d1217", border:"1px solid #1a2a35", borderRadius:10, padding:"16px 20px" }}>
      <div style={{ fontFamily:"Share Tech Mono,monospace", fontSize:10, color:"#5a7a8a",
                    letterSpacing:2, marginBottom:8 }}>{label}</div>
      <div style={{ fontFamily:"Orbitron,sans-serif", fontSize:36, fontWeight:900, color }}>{value}</div>
    </div>
  );
}

// Threat Feed Row
function ThreatRow({ t }: { t: Threat }) {
  const col = riskColor[t.risk_level];
  return (
    <div style={{
      background: riskBg[t.risk_level],
      border: `1px solid ${riskBorder[t.risk_level]}`,
      borderRadius: 8, padding:"12px 16px",
      display:"flex", alignItems:"flex-start", gap:12, marginBottom:8,
    }}>
      <span style={{
        fontFamily:"Orbitron,sans-serif", fontSize:10, fontWeight:700,
        color: col, border:`1px solid ${riskBorder[t.risk_level]}`,
        borderRadius:4, padding:"2px 8px", whiteSpace:"nowrap", marginTop:2,
        background: riskBg[t.risk_level],
      }}>{t.risk_level.toUpperCase()}</span>

      <div style={{ flex:1, minWidth:0 }}>
        <div style={{ display:"flex", gap:12, alignItems:"center", marginBottom:4, flexWrap:"wrap" }}>
          <span style={{ fontFamily:"Share Tech Mono,monospace", fontSize:13, color:"#00d4ff" }}>
            P{t.person_id}
          </span>
          <span style={{ fontSize:12, color:"#5a7a8a" }}>
            Score: <strong style={{ color:"#e8f4ff" }}>{t.threat_score}</strong>
          </span>
          {t.in_zone && (
            <span style={{ fontSize:11, color:"#ff3344", fontFamily:"Share Tech Mono,monospace" }}>
              ⚠ IN ZONE
            </span>
          )}
          {t.loiter_seconds > 0 && (
            <span style={{ fontSize:11, color:"#ffaa00", fontFamily:"Share Tech Mono,monospace" }}>
              Loiter: {t.loiter_seconds.toFixed(0)}s
            </span>
          )}
        </div>
        <p style={{ fontSize:12, color:"#5a7a8a", margin:0,
                    overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>
          {t.explanation}
        </p>
      </div>
    </div>
  );
}

// Video Selector
function VideoSelector() {
  const [videos,  setVideos]  = useState<string[]>([]);
  const [current, setCurrent] = useState("demo1.mp4");
  const [busy,    setBusy]    = useState(false);

  useEffect(() => { api.getVideos().then(setVideos); }, []);

  const switchTo = async (mode: "live"|"demo", video?: string) => {
    setBusy(true);
    try { await api.setMode(mode, video); setCurrent(video ?? "LIVE"); }
    finally { setBusy(false); }
  };

  return (
    <div style={{ background:"#0d1217", border:"1px solid #1a2a35", borderRadius:10, padding:16 }}>
      <div style={{ fontFamily:"Share Tech Mono,monospace", fontSize:10, color:"#5a7a8a",
                    letterSpacing:2, marginBottom:12 }}>VIDEO SOURCE</div>

      <button onClick={() => switchTo("live")} disabled={busy}
        style={{
          width:"100%", marginBottom:8, padding:"9px 0", borderRadius:6, cursor:"pointer",
          fontFamily:"Orbitron,sans-serif", fontSize:11, fontWeight:700, letterSpacing:2,
          background: current==="LIVE" ? "#00ff88" : "transparent",
          color:      current==="LIVE" ? "#080c0f"  : "#00ff88",
          border:     current==="LIVE" ? "none" : "1px solid rgba(0,255,136,0.35)",
          transition: "all 0.2s",
        }}>● WEBCAM LIVE</button>

      <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:6 }}>
        {videos.map(v => (
          <button key={v} onClick={() => switchTo("demo", v)} disabled={busy}
            style={{
              padding:"8px 0", borderRadius:6, cursor:"pointer",
              fontFamily:"Share Tech Mono,monospace", fontSize:11,
              background: current===v ? "rgba(0,212,255,0.12)" : "transparent",
              color:      current===v ? "#00d4ff" : "#5a7a8a",
              border:     current===v ? "1px solid rgba(0,212,255,0.5)" : "1px solid #1a2a35",
              transition: "all 0.2s",
            }}>{v.replace(".mp4","")}</button>
        ))}
      </div>

      {busy && (
        <div style={{ marginTop:8, textAlign:"center", fontFamily:"Share Tech Mono,monospace",
                      fontSize:11, color:"#ffaa00" }}>SWITCHING...</div>
      )}
    </div>
  );
}

// Alerts Table
function AlertsTable({ alerts }: { alerts: Alert[] }) {
  if (!alerts.length) return (
    <div style={{ padding:40, textAlign:"center", fontFamily:"Share Tech Mono,monospace",
                  fontSize:12, color:"#5a7a8a" }}>NO ALERTS RECORDED YET</div>
  );
  return (
    <div style={{ overflowX:"auto" }}>
      <table style={{ width:"100%", borderCollapse:"collapse", fontSize:13 }}>
        <thead>
          <tr style={{ borderBottom:"1px solid #1a2a35" }}>
            {["TIME","PERSON","ZONE","LOITER","SCORE","RISK","EXPLANATION"].map(h => (
              <th key={h} style={{ padding:"10px 14px", textAlign:"left",
                fontFamily:"Share Tech Mono,monospace", fontSize:10,
                color:"#5a7a8a", letterSpacing:1, fontWeight:400 }}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {alerts.map((a, i) => (
            <tr key={a.id ?? i}
              style={{ borderBottom:"1px solid rgba(26,42,53,0.5)" }}
              onMouseEnter={e => (e.currentTarget.style.background = "#111820")}
              onMouseLeave={e => (e.currentTarget.style.background = "transparent")}>
              <td style={{ padding:"10px 14px", fontFamily:"Share Tech Mono,monospace",
                           fontSize:11, color:"#5a7a8a" }}>
                {new Date(a.timestamp).toLocaleTimeString()}
              </td>
              <td style={{ padding:"10px 14px", fontFamily:"Share Tech Mono,monospace",
                           color:"#00d4ff" }}>P{a.person_id}</td>
              <td style={{ padding:"10px 14px", color:"#5a7a8a" }}>{a.zone}</td>
              <td style={{ padding:"10px 14px", fontFamily:"Share Tech Mono,monospace",
                           fontSize:11 }}>{a.loiter_sec?.toFixed(1) ?? "—"}s</td>
              <td style={{ padding:"10px 14px", fontFamily:"Orbitron,sans-serif",
                           fontWeight:700, color:"#e8f4ff" }}>{a.score}</td>
              <td style={{ padding:"10px 14px" }}>
                <span style={{
                  fontFamily:"Orbitron,sans-serif", fontSize:9, fontWeight:700,
                  color: riskColor[a.risk], border:`1px solid ${riskBorder[a.risk]}`,
                  borderRadius:4, padding:"2px 7px",
                }}>{a.risk?.toUpperCase()}</span>
              </td>
              <td style={{ padding:"10px 14px", fontSize:11, color:"#5a7a8a",
                           maxWidth:260, overflow:"hidden", textOverflow:"ellipsis",
                           whiteSpace:"nowrap" }}>{a.explanation}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// NAVBAR
function Navbar() {
  const { pathname } = useLocation();
  const links = [
    { to:"/",        label:"Dashboard" },
    { to:"/live",    label:"Live View" },
    { to:"/alerts",  label:"Alerts"    },
    { to:"/history", label:"History"   },
  ];

  return (
    <nav style={{
      display:"flex", alignItems:"center", justifyContent:"space-between",
      padding:"12px 24px", background:"#0d1217",
      borderBottom:"1px solid #1a2a35", position:"sticky", top:0, zIndex:100,
    }}>
      {/* Logo */}
      <div style={{ display:"flex", alignItems:"center", gap:10 }}>
        <div style={{ width:32, height:32, border:"2px solid #00ff88", borderRadius:6,
                      display:"flex", alignItems:"center", justifyContent:"center" }}>
          <div style={{ width:12, height:12, background:"#00ff88", borderRadius:3 }}/>
        </div>
        <span style={{ fontFamily:"Orbitron,sans-serif", fontSize:16, fontWeight:900,
                       letterSpacing:3, color:"#00ff88" }}>
          THREAT<span style={{ color:"#00d4ff" }}>SENSE</span>
          <span style={{ color:"#5a7a8a", fontWeight:400, fontSize:10, marginLeft:6 }}>AI</span>
        </span>
      </div>

      {/* Links */}
      <div style={{ display:"flex", gap:4 }}>
        {links.map(({ to, label }) => (
          <Link key={to} to={to} style={{
            padding:"6px 16px", borderRadius:6, textDecoration:"none",
            fontFamily:"Rajdhani,sans-serif", fontSize:14, fontWeight:600,
            letterSpacing:1, transition:"all 0.2s",
            background: pathname === to ? "#00ff88" : "transparent",
            color:      pathname === to ? "#080c0f"  : "#5a7a8a",
          }}
          onMouseEnter={e => { if(pathname!==to) (e.target as HTMLElement).style.color="#00ff88"; }}
          onMouseLeave={e => { if(pathname!==to) (e.target as HTMLElement).style.color="#5a7a8a"; }}>
            {label}
          </Link>
        ))}
      </div>

      {/* Status */}
      <div style={{ display:"flex", alignItems:"center", gap:8,
                    fontFamily:"Share Tech Mono,monospace", fontSize:12 }}>
        <span style={{ width:8, height:8, borderRadius:"50%", background:"#00ff88",
                       display:"inline-block", animation:"pulse 1.5s infinite" }}/>
        <span style={{ color:"#00ff88" }}>SYSTEM ONLINE</span>
        <span style={{ color:"#5a7a8a", marginLeft:12 }}>Admin User</span>
      </div>
    </nav>
  );
}


// PAGES
function Dashboard() {
  const { data: status, error } = usePolling(api.getStatus, 1000);
  const { data: alertsData }    = usePolling(api.getAlerts, 3000);

  const threats = status?.threats ?? [];
  const alerts  = alertsData?.alerts ?? [];

   const topThreat = threats.reduce<{
   score: number;
   risk: "Low" | "Medium" | "High";
  }>(
  (m, t) =>
    t.threat_score > m.score
      ? { score: t.threat_score, risk: t.risk_level }
      : m,
  { score: 0, risk: "Low" }
 );

  const highCount = threats.filter(t => t.risk_level === "High").length;
  const medCount  = threats.filter(t => t.risk_level === "Medium").length;

  const trendData = alerts.slice(-20).map((a, i) => ({
    i, score: a.score,
    time: new Date(a.timestamp).toLocaleTimeString([], { hour:"2-digit", minute:"2-digit" }),
  }));

  return (
    <div style={{ padding:24, maxWidth:1400, margin:"0 auto" }}>

      {/* Header */}
      <div style={{ display:"flex", justifyContent:"space-between", alignItems:"flex-start", marginBottom:24 }}>
        <div>
          <div style={{ display:"flex", alignItems:"center", gap:8, marginBottom:6 }}>
            <span style={{ width:8, height:8, borderRadius:"50%", background:"#00ff88",
                           display:"inline-block", animation:"pulse 1.5s infinite" }}/>
            <span style={{ fontFamily:"Share Tech Mono,monospace", fontSize:11,
                           color:"#00ff88", letterSpacing:2 }}>SYSTEM ONLINE</span>
          </div>
          <h1 style={{ fontFamily:"Orbitron,sans-serif", fontSize:28, fontWeight:900,
                       color:"#e8f4ff", letterSpacing:2, margin:0 }}>Security Overview</h1>
          <p style={{ color:"#5a7a8a", fontSize:14, marginTop:4, fontFamily:"Rajdhani,sans-serif" }}>
            Mode:{" "}
            <span style={{ color:"#00d4ff", fontWeight:600 }}>
              {status?.mode?.toUpperCase() ?? "—"}
            </span>
            {status?.mode === "demo" && (
              <span style={{ color:"#5a7a8a" }}> · {status.video_file}</span>
            )}
          </p>
        </div>
        {error && (
          <div style={{ background:"rgba(255,51,68,0.1)", border:"1px solid rgba(255,51,68,0.3)",
                        borderRadius:8, padding:"10px 16px", color:"#ff3344",
                        fontFamily:"Share Tech Mono,monospace", fontSize:12 }}>
            ⚠ Backend unreachable — is app.py running?
          </div>
        )}
      </div>

      {/* Stat Row */}
      <div style={{ display:"grid", gridTemplateColumns:"repeat(4,1fr)", gap:16, marginBottom:20 }}>
        <StatCard label="ACTIVE PERSONS" value={status?.active_persons ?? 0} color="#00d4ff"/>
        <StatCard label="HIGH RISK"      value={highCount}                   color="#ff3344"/>
        <StatCard label="MEDIUM RISK"    value={medCount}                    color="#ffaa00"/>
        <StatCard label="TOTAL ALERTS"   value={alertsData?.count ?? 0}      color="#00ff88"/>
      </div>

      {/* Main row */}
      <div style={{ display:"grid", gridTemplateColumns:"200px 1fr", gap:16, marginBottom:20 }}>
        {/* Gauge */}
        <div style={{ background:"#0d1217", border:"1px solid #1a2a35", borderRadius:10,
                      padding:20, display:"flex", flexDirection:"column",
                      alignItems:"center", justifyContent:"center" }}>
          <div style={{ fontFamily:"Share Tech Mono,monospace", fontSize:10, color:"#5a7a8a",
                        letterSpacing:2, marginBottom:16, alignSelf:"flex-start" }}>GLOBAL THREAT</div>
          <ThreatGauge score={topThreat.score} risk={topThreat.risk}/>
        </div>

        {/* Threat Feed */}
        <div style={{ background:"#0d1217", border:"1px solid #1a2a35", borderRadius:10, padding:20 }}>
          <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center",
                        marginBottom:14 }}>
            <span style={{ fontFamily:"Share Tech Mono,monospace", fontSize:10,
                           color:"#5a7a8a", letterSpacing:2 }}>ACTIVE THREAT FEED</span>
            <span style={{ fontFamily:"Share Tech Mono,monospace", fontSize:11, color:"#00d4ff" }}>
              {threats.length} DETECTED
            </span>
          </div>
          {threats.length === 0 ? (
            <div style={{ padding:"24px 0", textAlign:"center",
                          fontFamily:"Share Tech Mono,monospace", fontSize:12, color:"#5a7a8a" }}>
              NO ACTIVE THREATS DETECTED
            </div>
          ) : threats.map(t => <ThreatRow key={t.person_id} t={t}/>)}
        </div>
      </div>

      {/* Bottom row */}
      <div style={{ display:"grid", gridTemplateColumns:"220px 1fr", gap:16 }}>
        <VideoSelector/>

        {/* Trend Chart */}
        <div style={{ background:"#0d1217", border:"1px solid #1a2a35", borderRadius:10, padding:20 }}>
          <div style={{ fontFamily:"Share Tech Mono,monospace", fontSize:10, color:"#5a7a8a",
                        letterSpacing:2, marginBottom:14 }}>THREAT SCORE TREND</div>
          {trendData.length < 2 ? (
            <div style={{ height:160, display:"flex", alignItems:"center", justifyContent:"center",
                          fontFamily:"Share Tech Mono,monospace", fontSize:12, color:"#5a7a8a" }}>
              Waiting for alert data...
            </div>
          ) : (
            <ResponsiveContainer width="100%" height={160}>
              <LineChart data={trendData} margin={{ top:5, right:10, bottom:0, left:-20 }}>
                <CartesianGrid stroke="#1a2a35" strokeDasharray="3 3"/>
                <XAxis dataKey="time"
                  tick={{ fill:"#5a7a8a", fontSize:10, fontFamily:"Share Tech Mono,monospace" }}
                  tickLine={false} interval="preserveStartEnd"/>
                <YAxis domain={[0,100]}
                  tick={{ fill:"#5a7a8a", fontSize:10, fontFamily:"Share Tech Mono,monospace" }}
                  tickLine={false} axisLine={false}/>
                <Tooltip
                  contentStyle={{ background:"#0d1217", border:"1px solid #1a2a35",
                                  borderRadius:6, fontFamily:"Share Tech Mono,monospace", fontSize:11 }}
                  labelStyle={{ color:"#00d4ff" }} itemStyle={{ color:"#00ff88" }}/>
                <Line type="monotone" dataKey="score" stroke="#00ff88" strokeWidth={2}
                  dot={{ r:3, fill:"#00ff88" }} activeDot={{ r:5, fill:"#ffaa00" }}/>
              </LineChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>
    </div>
  );
}

// ── LIVE VIEW ──
function LiveView() {
  const { data: status } = usePolling(api.getStatus, 800);
  const threats = status?.threats ?? [];

  const stats = [
    { label:"Active Persons", value: status?.active_persons ?? 0, color:"#00d4ff" },
    { label:"High Risk",      value: threats.filter(t=>t.risk_level==="High").length,   color:"#ff3344" },
    { label:"In Zone",        value: threats.filter(t=>t.in_zone).length,               color:"#ffaa00" },
    { label:"Loitering",      value: threats.filter(t=>t.loiter_seconds>0).length,      color:"#00ff88" },
  ];

  return (
    <div style={{ padding:24, maxWidth:1400, margin:"0 auto" }}>
      <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:20 }}>
        <h2 style={{ fontFamily:"Orbitron,sans-serif", fontSize:24, fontWeight:900,
                     color:"#e8f4ff", letterSpacing:2, margin:0 }}>Live View</h2>
        <div style={{ display:"flex", alignItems:"center", gap:8,
                      fontFamily:"Share Tech Mono,monospace", fontSize:12, color:"#00ff88" }}>
          <span style={{ width:8, height:8, borderRadius:"50%", background:"#00ff88",
                         display:"inline-block", animation:"pulse 1.5s infinite" }}/>
          REAL-TIME — {status?.active_persons ?? 0} PERSONS
        </div>
      </div>

      <div style={{ display:"grid", gridTemplateColumns:"1fr 280px", gap:16 }}>
        {/* Left */}
        <div style={{ display:"flex", flexDirection:"column", gap:16 }}>

          {/* Camera Panel */}
          <div style={{ background:"#0d1217", border:"1px solid #1a2a35", borderRadius:10,
                        overflow:"hidden" }}>
            <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center",
                          padding:"10px 16px", borderBottom:"1px solid #1a2a35" }}>
              <div style={{ display:"flex", alignItems:"center", gap:8 }}>
                <span style={{ width:8, height:8, borderRadius:"50%", background:"#ff3344",
                               display:"inline-block", animation:"pulse 1.5s infinite" }}/>
                <span style={{ fontFamily:"Share Tech Mono,monospace", fontSize:13, color:"#e8f4ff" }}>
                  {status?.mode === "live" ? "WEBCAM — LIVE" : `FILE: ${status?.video_file ?? "—"}`}
                </span>
              </div>
              <span style={{ fontFamily:"Share Tech Mono,monospace", fontSize:11, color:"#5a7a8a" }}>
                MODE: {status?.mode?.toUpperCase() ?? "—"}
              </span>
            </div>

            {/* Feed placeholder */}
            <div style={{ height:260, background:"#080c0f", display:"flex",
                          flexDirection:"column", alignItems:"center", justifyContent:"center", gap:12 }}>
              <div style={{ width:64, height:64, border:"2px solid rgba(0,255,136,0.3)",
                            borderRadius:"50%", display:"flex", alignItems:"center", justifyContent:"center" }}>
                <div style={{ width:24, height:24, border:"2px solid #00ff88",
                              borderRadius:"50%", animation:"pulse 1.5s infinite" }}/>
              </div>
              <p style={{ fontFamily:"Share Tech Mono,monospace", fontSize:11, color:"#5a7a8a",
                          textAlign:"center", lineHeight:1.8, margin:0 }}>
                OpenCV detection window running separately.<br/>
                Dashboard shows real-time AI analysis.
              </p>
              <span style={{ fontFamily:"Share Tech Mono,monospace", fontSize:11, color:"#00d4ff" }}>
                ● http://127.0.0.1:5000 CONNECTED
              </span>
            </div>
          </div>

          {/* Detection Results */}
          <div style={{ background:"#0d1217", border:"1px solid #1a2a35", borderRadius:10, padding:20 }}>
            <div style={{ fontFamily:"Share Tech Mono,monospace", fontSize:10, color:"#5a7a8a",
                          letterSpacing:2, marginBottom:14 }}>DETECTION RESULTS — FRAME ANALYSIS</div>
            {threats.length === 0 ? (
              <div style={{ padding:"20px 0", textAlign:"center",
                            fontFamily:"Share Tech Mono,monospace", fontSize:12, color:"#5a7a8a" }}>
                NO ACTIVE THREATS
              </div>
            ) : threats.map(t => <ThreatRow key={t.person_id} t={t}/>)}
          </div>
        </div>

        {/* Right */}
        <div style={{ display:"flex", flexDirection:"column", gap:16 }}>

          {/* Live Stats */}
          <div style={{ background:"#0d1217", border:"1px solid #1a2a35", borderRadius:10, padding:16 }}>
            <div style={{ fontFamily:"Share Tech Mono,monospace", fontSize:10, color:"#5a7a8a",
                          letterSpacing:2, marginBottom:14 }}>LIVE ANALYTICS</div>
            {stats.map(({ label, value, color }) => (
              <div key={label} style={{ display:"flex", justifyContent:"space-between",
                                        alignItems:"center", borderBottom:"1px solid #1a2a35",
                                        paddingBottom:10, marginBottom:10 }}>
                <span style={{ fontFamily:"Share Tech Mono,monospace", fontSize:11, color:"#5a7a8a" }}>
                  {label}
                </span>
                <span style={{ fontFamily:"Orbitron,sans-serif", fontSize:22,
                               fontWeight:900, color }}>{value}</span>
              </div>
            ))}
          </div>

          <VideoSelector/>

          {/* Latest Alert */}
          {status?.latest_alert && (
            <div style={{ background:"rgba(255,51,68,0.05)", border:"1px solid rgba(255,51,68,0.3)",
                          borderRadius:10, padding:16 }}>
              <div style={{ fontFamily:"Share Tech Mono,monospace", fontSize:10, color:"#ff3344",
                            letterSpacing:2, marginBottom:10 }}>LATEST ALERT</div>
              <p style={{ fontSize:12, color:"#5a7a8a", lineHeight:1.6, margin:0, marginBottom:10 }}>
                {status.latest_alert.explanation}
              </p>
              <div style={{ fontFamily:"Orbitron,sans-serif", fontSize:32,
                            fontWeight:900, color:"#ff3344" }}>
                {status.latest_alert.score}
                <span style={{ fontSize:12, color:"#5a7a8a",
                               fontFamily:"Share Tech Mono,monospace", marginLeft:6 }}>/100</span>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ── ALERTS PAGE ──
function AlertsPage() {
  const { data, loading } = usePolling(api.getAlerts, 3000);
  const alerts = [...(data?.alerts ?? [])].reverse();
  const high   = alerts.filter(a => a.risk === "High").length;
  const med    = alerts.filter(a => a.risk === "Medium").length;

  return (
    <div style={{ padding:24, maxWidth:1400, margin:"0 auto" }}>
      <div style={{ display:"flex", justifyContent:"space-between", alignItems:"flex-start", marginBottom:24 }}>
        <div>
          <h2 style={{ fontFamily:"Orbitron,sans-serif", fontSize:24, fontWeight:900,
                       color:"#e8f4ff", letterSpacing:2, margin:0 }}>Alert History</h2>
          <p style={{ color:"#5a7a8a", fontSize:14, marginTop:4 }}>
            Total: <span style={{ color:"#00d4ff", fontWeight:700 }}>{data?.count ?? 0}</span> events logged
          </p>
        </div>
        <div style={{ display:"flex", gap:10 }}>
          {[
            { label:`${high} HIGH`,  color:"#ff3344", bg:"rgba(255,51,68,0.08)"  },
            { label:`${med} MED`,    color:"#ffaa00", bg:"rgba(255,170,0,0.08)"  },
          ].map(({ label, color, bg }) => (
            <span key={label} style={{
              padding:"6px 14px", borderRadius:6,
              border:`1px solid ${color}55`, background:bg,
              fontFamily:"Share Tech Mono,monospace", fontSize:12, color,
            }}>{label}</span>
          ))}
        </div>
      </div>

      <div style={{ background:"#0d1217", border:"1px solid #1a2a35", borderRadius:10 }}>
        {loading ? (
          <div style={{ padding:40, textAlign:"center", fontFamily:"Share Tech Mono,monospace",
                        fontSize:12, color:"#5a7a8a" }}>LOADING ALERTS...</div>
        ) : <AlertsTable alerts={alerts}/>}
      </div>
    </div>
  );
}

// ── HISTORY PAGE ──
function HistoryPage() {
  const { data } = usePolling(api.getAlerts, 5000);
  const alerts   = data?.alerts ?? [];

  const counts = alerts.reduce((acc, a) => {
    acc[a.risk] = (acc[a.risk] ?? 0) + 1;
    return acc;
  }, {} as Record<string, number>);

  const trendData = alerts.slice(-40).map((a, i) => ({
    i, score: a.score,
    time: new Date(a.timestamp).toLocaleTimeString([], { hour:"2-digit", minute:"2-digit" }),
  }));

  return (
    <div style={{ padding:24, maxWidth:1400, margin:"0 auto" }}>
      <h2 style={{ fontFamily:"Orbitron,sans-serif", fontSize:24, fontWeight:900,
                   color:"#e8f4ff", letterSpacing:2, margin:0, marginBottom:24 }}>Threat History</h2>

      <div style={{ display:"grid", gridTemplateColumns:"repeat(3,1fr)", gap:16, marginBottom:20 }}>
        <StatCard label="HIGH RISK EVENTS"   value={counts["High"]   ?? 0} color="#ff3344"/>
        <StatCard label="MEDIUM RISK EVENTS" value={counts["Medium"] ?? 0} color="#ffaa00"/>
        <StatCard label="LOW RISK EVENTS"    value={counts["Low"]    ?? 0} color="#00ff88"/>
      </div>

      <div style={{ background:"#0d1217", border:"1px solid #1a2a35", borderRadius:10,
                    padding:20, marginBottom:16 }}>
        <div style={{ fontFamily:"Share Tech Mono,monospace", fontSize:10, color:"#5a7a8a",
                      letterSpacing:2, marginBottom:14 }}>THREAT SCORE OVER TIME</div>
        {trendData.length < 2 ? (
          <div style={{ height:180, display:"flex", alignItems:"center", justifyContent:"center",
                        fontFamily:"Share Tech Mono,monospace", fontSize:12, color:"#5a7a8a" }}>
            Waiting for alert data...
          </div>
        ) : (
          <ResponsiveContainer width="100%" height={180}>
            <LineChart data={trendData} margin={{ top:5, right:10, bottom:0, left:-20 }}>
              <CartesianGrid stroke="#1a2a35" strokeDasharray="3 3"/>
              <XAxis dataKey="time"
                tick={{ fill:"#5a7a8a", fontSize:10, fontFamily:"Share Tech Mono,monospace" }}
                tickLine={false} interval="preserveStartEnd"/>
              <YAxis domain={[0,100]}
                tick={{ fill:"#5a7a8a", fontSize:10, fontFamily:"Share Tech Mono,monospace" }}
                tickLine={false} axisLine={false}/>
              <Tooltip
                contentStyle={{ background:"#0d1217", border:"1px solid #1a2a35",
                                borderRadius:6, fontFamily:"Share Tech Mono,monospace", fontSize:11 }}
                labelStyle={{ color:"#00d4ff" }} itemStyle={{ color:"#00ff88" }}/>
              <Line type="monotone" dataKey="score" stroke="#00ff88" strokeWidth={2}
                dot={{ r:3, fill:"#00ff88" }} activeDot={{ r:5, fill:"#ffaa00" }}/>
            </LineChart>
          </ResponsiveContainer>
        )}
      </div>

      {/* Explanation Log */}
      <div style={{ background:"#0d1217", border:"1px solid #1a2a35", borderRadius:10, padding:20 }}>
        <div style={{ fontFamily:"Share Tech Mono,monospace", fontSize:10, color:"#5a7a8a",
                      letterSpacing:2, marginBottom:14 }}>RECENT ALERT EXPLANATIONS</div>
        <div style={{ maxHeight:280, overflowY:"auto" }}>
          {[...alerts].reverse().slice(0,20).map((a, i) => (
            <div key={i} style={{ display:"flex", gap:12, fontSize:12, padding:"8px 0",
                                  borderBottom:"1px solid rgba(26,42,53,0.5)" }}>
              <span style={{ fontFamily:"Share Tech Mono,monospace", color:"#5a7a8a",
                             whiteSpace:"nowrap", fontSize:11 }}>
                {new Date(a.timestamp).toLocaleTimeString()}
              </span>
              <span style={{ fontWeight:700, whiteSpace:"nowrap",
                             color: riskColor[a.risk] }}>{a.risk}</span>
              <span style={{ color:"#5a7a8a" }}>{a.explanation}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}


// ROOT APP
export default function App() {
  return (
    <>
      {/* Google Fonts */}
      <link rel="preconnect" href="https://fonts.googleapis.com"/>
      <link href="https://fonts.googleapis.com/css2?family=Share+Tech+Mono&family=Rajdhani:wght@400;500;600;700&family=Orbitron:wght@400;700;900&display=swap"
            rel="stylesheet"/>

      {/* Global styles injected inline to avoid needing tailwind */}
      <style>{`
        * { margin:0; padding:0; box-sizing:border-box; }
        body {
          background:#080c0f; color:#c8dde8;
          font-family:'Rajdhani',sans-serif; min-height:100vh;
        }
        body::before {
          content:''; position:fixed; inset:0; pointer-events:none; z-index:9999;
          background: repeating-linear-gradient(0deg, transparent, transparent 2px,
            rgba(0,255,136,0.012) 2px, rgba(0,255,136,0.012) 4px);
        }
        @keyframes pulse {
          0%,100% { opacity:1; } 50% { opacity:0.25; }
        }
        ::-webkit-scrollbar { width:6px; }
        ::-webkit-scrollbar-track { background:#0d1217; }
        ::-webkit-scrollbar-thumb { background:#1a2a35; border-radius:3px; }
        a { text-decoration:none; }
      `}</style>

      <BrowserRouter>
        <Navbar/>
        <Routes>
          <Route path="/"        element={<Dashboard  />}/>
          <Route path="/live"    element={<LiveView   />}/>
          <Route path="/alerts"  element={<AlertsPage />}/>
          <Route path="/history" element={<HistoryPage/>}/>
        </Routes>
      </BrowserRouter>
    </>
  );
}