import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppProviders, AppRoutes } from "../App";
import { ONBOARDED_KEY, Shell } from "../components/Shell";
import { DENSITY_KEY, THEME_KEY } from "../theme/theme";
import DEMO from "./fixtures/demo-analysis.json";
import FINDINGS from "./fixtures/findings-e2.json";
import EXPERIMENTS from "./fixtures/experiments-e1e2.json";
import FINDINGS_ALL from "./fixtures/findings-e1-e6.json";
import FINDINGS_FINAL from "./fixtures/findings-final.json";
import EXPERIMENTS_FINAL from "./fixtures/experiments-final.json";
import EXPERIMENTS_ALL from "./fixtures/experiments-e1-e6.json";

// Mocked API. Responses are fixtures shaped like the FastAPI responses (the analysis is real engine output for the
// demo pair, saved as a fixture); anything not listed is a 404.
const HEALTH = {
  status: "ok", version: "test", configs: 0, runtime_experiments: 0, demo_available: true, remote_execution: false,
  llm: { available: false, enabled_by_operator: false, sdk_installed: false, model: null },
};
const UNCERTAINTY = {
  documented: [{ id: "F-STATELESS", statement: "stateless dependents are unaffected", source: "slm", title: "slm", url: "https://example.invalid" }],
  conditional: [],
  unresolved: [{
    question: {
      id: "Q-STATELESS-NO-S", question: "Does a plain restart stop stateless dependents?", why_uncertain: "w", facts: ["F-STATELESS"],
      how_tested: "E1/E2", experiments_in_plan: ["E1", "E2"], changeguard_handling: "possible",
    },
    status: "unresolved", summary: "No runtime evidence yet.", observations: [],
  }],
  observed: [], inconclusive: [], runtime_experiments: 0, questions: [],
};

let routes: Record<string, unknown>;
let offline = false;

function mockFetch() {
  return vi.fn(async (input: RequestInfo | URL) => {
    if (offline) throw new TypeError("Failed to fetch");
    const path = String(input).split("?")[0];
    if (path in routes) return new Response(JSON.stringify(routes[path]), { status: 200 });
    return new Response(JSON.stringify({ error: { code: "NOT_FOUND", message: path } }), { status: 404 });
  });
}

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AppProviders>
        <Shell><AppRoutes /></Shell>
      </AppProviders>
    </MemoryRouter>,
  );
}

const selectDemoPair = () =>
  localStorage.setItem("changeguard.workspace.v1", JSON.stringify({ baseline: DEMO.baseline.sha256, updated: DEMO.updated.sha256 }));

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(ONBOARDED_KEY, "1");
  delete document.documentElement.dataset.theme;
  delete document.documentElement.dataset.density;
  offline = false;
  routes = {
    "/api/health": HEALTH, "/api/configs": [], "/api/evidence": [], "/api/history": [], "/api/uncertainty": UNCERTAINTY,
    "/api/analyze": DEMO,
  };
  vi.stubGlobal("fetch", mockFetch());
});
afterEach(() => vi.unstubAllGlobals());

describe("experimental findings", () => {
  it("shows an empty state when no runtime evidence contradicts the original model", async () => {
    routes["/api/findings"] = { ...FINDINGS, findings: [] };
    renderAt("/validation?tab=findings");
    expect(await screen.findByText("No experimental findings yet")).toBeInTheDocument();
    expect(screen.queryByText(/Engineering discovery/)).toBeNull();
  });

  it("renders the E2 finding from API data: original vs revised model, evidence and limitations", async () => {
    routes["/api/findings"] = FINDINGS;
    renderAt("/validation?tab=findings");
    expect(await screen.findByText("Engineering discovery")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /original model said .*restart -s cg_logger.* QNX restarted them/i })).toBeInTheDocument();
    const nav = screen.getByRole("navigation", { name: "Finding sections" });
    for (const s of ["Documented semantics", "Original prediction", "What QNX did", "Revised prediction", "Model versions", "Raw evidence", "Limitations"]) {
      expect(nav).toHaveTextContent(s);
    }
    expect(screen.getAllByText("3/3 runs")).toHaveLength(2);
    expect(screen.getByText(/v1: original reading of -s/)).toBeInTheDocument();
    expect(screen.getByText(/v2: restart -s revised from evidence/)).toBeInTheDocument();
    expect(screen.getAllByText(/not reported as a QNX defect/).length).toBeGreaterThanOrEqual(2); // header + limitations
    expect(screen.getAllByText(/E2-r1-20261212T121025Z/).length).toBeGreaterThan(0);
    expect(screen.getByRole("region", { name: /slmctl active -v before and after/ })).toHaveTextContent("cg_logger");
  });
});

describe("model history from the real E1-E6d evidence", () => {
  it("findings name the version that first explained each discrepancy", async () => {
    routes["/api/findings"] = FINDINGS_ALL;
    renderAt("/validation?tab=findings");
    const nav = await screen.findByRole("navigation", { name: "Findings" });
    expect(nav).toHaveTextContent("5 development experiments contradicted the original model (v1)");
    expect(nav).toHaveTextContent("2 of them also contradicted a later version");
    expect(nav).toHaveTextContent(/derived from the development runs, so only the holdout tests it/);
    expect(screen.getAllByText("explained by v2")).toHaveLength(3);
    expect(screen.getAllByText("explained by v3")).toHaveLength(2);
    expect(screen.getAllByText("v2 also contradicted")).toHaveLength(2);
  });

  it("the matrix shows every model version, exact accuracy separately from conditional predictions, and a pending holdout", async () => {
    routes["/api/experiments"] = EXPERIMENTS_ALL;
    renderAt("/validation?tab=experiments");
    expect(await screen.findByText("Model evolution")).toBeInTheDocument();
    expect(screen.getByText(/10 of 16 conditions have runtime evidence: 30 runs/)).toBeInTheDocument();
    for (const name of [/v3 \(current\)/, /^v2$/, /v1 \(original\)/]) expect(screen.getByRole("radio", { name })).toBeInTheDocument();
    expect(screen.getByText("E9a, E9b, E9c, E9d: not run yet")).toBeInTheDocument();
    expect(screen.getByText(/never as correct/)).toBeInTheDocument();
    expect(screen.getByText("holdout: predictions frozen before the runs")).toBeInTheDocument();
    const wrong = screen.getAllByText(/^(48|21)$/).map((e) => e.textContent);
    expect(wrong).toEqual(["21", "48", "48"]); // v2 wrong, v1 wrong, v1 conditional (48 'possible' without -s)
  });
});

describe("holdout from the real E9a-E9d evidence (42 runs)", () => {
  it("findings label holdout experiments and do not present them as the reason for a refinement", async () => {
    routes["/api/findings"] = FINDINGS_FINAL;
    renderAt("/validation?tab=findings");
    const nav = await screen.findByRole("navigation", { name: "Findings" });
    expect(nav).toHaveTextContent("5 development experiments contradicted the original model (v1)");
    expect(nav).toHaveTextContent("2 holdout experiments, with predictions frozen before the runs");
    expect(screen.getAllByText("holdout")).toHaveLength(2);
    expect(screen.getAllByText("v3 consistent")).toHaveLength(2);
  });

  it("the matrix reports holdout counts per model, with conditional predictions apart", async () => {
    routes["/api/experiments"] = EXPERIMENTS_FINAL;
    renderAt("/validation?tab=experiments");
    expect(await screen.findByText("Model evolution")).toBeInTheDocument();
    expect(screen.getByText(/14 of 16 conditions have runtime evidence: 42 runs/)).toBeInTheDocument();
    expect(screen.queryByText(/not run yet/)).not.toBeInTheDocument();
  });
});

describe("experiment matrix", () => {
  it("shows observed cells only for conditions with evidence; the rest show recorded predictions and a pending notice", async () => {
    routes["/api/experiments"] = EXPERIMENTS;
    renderAt("/validation?tab=experiments");
    expect(await screen.findByText("Experiment programme")).toBeInTheDocument();
    expect(screen.getByText(/2 of 12 conditions have runtime evidence: 6 runs/)).toBeInTheDocument();
    expect(screen.getByText(/except E1 and E2, which were recorded after their runs/)).toBeInTheDocument();
    // E2 restarted every stateless dependent in 3 of 3 runs; E3 has no evidence and shows only its prediction.
    expect(screen.getAllByText("restarted").length).toBeGreaterThanOrEqual(5);
    expect(screen.getAllByText(/^predicted:/).length).toBeGreaterThan(20);
    expect(screen.getByText("waiting for E3, E4")).toBeInTheDocument();
    // The first condition with evidence is selected: timeline, propagation and per-run table come from E1.
    expect(screen.getByRole("img", { name: /Observed propagation for E1/ })).toBeInTheDocument();
    expect(screen.getByRole("img", { name: /Lifecycle events of E1-r1-20261211T225501Z/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^E5a restart cg_hub/ }));
    expect(await screen.findByText("Runtime validation pending")).toBeInTheDocument();
    expect(screen.queryByRole("img", { name: /Observed propagation for E5a/ })).not.toBeInTheDocument();
  });

  it("switching to the original model re-colours E2 as unexpected without changing the observations", async () => {
    routes["/api/experiments"] = EXPERIMENTS;
    renderAt("/validation?tab=experiments");
    await screen.findByText("Experiment programme");
    fireEvent.click(screen.getByRole("button", { name: /^E2 restart -s cg_logger/ }));
    expect(screen.getAllByText("Conditional, observed").length).toBeGreaterThanOrEqual(5); // legend + 4 dependents
    fireEvent.click(screen.getByRole("radio", { name: /v1 \(original\)/ }));
    expect(screen.getAllByText("Unexpected").length).toBeGreaterThanOrEqual(5);
    expect(screen.getAllByText("restarted 3/3").length).toBeGreaterThanOrEqual(5);
  });
});

describe("pages render only what the API returns", () => {
  it("first use shows the welcome screen", async () => {
    localStorage.removeItem(ONBOARDED_KEY);
    renderAt("/");
    expect(await screen.findByText("Before you deploy.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Start guided demo/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Analyse my configurations/ })).toBeInTheDocument();
  });

  it("Overview asks for a configuration pair when none is selected", async () => {
    renderAt("/");
    expect(await screen.findByText("No configuration pair selected")).toBeInTheDocument();
    expect(screen.queryByText(/Restart impact has increased/)).toBeNull();
    expect(screen.queryByText(/All quality gates pass/)).toBeNull();
  });

  it("Overview explains the analysis result and derives next steps from it", async () => {
    selectDemoPair();
    renderAt("/");
    expect(await screen.findByText("Restart impact has increased")).toBeInTheDocument();
    expect(screen.getByRole("region", { name: /Configuration requires review/ })).toBeInTheDocument();
    expect(screen.getByText(/Restarting cg_logger would now certainly stop 2 other services/)).toBeInTheDocument();
    // health reports no runtime experiments, so the checklist says validation is pending and nothing claims verification
    expect(await screen.findByText("Pending: no QNX evidence imported yet")).toBeInTheDocument();
    // one configuration selector on the overview (the top-bar duplicate is hidden here)
    expect(screen.getAllByRole("button", { name: "Change configuration pair" })).toHaveLength(1);
  });

  it("Overview keeps detail in drawers: gates from the banner, changes from the checklist, history from the header", async () => {
    selectDemoPair();
    renderAt("/");
    fireEvent.click(await screen.findByRole("button", { name: /Review issue/ }));
    const gates = await screen.findByRole("dialog", { name: "Quality gate details" });
    for (const c of DEMO.checks) expect(gates).toHaveTextContent(c.id);
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    fireEvent.click(screen.getByRole("button", { name: /Configuration changes/ }));
    expect(await screen.findByRole("dialog", { name: "Configuration changes" })).toHaveTextContent(DEMO.diff.changes[0].component!);
    fireEvent.click(screen.getByRole("button", { name: "Close panel" }));

    fireEvent.click(screen.getByRole("button", { name: /History/ }));
    expect(await screen.findByRole("dialog", { name: "Analysis history" })).toBeInTheDocument();
    // /api/history returns an empty list in this test: the empty state, not invented rows
    expect(await screen.findByText("No analyses recorded yet.")).toBeInTheDocument();
  });

  it("Runtime validation states that validation is pending when no bundle exists", async () => {
    renderAt("/validation");
    expect(await screen.findByText("Runtime validation pending")).toBeInTheDocument();
  });

  it("Uncertainty explorer shows open questions and the pending notice", async () => {
    renderAt("/validation?tab=uncertainty");
    expect(await screen.findByText("Does a plain restart stop stateless dependents?")).toBeInTheDocument();
    expect(screen.getByText(/Runtime validation pending\./)).toBeInTheDocument();
  });

  it("old screen URLs redirect to the new screens", async () => {
    renderAt("/evidence");
    expect(await screen.findByText("Runtime validation pending")).toBeInTheDocument();
  });

  it("public demo: shows the notice and hides evidence import; the local tool shows neither change", async () => {
    routes["/api/health"] = { ...HEALTH, public_demo: true };
    const { unmount } = renderAt("/validation");
    expect(await screen.findByText(/Configurations you upload are visible to other visitors/)).toBeInTheDocument();
    expect(await screen.findByText("Read-only in the public demo")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Import evidence bundle/ })).toBeNull();
    unmount();
    routes["/api/health"] = HEALTH;
    renderAt("/validation");
    expect(await screen.findByRole("button", { name: /Import evidence bundle/ })).toBeInTheDocument();
    expect(screen.queryByText(/Configurations you upload are visible to other visitors/)).toBeNull();
  });

  it("shows an error state, not data, when the backend is unreachable", async () => {
    offline = true;
    renderAt("/validation");
    expect((await screen.findAllByText(/Cannot reach the ChangeGuard API/)).length).toBeGreaterThan(0);
    expect(screen.queryByText("Runtime validation pending")).toBeNull();
  });

  it("unknown routes show a not-found page", async () => {
    renderAt("/nope");
    expect(await screen.findByText("Page not found")).toBeInTheDocument();
  });
});

describe("industry examples", () => {
  const LIST = [
    { id: "10-automotive-mixed-criticality", kind: "configuration", title: "Automotive: lane keeping coupled to infotainment", description: "d", industry: "Automotive software" },
    { id: "01-dependency-relaxed", kind: "configuration", title: "Session dependency relaxed", description: "d", industry: null },
  ];

  it("Tests & reports groups industry examples and opens one in the analysis", async () => {
    routes["/api/testlab"] = LIST;
    routes["/api/testlab/10-automotive-mixed-criticality/run"] = {
      ...LIST[0], provenance: "synthetic", passed: true, baseline_xml: "<SLM:system/>", updated_xml: "<SLM:system/>", detail: {},
      expectations: [{ name: "check 'impact-increase' triggered", expected: "true", actual: "true", passed: true }],
    };
    routes["/api/testlab/10-automotive-mixed-criticality/load"] = { baseline: DEMO.baseline, updated: DEMO.updated };
    renderAt("/quality");
    const slow = { timeout: 5000 }; // lazy route chunks + several mocked requests; keeps the test stable under load
    expect(await screen.findByRole("region", { name: "Industry examples" }, slow)).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Engine scenarios" })).toBeInTheDocument();
    expect(screen.getByText("Automotive software")).toBeInTheDocument();
    fireEvent.click(screen.getByText("Automotive: lane keeping coupled to infotainment"));
    fireEvent.click(await screen.findByRole("button", { name: "Open in analysis" }, slow));
    // The loaded pair is analysed by the (mocked) API and the Overview shows the result.
    expect(await screen.findByText("Restart impact has increased", {}, slow)).toBeInTheDocument();
    const calls = (fetch as unknown as { mock: { calls: [RequestInfo | URL, RequestInit?][] } }).mock.calls;
    expect(calls.some(([u, init]) => String(u).endsWith("/api/testlab/10-automotive-mixed-criticality/load") && init?.method === "POST")).toBe(true);
  });
});

describe("themes and navigation", () => {
  it("defaults to the hybrid theme and persists a new choice", async () => {
    renderAt("/validation");
    await screen.findByText("Runtime validation pending");
    expect(document.documentElement.dataset.theme).toBe("hybrid");
    fireEvent.click(screen.getByRole("radio", { name: "Dark theme" }));
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(localStorage.getItem(THEME_KEY)).toBe("dark");
  });

  it("defaults to compact density and persists a new choice", async () => {
    renderAt("/validation");
    await screen.findByText("Runtime validation pending");
    expect(document.documentElement.dataset.density).toBe("compact");
    expect(screen.getByRole("radio", { name: "Compact" })).toHaveAttribute("aria-checked", "true");
    fireEvent.click(screen.getByRole("radio", { name: "Comfortable" }));
    expect(document.documentElement.dataset.density).toBe("comfortable");
    expect(localStorage.getItem(DENSITY_KEY)).toBe("comfortable");
  });

  it("opens the command palette with Ctrl+K and filters commands", async () => {
    renderAt("/validation");
    await screen.findByText("Runtime validation pending");
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    const input = await screen.findByRole("textbox", { name: "Search commands" });
    fireEvent.change(input, { target: { value: "simulator" } });
    const options = screen.getAllByRole("option");
    expect(options).toHaveLength(1);
    expect(options[0]).toHaveTextContent("Impact simulator");
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Command palette" })).toBeNull());
  });
});
