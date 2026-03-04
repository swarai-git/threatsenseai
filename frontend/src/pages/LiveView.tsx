import { usePolling }       from "../hooks/usePolling";
import { getCurrentStatus } from "../api/client";
import ThreatFeed           from "../components/ThreatFeed";
import VideoSelector        from "../components/VideoSelector";

export default function LiveView() {
  const { data: status } = usePolling(getCurrentStatus, 800);
  const threats = status?.threats ?? [];

  return (
    <div className="p-6 space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="font-head text-2xl font-black text-text-bright tracking-wide">
          Live View
        </h2>
        <div className="flex items-center gap-2 text-xs font-mono text-green">
          <span className="pulse w-2 h-2 rounded-full bg-green inline-block" />
          REAL-TIME — {status?.active_persons ?? 0} PERSONS
        </div>
      </div>

      <div className="grid grid-cols-3 gap-4">
        {/* Main Panel */}
        <div className="col-span-2 space-y-4">

          {/* Camera Feed Placeholder */}
          <div className="bg-bg2 border border-border rounded-lg overflow-hidden">
            <div className="flex items-center justify-between px-4 py-2 border-b border-border">
              <div className="flex items-center gap-2">
                <span className="pulse w-2 h-2 rounded-full bg-danger inline-block" />
                <span className="font-mono text-sm text-text-bright">
                  {status?.mode === "live" ? "WEBCAM — LIVE" : `FILE: ${status?.video_file}`}
                </span>
              </div>
              <span className="text-xs font-mono text-text-dim">
                MODE: {status?.mode?.toUpperCase()}
              </span>
            </div>

            {/* Feed area — OpenCV window runs separately, this shows stats */}
            <div className="relative bg-bg h-72 flex flex-col items-center justify-center gap-3">
              <div className="w-16 h-16 border-2 border-green/30 rounded-full flex items-center justify-center">
                <div className="w-6 h-6 border-2 border-green rounded-full pulse" />
              </div>
              <p className="font-mono text-xs text-text-dim text-center px-8">
                OpenCV detection window is running separately.<br />
                This dashboard shows real-time threat data from the backend.
              </p>
              <p className="font-mono text-xs text-cyan">
                http://127.0.0.1:5000 ● CONNECTED
              </p>
            </div>
          </div>

          {/* Active Threat Cards */}
          <div className="bg-bg2 border border-border rounded-lg p-4">
            <div className="text-xs font-mono text-text-dim mb-3 tracking-widest">
              DETECTION RESULTS — FRAME ANALYSIS
            </div>
            <ThreatFeed threats={threats} />
          </div>
        </div>

        {/* Right Panel */}
        <div className="space-y-4">
          {/* Live Stats */}
          <div className="bg-bg2 border border-border rounded-lg p-4 space-y-3">
            <div className="text-xs font-mono text-text-dim tracking-widest">LIVE ANALYTICS</div>
            {[
              { label: "Active Persons", value: status?.active_persons ?? 0,   color: "cyan"   },
              { label: "High Risk",      value: threats.filter(t => t.risk_level === "High").length,   color: "danger" },
              { label: "In Zone",        value: threats.filter(t => t.in_zone).length,  color: "amber"  },
              { label: "Loitering",      value: threats.filter(t => t.loiter_seconds > 0).length, color: "green"  },
            ].map(({ label, value, color }) => (
              <div key={label} className="flex justify-between items-center border-b border-border pb-2">
                <span className="text-xs font-mono text-text-dim">{label}</span>
                <span className={`font-head text-xl font-bold text-${color}`}>{value}</span>
              </div>
            ))}
          </div>

          {/* Video Switcher */}
          <VideoSelector />

          {/* Latest Alert */}
          {status?.latest_alert && (
            <div className="bg-danger/5 border border-danger/30 rounded-lg p-4">
              <div className="text-xs font-mono text-danger mb-2 tracking-widest">
                LATEST ALERT
              </div>
              <p className="text-xs font-mono text-text-dim leading-relaxed">
                {status.latest_alert.explanation}
              </p>
              <div className="mt-2 font-head text-2xl font-black text-danger">
                {status.latest_alert.score}
                <span className="text-xs text-text-dim ml-1 font-mono">/ 100</span>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}