import { usePolling }    from "../hooks/usePolling";
import { getAlerts }     from "../api/client";
import ThreatTrendChart  from "../components/ThreatTrendChart";

export default function History() {
  const { data } = usePolling(getAlerts, 5000);
  const alerts   = data?.alerts ?? [];

  // Count by risk
  /*const counts = alerts.reduce((acc, a) => {
    acc[a.risk] = (acc[a.risk] ?? 0) + 1;
    return acc;
  }, {} as Record<string, number>);
*/

const counts = alerts.reduce((acc, a) => {
    acc[a.risk_level] = (acc[a.risk_level] ?? 0) + 1;
    return acc;
}, {} as Record<string, number>);
  return (
    <div className="p-6 space-y-6">
      <h2 className="font-head text-2xl font-black text-text-bright tracking-wide">
        Threat History
      </h2>

      {/* Summary cards */}
      <div className="grid grid-cols-3 gap-4">
        {[
          { label: "HIGH RISK EVENTS",   value: counts["High"]   ?? 0, color: "danger" },
          { label: "MEDIUM RISK EVENTS", value: counts["Medium"] ?? 0, color: "amber"  },
          { label: "LOW RISK EVENTS",    value: counts["Low"]    ?? 0, color: "green"  },
        ].map(({ label, value, color }) => (
          <div key={label} className="bg-bg2 border border-border rounded-lg p-5">
            <div className="text-xs font-mono text-text-dim mb-2 tracking-widest">{label}</div>
            <div className={`font-head text-5xl font-black text-${color}`}>{value}</div>
          </div>
        ))}
      </div>

      {/* Trend chart */}
      <div className="bg-bg2 border border-border rounded-lg p-5">
        <div className="text-xs font-mono text-text-dim mb-4 tracking-widest">
          THREAT SCORE OVER TIME
        </div>
        <ThreatTrendChart alerts={alerts} />
      </div>

      {/* Explanation breakdown */}
      <div className="bg-bg2 border border-border rounded-lg p-5">
        <div className="text-xs font-mono text-text-dim mb-4 tracking-widest">
          RECENT ALERT EXPLANATIONS
        </div>
        <div className="space-y-2 max-h-64 overflow-y-auto">
          {[...alerts].reverse().slice(0, 20).map((a, i) => (
            <div key={i} className="flex gap-3 text-xs py-2 border-b border-border/50">
              <span className="font-mono text-text-dim shrink-0">
                {new Date(a.timestamp).toLocaleTimeString()}
              </span>
              // Lines 55-57 - change a.risk to a.risk_level
<span className={`shrink-0 font-bold
  ${a.risk_level === "High" ? "text-danger" :
    a.risk_level === "Medium" ? "text-amber" : "text-green"}`}>
  {a.risk_level}
</span>
              <span className="text-text-dim">{a.explanation}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}