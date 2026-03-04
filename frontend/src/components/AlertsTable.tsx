import type { Alert } from "../types";

const riskBadge = {
  Low:    "text-green  border-green/40",
  Medium: "text-amber  border-amber/40",
  High:   "text-danger border-danger/40",
};

export default function AlertsTable({ alerts }: { alerts: Alert[] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-xs font-mono text-text-dim border-b border-border">
            <th className="text-left py-3 px-4">TIME</th>
            <th className="text-left py-3 px-4">PERSON</th>
            <th className="text-left py-3 px-4">ZONE</th>
            <th className="text-left py-3 px-4">LOITER</th>
            <th className="text-left py-3 px-4">SCORE</th>
            <th className="text-left py-3 px-4">RISK</th>
            <th className="text-left py-3 px-4">EXPLANATION</th>
          </tr>
        </thead>
        <tbody>
          {alerts.map((a, i) => (
            <tr key={a.id ?? i}
              className="border-b border-border/50 hover:bg-bg3 transition-colors">
              <td className="py-3 px-4 font-mono text-xs text-text-dim">
                {new Date(a.timestamp).toLocaleTimeString()}
              </td>
              <td className="py-3 px-4 font-mono text-cyan">P{a.person_id}</td>
              <td className="py-3 px-4 text-text-dim">{a.zone}</td>
              <td className="py-3 px-4 font-mono text-xs">
                {a.loiter_sec?.toFixed(1) ?? "—"}s
              </td>
              <td className="py-3 px-4 font-bold text-text-bright">{a.score}</td>
              <td className="py-3 px-4">
                <span className={`text-xs font-head px-2 py-0.5 rounded border ${riskBadge[a.risk]}`}>
                  {a.risk?.toUpperCase()}
                </span>
              </td>
              <td className="py-3 px-4 text-xs text-text-dim max-w-xs truncate">
                {a.explanation}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}