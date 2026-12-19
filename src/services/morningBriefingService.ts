export interface MorningBriefingConfig {
  enabled: boolean;
  time: string; // HH:MM (24-hour)
  lastRunDate: string | null; // YYYY-MM-DD local date
}

export interface MorningWeatherSummary {
  temperatureC: number;
  tempMaxC?: number;
  tempMinC?: number;
  weatherCode: number;
  conditionHindi: string;
}

export interface MorningBriefingInput {
  userName?: string;
  tasks: string[];
  reminders: Array<{ title?: string; message?: string; time?: string }>;
  weather: MorningWeatherSummary | null;
}

export const MORNING_BRIEFING_STORAGE_KEY = "suhani_morning_briefing_config";

export const DEFAULT_MORNING_BRIEFING_CONFIG: MorningBriefingConfig = {
  enabled: false,
  time: "07:00",
  lastRunDate: null,
};

export function normalizeTimeString(raw?: string): string {
  const cleaned = String(raw || "").trim();
  const match = cleaned.match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return "07:00";
  const hh = Math.min(23, Math.max(0, Number(match[1])));
  const mm = Math.min(59, Math.max(0, Number(match[2])));
  return `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
}

export function loadMorningBriefingConfig(): MorningBriefingConfig {
  if (typeof localStorage === "undefined") return { ...DEFAULT_MORNING_BRIEFING_CONFIG };
  try {
    const raw = localStorage.getItem(MORNING_BRIEFING_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_MORNING_BRIEFING_CONFIG };
    const parsed = JSON.parse(raw);
    return {
      enabled: Boolean(parsed?.enabled),
      time: normalizeTimeString(parsed?.time),
      lastRunDate:
        typeof parsed?.lastRunDate === "string" && parsed.lastRunDate.trim()
          ? parsed.lastRunDate.trim()
          : null,
    };
  } catch {
    return { ...DEFAULT_MORNING_BRIEFING_CONFIG };
  }
}

export function saveMorningBriefingConfig(
  next: Partial<MorningBriefingConfig>
): MorningBriefingConfig {
  const sanitized: MorningBriefingConfig = {
    enabled: Boolean(next?.enabled),
    time: normalizeTimeString(next?.time),
    lastRunDate:
      typeof next?.lastRunDate === "string" && next.lastRunDate.trim()
        ? next.lastRunDate.trim()
        : null,
  };
  if (typeof localStorage !== "undefined") {
    try {
      localStorage.setItem(MORNING_BRIEFING_STORAGE_KEY, JSON.stringify(sanitized));
    } catch {}
  }
  return sanitized;
}

export function getLocalDateKey(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function shouldRunMorningBriefingNow(
  config: MorningBriefingConfig,
  now: Date = new Date()
): boolean {
  if (!config?.enabled) return false;
  const todayKey = getLocalDateKey(now);
  if (config.lastRunDate === todayKey) return false;

  const target = normalizeTimeString(config.time);
  const currentHHMM = `${String(now.getHours()).padStart(2, "0")}:${String(
    now.getMinutes()
  ).padStart(2, "0")}`;

  return currentHHMM === target;
}

export function wmoCodeToHindi(code: number): string {
  if (code === 0) return "साफ़ आसमान";
  if (code === 1 || code === 2) return "हल्के बादल";
  if (code === 3) return "बादल छाए रहेंगे";
  if (code === 45 || code === 48) return "कोहरा";
  if (code >= 51 && code <= 57) return "हल्की फुहार";
  if (code >= 61 && code <= 67) return "बारिश";
  if (code >= 71 && code <= 77) return "बर्फबारी";
  if (code >= 80 && code <= 82) return "तेज़ बौछारें";
  if (code >= 95) return "आंधी और गरज-चमक";
  return "सामान्य मौसम";
}

export async function fetchOpenMeteoWeather(
  latitude: number,
  longitude: number,
  timeoutMs: number = 7000
): Promise<MorningWeatherSummary | null> {
  const url =
    `https://api.open-meteo.com/v1/forecast` +
    `?latitude=${encodeURIComponent(String(latitude))}` +
    `&longitude=${encodeURIComponent(String(longitude))}` +
    `&current=temperature_2m,weather_code` +
    `&daily=temperature_2m_max,temperature_2m_min` +
    `&timezone=auto&forecast_days=1`;

  const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;

  try {
    const res = await fetch(url, {
      method: "GET",
      signal: controller?.signal,
    });
    if (!res.ok) return null;
    const data: any = await res.json();
    const temp = data?.current?.temperature_2m;
    const code = Number(data?.current?.weather_code ?? -1);
    if (typeof temp !== "number" || !Number.isFinite(temp)) return null;

    const maxArr = data?.daily?.temperature_2m_max;
    const minArr = data?.daily?.temperature_2m_min;

    return {
      temperatureC: Math.round(temp),
      tempMaxC: typeof maxArr?.[0] === "number" ? Math.round(maxArr[0]) : undefined,
      tempMinC: typeof minArr?.[0] === "number" ? Math.round(minArr[0]) : undefined,
      weatherCode: code,
      conditionHindi: wmoCodeToHindi(code),
    };
  } catch {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export function getDevicePosition(timeoutMs: number = 7000): Promise<{ latitude: number; longitude: number } | null> {
  return new Promise((resolve) => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      resolve(null);
      return;
    }
    try {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          resolve({
            latitude: pos.coords.latitude,
            longitude: pos.coords.longitude,
          });
        },
        () => resolve(null),
        {
          enableHighAccuracy: false,
          timeout: timeoutMs,
          maximumAge: 15 * 60 * 1000,
        }
      );
    } catch {
      resolve(null);
    }
  });
}

/**
 * Builds a short (<30 seconds spoken) simple Hindi morning briefing.
 * Keeps lists compact (max 3 tasks & 3 reminders) and degrades gracefully if weather is unavailable.
 */
export function buildMorningBriefingText(input: MorningBriefingInput): string {
  const parts: string[] = [];
  const name = input.userName?.trim();
  parts.push(name ? `सुप्रभात ${name} जी!` : "सुप्रभात!");

  if (input.weather) {
    const { temperatureC, conditionHindi, tempMaxC } = input.weather;
    const rangeHint =
      typeof tempMaxC === "number" ? ` अधिकतम ${tempMaxC} डिग्री तक।` : "";
    parts.push(`आज ${conditionHindi} है, अभी ${temperatureC} डिग्री तापमान है।${rangeHint}`);
  } else {
    parts.push("अभी मौसम की जानकारी उपलब्ध नहीं है, पर बाकी ब्रीफ़िंग तैयार है।");
  }

  const cleanTasks = (input.tasks || [])
    .map((t) => t.trim())
    .filter(Boolean)
    .slice(0, 3);
  if (cleanTasks.length > 0) {
    parts.push(`आज के ज़रूरी काम हैं: ${cleanTasks.join(", ")}।`);
  } else {
    parts.push("आज कोई खास पेंडिंग टास्क सेव नहीं है।");
  }

  const cleanReminders = (input.reminders || [])
    .map((r) => {
      const label = (r.message || r.title || "").trim();
      if (!label) return "";
      return r.time ? `${r.time} बजे ${label}` : label;
    })
    .filter(Boolean)
    .slice(0, 3);
  if (cleanReminders.length > 0) {
    parts.push(`आने वाले रिमाइंडर हैं: ${cleanReminders.join(", ")}।`);
  }

  parts.push("आपका दिन शुभ हो!");
  return parts.join(" ");
}
