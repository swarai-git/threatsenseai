import { usePolling }        from "../hooks/usePolling";
import { getCurrentStatus, getAlerts } from "../api/client";
import ThreatScoreGauge      from "../components/ThreatScoreGauge";
import ThreatFeed            from "../components/ThreatFeed";
import VideoSelector         from "../components/VideoSelector";
import ThreatTrendChart      from "../components/ThreatTrendChart";

export default function Dashboard() {
  const { data: status, error } = usePolling(getCurrentStatus, 1000);
  const { data: alertsData }    = usePolling(getAlerts, 3000);

  const alerts  = alertsData?.alerts ?? [];
  const threats = status?.threats    ?? [];

  // Highest threat score among active persons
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

  const highCount   = threats.filter(t => t.risk_level === "High").length;
  const medCount    = threats.filter(t => t.risk_level === "Medium").length;

  return (
    <div className="p-6 space-y-6">

      {/* ── Header ── */}
      <div className="flex items-start justify-between">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <span className="pulse w-2 h-2 rounded-full bg-green inline-block" />
            <span className="text-xs font-mono text-green">System Online</span>
          </div>
          <h1 className="font-head text-3xl font-black text-text-bright tracking-wide">
            Security Overview
          </h1>
          <p className="text-text-dim text-sm mt-1 font-body">
            Mode: <span className="text-cyan font-semibold uppercase">{status?.mode ?? "—"}</span>
            {status?.mode === "demo" && (
              <span className="ml-2 text-text-dim">· {status.video_file}</span>
            )}
          </p>
        </div>
        {error && (
          <div className="bg-danger/10 border border-danger/30 rounded px-4 py-2
                          text-danger text-xs font-mono">
            ⚠ Backend unreachable — {error}
          </div>
        )}
      </div>

      {/* ── Top Stats Row ── */}
      <div className="grid grid-cols-4 gap-4">
        {[
          { label: "ACTIVE PERSONS", value: status?.active_persons ?? 0, color: "cyan"   },
          { label: "HIGH RISK",      value: highCount,                   color: "danger"  },
          { label: "MEDIUM RISK",    value: medCount,                    color: "amber"   },
          { label: "TOTAL ALERTS",   value: alertsData?.count ?? 0,      color: "green"   },
        ].map(({ label, value, color }) => (
          <div key={label} className="bg-bg2 border border-border rounded-lg p-4">
            <div className="text-xs font-mono text-text-dim mb-2 tracking-widest">{label}</div>
            <div className={`font-head text-4xl font-black text-${color}`}>{value}</div>
          </div>
        ))}
      </div>

      {/* ── Main Row ── */}
      <div className="grid grid-cols-3 gap-4">

        {/* Threat Score Gauge */}
        <div className="bg-bg2 border border-border rounded-lg p-5 flex flex-col items-center justify-center">
          <div className="text-xs font-mono text-text-dim mb-4 tracking-widest self-start">
            GLOBAL THREAT SCORE
          </div>
          <ThreatScoreGauge score={topThreat.score} risk={topThreat.risk} />
        </div>

        {/* Active Threats Feed */}
        <div className="col-span-2 bg-bg2 border border-border rounded-lg p-5">
          <div className="text-xs font-mono text-text-dim mb-3 tracking-widest flex items-center justify-between">
            <span>ACTIVE THREAT FEED</span>
            <span className="text-cyan">{threats.length} DETECTED</span>
          </div>
          <ThreatFeed threats={threats} />
        </div>
      </div>

      {/* ── Bottom Row ── */}
      <div className="grid grid-cols-3 gap-4">

        {/* Video Selector */}
        <VideoSelector />

        {/* Trend Chart */}
        <div className="col-span-2 bg-bg2 border border-border rounded-lg p-5">
          <div className="text-xs font-mono text-text-dim mb-3 tracking-widest">
            THREAT SCORE TREND (LAST 30 ALERTS)
          </div>
          <ThreatTrendChart alerts={alerts} />
        </div>
      </div>
    </div>
  );
}