import type { Threat } from "../types";

const riskStyle = {
  Low:    "text-green  bg-green/10  border-green/30",
  Medium: "text-amber  bg-amber/10  border-amber/30",
  High:   "text-danger bg-danger/10 border-danger/30",
};

export default function ThreatFeed({ threats }: { threats: Threat[] }) {
  if (!threats.length) return (
    <div className="text-center text-text-dim font-mono text-xs py-8">
      NO ACTIVE THREATS DETECTED
    </div>
  );

  return (
    <div className="space-y-2">
      {threats.map(t => (
        <div key={t.person_id}
          className={`rounded border px-4 py-3 flex items-start gap-4
            ${t.risk_level === "High" ? "border-danger/40 bg-danger/5" :
              t.risk_level === "Medium" ? "border-amber/30 bg-amber/5" :
              "border-border bg-bg3"}`}>

          {/* Risk badge */}
          <span className={`text-xs font-head px-2 py-0.5 rounded border font-bold shrink-0
            ${riskStyle[t.risk_level]}`}>
            {t.risk_level.toUpperCase()}
          </span>

          {/* Details */}
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-3 mb-1">
              <span className="font-mono text-sm text-cyan">P{t.person_id}</span>
              <span className="text-xs text-text-dim">
                Score: <span className="text-text-bright font-bold">{t.threat_score}</span>
              </span>
              {t.in_zone && (
                <span className="text-xs text-danger font-mono">⚠ IN ZONE</span>
              )}
              {t.loiter_seconds > 0 && (
                <span className="text-xs text-amber font-mono">
                  Loiter: {t.loiter_seconds.toFixed(0)}s
                </span>
              )}
            </div>
            <p className="text-xs text-text-dim leading-relaxed truncate">
              {t.explanation}
            </p>
          </div>
        </div>
      ))}
    </div>
  );
}