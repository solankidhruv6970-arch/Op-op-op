import { getApiEndpoint, getLiveWsEndpoint } from "../utils/serverUrl";
import { getMemoryAuthHeader } from "./memoryClient";

export type AutomationType = "message" | "reminder" | "action";
export type AutomationSchedule = "daily" | "once" | "weekdays";
export type AutomationResultStatus = "सफल" | "असफल" | "रोका गया";

export interface AutomationRunResult {
  status: AutomationResultStatus;
  details: string;
  timestamp: number;
}

export interface AutomationItem {
  id: string;
  title: string;
  type: AutomationType;
  message: string;
  actionText: string;
  time: string;
  schedule: AutomationSchedule;
  enabled: boolean;
  createdAt: number;
  lastRun: number | null;
  lastRunDateKey: string | null;
  lastResult: AutomationRunResult | null;
}

export interface AddAutomationRequest {
  title?: string;
  type: AutomationType;
  message?: string;
  actionText?: string;
  time: string;
  schedule?: AutomationSchedule;
  enabled?: boolean;
}

function buildHeaders(extra: Record<string, string> = {}): Record<string, string> {
  const headers: Record<string, string> = {
    "X-Requested-With": "SuhaniApp",
    ...extra,
  };
  const auth = getMemoryAuthHeader();
  if (auth) {
    headers["Authorization"] = auth;
  }
  return headers;
}

async function parseJsonOrThrow(res: Response): Promise<any> {
  const ct = res.headers.get("content-type") || "";
  const data = ct.includes("application/json") ? await res.json().catch(() => ({})) : {};
  if (!res.ok) {
    const err: any = new Error(data.error || `Request failed (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return data;
}

export function getAutomationWsEndpoint(serverUrl?: string): string {
  return getLiveWsEndpoint(serverUrl).replace(/\/api\/live-ws$/, "/api/automation-ws");
}

export async function fetchAutomations(serverUrl?: string): Promise<AutomationItem[]> {
  const res = await fetch(getApiEndpoint("/automations", serverUrl), {
    method: "GET",
    cache: "no-store",
    headers: buildHeaders(),
  });
  const data = await parseJsonOrThrow(res);
  return Array.isArray(data.automations) ? data.automations : [];
}

export async function addAutomationEntry(
  payload: AddAutomationRequest,
  serverUrl?: string
): Promise<{ added: AutomationItem; automations: AutomationItem[] }> {
  const res = await fetch(getApiEndpoint("/automations/add", serverUrl), {
    method: "POST",
    headers: buildHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify(payload),
  });
  return parseJsonOrThrow(res);
}

export async function toggleAutomationEntry(
  id: string,
  enabled?: boolean,
  serverUrl?: string
): Promise<{ updated: AutomationItem; automations: AutomationItem[] }> {
  const res = await fetch(getApiEndpoint(`/automations/${encodeURIComponent(id)}/toggle`, serverUrl), {
    method: "POST",
    headers: buildHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify(typeof enabled === "boolean" ? { enabled } : {}),
  });
  return parseJsonOrThrow(res);
}

export async function reportAutomationResult(
  id: string,
  status: AutomationResultStatus,
  details: string,
  serverUrl?: string
): Promise<{ updated: AutomationItem; automations: AutomationItem[] }> {
  const res = await fetch(getApiEndpoint(`/automations/${encodeURIComponent(id)}/result`, serverUrl), {
    method: "POST",
    headers: buildHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify({ status, details }),
  });
  return parseJsonOrThrow(res);
}

export async function runAutomationNow(
  id: string,
  serverUrl?: string
): Promise<{ dispatched: boolean; blockedDangerous?: boolean; automations: AutomationItem[] }> {
  const res = await fetch(getApiEndpoint(`/automations/${encodeURIComponent(id)}/run-now`, serverUrl), {
    method: "POST",
    headers: buildHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify({}),
  });
  return parseJsonOrThrow(res);
}

export async function deleteAutomationEntry(
  id: string,
  serverUrl?: string
): Promise<{ deleted: boolean; automations: AutomationItem[] }> {
  const res = await fetch(getApiEndpoint(`/automations/${encodeURIComponent(id)}`, serverUrl), {
    method: "DELETE",
    headers: buildHeaders(),
  });
  return parseJsonOrThrow(res);
}
