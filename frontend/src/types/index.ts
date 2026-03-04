export interface Threat {
  person_id:      number;
  bbox:           [number, number, number, number];
  in_zone:        boolean;
  loiter_seconds: number;
  threat_score:   number;
  risk_level:     "Low" | "Medium" | "High";
  explanation:    string;
}

export interface CurrentStatus {
  mode:           "live" | "demo";
  active_persons: number;
  threats:        Threat[];
  latest_alert:   Alert | null;
  video_file:     string;
}

export interface Alert {
  id:          number;
  timestamp:   string;
  person_id:   number;
  zone:        string;
  loiter_sec:  number;
  score:       number;
  risk:        "Low" | "Medium" | "High";
  explanation: string;
}

export interface AlertsResponse {
  status: string;
  count:  number;
  alerts: Alert[];
}

export interface VideosResponse {
  status: string;
  videos: string[];
}