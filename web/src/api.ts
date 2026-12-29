import type { Track } from "../../functions/lib/track.ts";
export type { Track };

export interface Activity {
  id: string;
  name: string;
  sport: string;
  /** Wall-clock time where the activity took place, without a zone. */
  start_local: string;
  duration_s: number | null;
  moving_s: number | null;
  distance_m: number | null;
  ascent_m: number | null;
  avg_speed_mps: number | null;
  avg_hr: number | null;
  max_hr: number | null;
  avg_power_w: number | null;
  calories: number | null;
  file_status: "pending" | "stored" | "none" | "failed";
  has_gps: boolean;
  effort: number | null;
  back_pain: number | null;
  note: string | null;
}
export type ActivityNotes = Pick<Activity, "effort" | "back_pain" | "note">;
export interface Weight { id: string; day: string; kg: number; source: "manual" | "garmin" }
export interface DayMetrics { day: string; resting_hr: number | null; steps: number | null; sleep_s: number | null; sleep_score: number | null }
export interface SyncRun { started_at: string; finished_at: string | null; status: "running" | "ok" | "partial" | "failed"; message: string | null; files_left: number | null }

export interface Profile { display_name: string | null; birth_date: string | null; height_cm: number | null; goal_kg: number | null; avatar: string | null; arcgis_key: string | null }
export const NO_PROFILE: Profile = { display_name: null, birth_date: null, height_cm: null, goal_kg: null, avatar: null, arcgis_key: null };

/** Services whose key expires. */
export type KeyProvider = "garmin" | "esri";
export type KeyDates = Partial<Record<KeyProvider, string>>;
/** When each service was connected. */
export type Connections = Partial<Record<"garmin" | "resend", string>>;

export interface Api {
  demo: boolean;
  signedInAs(): Promise<string | null>;
  signIn(email: string, password: string): Promise<void>;
  signOut(): Promise<void>;
  activities(): Promise<Activity[]>;
  saveNotes(id: string, notes: ActivityNotes): Promise<void>;
  track(id: string): Promise<Track>;
  weights(): Promise<Weight[]>;
  saveWeight(day: string, kg: number): Promise<void>;
  deleteWeight(id: string): Promise<void>;
  /** The latest days, newest first. */
  days(): Promise<DayMetrics[]>;
  profile(): Promise<Profile>;
  /** Changes only the fields given. */
  saveProfile(changes: Partial<Profile>): Promise<void>;
  connections(): Promise<Connections>;
  keyDates(): Promise<KeyDates>;
  /** The day a key expires, or null to forget it. */
  saveKeyDate(provider: KeyProvider, day: string | null): Promise<void>;
  connectGarmin(key: string): Promise<void>;
  disconnectGarmin(): Promise<void>;
  /** Sends a first email, and keeps the key only if it leaves. */
  connectMail(key: string): Promise<void>;
  disconnectMail(): Promise<void>;
  lastSync(): Promise<SyncRun | null>;
  syncNow(): Promise<{ status: string; message: string | null; filesLeft: number }>;
}
