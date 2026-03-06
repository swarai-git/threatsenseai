import { LineChart, Line, XAxis, YAxis, Tooltip,
         ResponsiveContainer, CartesianGrid } from "recharts";
import type { Alert } from "../types";

export default function ThreatTrendChart({ alerts }: { alerts: Alert[] }) {

  const data = alerts.slice(-30).map((a, i) => ({
    time: new Date(a.timestamp).toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
    }),
    score: a.threat_score ?? 0,
    index: i,
  }));
 
  return (
    <ResponsiveContainer width="100%" height={180}>
      <LineChart data={data} margin={{ top: 10, right: 10, bottom: 0, left: -20 }}>
        <CartesianGrid stroke="#1a2a35" strokeDasharray="3 3" />

        <XAxis
          dataKey="time"
          tick={{ fill: "#5a7a8a", fontSize: 10, fontFamily: "Share Tech Mono" }}
          tickLine={false}
          interval="preserveStartEnd"
        />

        <YAxis
          domain={[0, 100]}
          tick={{ fill: "#5a7a8a", fontSize: 10, fontFamily: "Share Tech Mono" }}
          tickLine={false}
          axisLine={false}
        />

        <Tooltip
          contentStyle={{
            background: "#0d1217",
            border: "1px solid #1a2a35",
            borderRadius: 6,
            fontFamily: "Share Tech Mono",
            fontSize: 11
          }}
          labelStyle={{ color: "#00d4ff" }}
          itemStyle={{ color: "#00ff88" }}
        />

        <Line
          type="monotone"
          dataKey="score"
          stroke="#00ff88"
          strokeWidth={2}
          dot={{ r: 3, fill: "#00ff88" }}
          activeDot={{ r: 5, fill: "#ffaa00" }}
        />
      </LineChart>
    </ResponsiveContainer>
  );
}