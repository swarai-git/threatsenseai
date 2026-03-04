import axios from "axios";
import type { CurrentStatus, AlertsResponse, VideosResponse } from "../types";

const BASE = "http://127.0.0.1:5000";
const api  = axios.create({ baseURL: BASE, timeout: 5000 });

// GET /current_status → live persons, threats, risk levels
export const getCurrentStatus = () =>
  api.get<{ status: string; data: CurrentStatus }>("/current_status")
     .then(r => r.data.data);

// GET /alerts → full alert history
export const getAlerts = () =>
  api.get<AlertsResponse>("/alerts")
     .then(r => r.data);

// GET /videos → available demo video files
export const getVideos = () =>
  api.get<VideosResponse>("/videos")
     .then(r => r.data.videos);

// POST /set_mode → switch video or live/demo
export const setMode = (mode: "live" | "demo", video?: string) =>
  api.post("/set_mode", { mode, video })
     .then(r => r.data);