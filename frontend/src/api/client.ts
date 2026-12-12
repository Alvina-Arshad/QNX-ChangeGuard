import type {
  AssistantAnswer, CheckInfo, ConfigDetail, ConfigSummary, EvidenceDetail, EvidenceListItem, FindingsResponse, ExperimentsResponse, GraphPayload, Health,
  HistoryEntry, ImpactComparison, ImpactPrediction, Modification, PairAnalysis, ScenarioInfo, ScenarioResult,
  ModelId, StoredConfig, UncertaintyExplorer, WhatIfResult,
} from "./types";

export interface AnalysisArgs {
  baseline: string;
  updated: string;
  ignore_stateless: boolean;
  fail_on: string[];
}

export class ApiError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/** Turn any FastAPI error body into a readable message. */
export function errorFromBody(status: number, body: unknown): ApiError {
  if (body && typeof body === "object") {
    const b = body as Record<string, unknown>;
    if (b.error && typeof b.error === "object") {
      const e = b.error as { code?: string; message?: string };
      return new ApiError(status, e.code ?? "ERROR", e.message ?? "Request failed");
    }
    if (Array.isArray(b.detail)) {
      const msg = (b.detail as { loc?: unknown[]; msg?: string }[])
        .map((d) => `${(d.loc ?? []).slice(1).join(".")}: ${d.msg ?? ""}`)
        .join("; ");
      return new ApiError(status, "VALIDATION_ERROR", msg || "Invalid request");
    }
  }
  return new ApiError(status, "HTTP_" + status, `Request failed with status ${status}`);
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      ...init,
      headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
    });
  } catch {
    throw new ApiError(0, "NETWORK", "Cannot reach the ChangeGuard API. Is the backend running on port 8000?");
  }
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  let body: unknown = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  if (!res.ok) throw errorFromBody(res.status, body);
  return body as T;
}

const post = <T>(path: string, body: unknown) => request<T>(path, { method: "POST", body: JSON.stringify(body) });

export const api = {
  health: () => request<Health>("/api/health"),
  checks: () => request<{ checks: CheckInfo[] }>("/api/checks"),
  listConfigs: () => request<StoredConfig[]>("/api/configs"),
  getConfig: (sha: string) => request<ConfigDetail>(`/api/configs/${sha}`),
  uploadConfig: (name: string, content: string) => post<ConfigSummary>("/api/configs", { name, content }),
  loadDemo: () => request<Record<"baseline" | "updated" | "probe", ConfigSummary>>("/api/demo/load", { method: "POST" }),
  graph: (sha: string) => request<GraphPayload>(`/api/configs/${sha}/graph`),
  textDiff: (baseline: string, updated: string) =>
    request<{ rows: DiffRow[] }>(`/api/diff/text?baseline=${baseline}&updated=${updated}`),
  analyze: (a: AnalysisArgs & { record?: boolean }) => post<PairAnalysis>("/api/analyze", a),
  history: (limit = 10) => request<HistoryEntry[]>(`/api/history?limit=${limit}`),
  impact: (config: string, target: string, operation: "restart" | "stop", ignore_stateless: boolean) =>
    post<ImpactPrediction>("/api/impact", { config, target, operation, ignore_stateless }),
  impactCompare: (baseline: string, updated: string, target: string, operation: "restart" | "stop", ignore_stateless: boolean) =>
    post<ImpactComparison>("/api/impact/compare", { baseline, updated, target, operation, ignore_stateless }),
  whatIf: (config: string, target: string, operation: "restart" | "stop", ignore_stateless: boolean, modifications: Modification[]) =>
    post<WhatIfResult>("/api/whatif", { config, target, operation, ignore_stateless, modifications }),
  listEvidence: () => request<EvidenceListItem[]>("/api/evidence"),
  getEvidence: (fp: string, model?: ModelId) =>
    request<EvidenceDetail>(`/api/evidence/${fp}${model ? `?model=${model}` : ""}`),
  findings: () => request<FindingsResponse>("/api/findings"),
  experiments: () => request<ExperimentsResponse>("/api/experiments"),
  importEvidence: (json: string) =>
    request<{ fingerprint: string; experiment_id: string }>("/api/evidence", { method: "POST", body: json }),
  deleteEvidence: (fp: string) => request<void>(`/api/evidence/${fp}`, { method: "DELETE" }),
  uncertainty: (config?: string) => request<UncertaintyExplorer>(`/api/uncertainty${config ? `?config=${config}` : ""}`),
  suggestions: () => request<{ suggestions: string[]; llm: Health["llm"] }>("/api/assistant/suggestions"),
  ask: (body: { question: string; baseline?: string; updated?: string; ignore_stateless?: boolean; generative?: boolean; consent?: boolean }) =>
    post<AssistantAnswer>("/api/assistant", body),
  testlab: () => request<ScenarioInfo[]>("/api/testlab"),
  loadScenario: (id: string) =>
    request<Record<"baseline" | "updated", ConfigSummary>>(`/api/testlab/${encodeURIComponent(id)}/load`, { method: "POST" }),
  runScenario: (id: string) => request<ScenarioResult>(`/api/testlab/${encodeURIComponent(id)}/run`, { method: "POST" }),
  reportHtml: async (a: AnalysisArgs, target?: string): Promise<string> => {
    let res: Response;
    try {
      res = await fetch(api.reportUrl(a, "html", target));
    } catch {
      throw new ApiError(0, "NETWORK", "Cannot reach the ChangeGuard API. Is the backend running on port 8000?");
    }
    const text = await res.text();
    if (!res.ok) {
      let body: unknown = text;
      try {
        body = JSON.parse(text);
      } catch { /* not JSON */ }
      throw errorFromBody(res.status, body);
    }
    return text;
  },
  reportUrl: (a: AnalysisArgs, format: "md" | "html", target?: string) => {
    const q = new URLSearchParams({
      baseline: a.baseline, updated: a.updated, format, ignore_stateless: String(a.ignore_stateless),
      fail_on: a.fail_on.join(","),
    });
    if (target) q.set("target", target);
    return `/api/report?${q.toString()}`;
  },
};

export interface DiffRow {
  kind: "equal" | "replace" | "delete" | "insert";
  left_no: number | null;
  left: string | null;
  right_no: number | null;
  right: string | null;
}
