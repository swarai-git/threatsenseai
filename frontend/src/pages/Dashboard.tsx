import { usePolling }                    from "../hooks/usePolling";
import { getCurrentStatus, getAlerts }   from "../api/client";
import ThreatScoreGauge                  from "../components/ThreatScoreGauge";
import ThreatFeed                        from "../components/ThreatFeed";
import VideoSelector                     from "../components/VideoSelector";
import ThreatTrendChart                  from "../components/ThreatTrendChart";

export default function Dashboard() {
  const { data: status, error } = usePolling(getCurrentStatus, 800);
  const { data: alertsData }    = usePolling(getAlerts, 3000);

  const alerts  = alertsData?.alerts ?? [];
  const threats = status?.threats    ?? [];

  const topThreat = threats.reduce<{ score: number; risk: "Low" | "Medium" | "High" }>(
    (m, t) => t.threat_score > m.score ? { score: t.threat_score, risk: t.risk_level } : m,
    { score: 0, risk: "Low" }
  );

  const highCount = threats.filter(t => t.risk_level === "High").length;
  const medCount  = threats.filter(t => t.risk_level === "Medium").length;

  // ── Weapon / gun / unattended — only show banners when ACTUALLY detected ──
  const gunsDetected    = threats.filter(t => t.gun_detected === true).length;
  const weaponsDetected = threats.filter(t => t.weapon_detected === true && !t.gun_detected).length;
  const unattendedCount = threats.filter(
    t => t.person_id === -1 || t.explanation?.toLowerCase().includes("unattended")
  ).length;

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

      {/* ── Weapon / Gun / Unattended banners ────────────────────
           These ONLY appear when the backend actually detects them.
           gun_detected / weapon_detected fields come from app.py per-person.
      ──────────────────────────────────────────────────────── */}
      {gunsDetected > 0 && (
        <div className="flex items-center gap-4 rounded-lg border border-danger
                        bg-danger/10 px-5 py-4 animate-pulse">
          <span className="text-3xl">🔴</span>
          <div>
            <p className="font-head font-black text-danger text-base tracking-widest">
              GUN DETECTED — ALERT SECURITY IMMEDIATELY
            </p>
            <p className="text-xs font-mono text-danger/70 mt-0.5">
              {gunsDetected} armed person{gunsDetected > 1 ? "s" : ""} · Score: {topThreat.score}
            </p>
          </div>
        </div>
      )}

      {weaponsDetected > 0 && (
        <div className="flex items-center gap-4 rounded-lg border border-orange-500
                        bg-orange-500/10 px-5 py-4">
          <span className="text-3xl">⚠️</span>
          <div>
            <p className="font-head font-black text-orange-400 text-base tracking-widest">
              WEAPON DETECTED — KNIFE / SCISSORS
            </p>
            <p className="text-xs font-mono text-orange-400/70 mt-0.5">
              {weaponsDetected} person{weaponsDetected > 1 ? "s" : ""} carrying weapon
              · Alert security personnel
            </p>
          </div>
        </div>
      )}

      {unattendedCount > 0 && (
        <div className="flex items-center gap-4 rounded-lg border border-orange-400/50
                        bg-orange-400/5 px-5 py-3">
          <span className="text-2xl">🟠</span>
          <div>
            <p className="font-head font-black text-orange-400 text-sm tracking-widest">
              UNATTENDED OBJECT DETECTED
            </p>
            <p className="text-xs font-mono text-orange-400/60 mt-0.5">
              Bag / suitcase left without owner — investigate immediately
            </p>
          </div>
        </div>
      )}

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

      {/* ── Weapon object stats — only shown when any weapon/unattended is active ── */}
      {(gunsDetected > 0 || weaponsDetected > 0 || unattendedCount > 0) && (
        <div className="grid grid-cols-3 gap-4">
          <div className={`border rounded-lg p-4
            ${gunsDetected > 0 ? "bg-danger/10 border-danger/40" : "bg-bg2 border-border"}`}>
            <div className="text-xs font-mono text-text-dim mb-2 tracking-widest">
              🔴 GUNS DETECTED
            </div>
            <div className={`font-head text-4xl font-black
              ${gunsDetected > 0 ? "text-danger animate-pulse" : "text-text-dim"}`}>
              {gunsDetected}
            </div>
          </div>

          <div className={`border rounded-lg p-4
            ${weaponsDetected > 0 ? "bg-orange-500/10 border-orange-500/40" : "bg-bg2 border-border"}`}>
            <div className="text-xs font-mono text-text-dim mb-2 tracking-widest">
              🔪 WEAPONS (KNIFE)
            </div>
            <div className={`font-head text-4xl font-black
              ${weaponsDetected > 0 ? "text-orange-400" : "text-text-dim"}`}>
              {weaponsDetected}
            </div>
          </div>

          <div className={`border rounded-lg p-4
            ${unattendedCount > 0 ? "bg-orange-400/10 border-orange-400/40" : "bg-bg2 border-border"}`}>
            <div className="text-xs font-mono text-text-dim mb-2 tracking-widest">
              🟠 UNATTENDED OBJECTS
            </div>
            <div className={`font-head text-4xl font-black
              ${unattendedCount > 0 ? "text-orange-400" : "text-text-dim"}`}>
              {unattendedCount}
            </div>
          </div>
        </div>
      )}

      {/* ── Main Row ── */}
      <div className="grid grid-cols-3 gap-4">

        {/* Threat Score Gauge */}
        <div className="bg-bg2 border border-border rounded-lg p-5
                        flex flex-col items-center justify-center gap-2">
          <div className="text-xs font-mono text-text-dim tracking-widest self-start">
            GLOBAL THREAT SCORE
          </div>

          <ThreatScoreGauge score={topThreat.score} risk={topThreat.risk} />

          {/* ── FIX: score context line below gauge ── */}
          <div className="text-center mt-1">
            {topThreat.score > 100 ? (
              <p className="text-xs font-mono text-danger">
                Score {topThreat.score} exceeds maximum threshold
              </p>
            ) : (
              <p className="text-xs font-mono text-text-dim">
                Max threshold: 100
              </p>
            )}
          </div>
        </div>

        {/* Active Threats Feed */}
        <div className="col-span-2 bg-bg2 border border-border rounded-lg p-5">
          <div className="text-xs font-mono text-text-dim mb-3 tracking-widest
                          flex items-center justify-between">
            <span>ACTIVE THREAT FEED</span>
            <span className="text-cyan">
              {threats.filter(t => t.person_id >= 0).length} DETECTED
            </span>
          </div>
          <ThreatFeed threats={threats} />
        </div>
      </div>

      {/* ── Bottom Row ── */}
      <div className="grid grid-cols-3 gap-4">
        <VideoSelector />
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