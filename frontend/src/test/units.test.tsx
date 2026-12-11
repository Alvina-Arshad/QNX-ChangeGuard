import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ApiError, api, errorFromBody } from "../api/client";
import { Markdown } from "../components/Markdown";

describe("errorFromBody", () => {
  it("reads the ChangeGuard error envelope", () => {
    const e = errorFromBody(404, { error: { code: "CONFIG_NOT_FOUND", message: "No stored configuration" } });
    expect(e).toBeInstanceOf(ApiError);
    expect(e.status).toBe(404);
    expect(e.code).toBe("CONFIG_NOT_FOUND");
    expect(e.message).toBe("No stored configuration");
  });
  it("summarises FastAPI validation errors", () => {
    const e = errorFromBody(422, { detail: [{ loc: ["body", "target"], msg: "Field required" }] });
    expect(e.code).toBe("VALIDATION_ERROR");
    expect(e.message).toBe("target: Field required");
  });
  it("falls back for unknown bodies", () => {
    expect(errorFromBody(500, "boom").message).toContain("500");
  });
});

describe("report URL", () => {
  it("encodes every analysis option", () => {
    const url = api.reportUrl({ baseline: "aa", updated: "bb", ignore_stateless: true, fail_on: ["invalid", "impact-increase"] }, "md", "cg_logger");
    const q = new URL(url, "http://x").searchParams;
    expect(q.get("format")).toBe("md");
    expect(q.get("ignore_stateless")).toBe("true");
    expect(q.get("fail_on")).toBe("invalid,impact-increase");
    expect(q.get("target")).toBe("cg_logger");
  });
});

describe("Markdown renderer", () => {
  it("renders bold, code inside bold, lists and quotes", () => {
    const { container } = render(<Markdown text={'**Static prediction for `slmctl "restart cg_logger"`**\n\n- one\n- two\n> caveat'} />);
    const strong = container.querySelector("strong")!;
    expect(strong.querySelector("code")?.textContent).toBe('slmctl "restart cg_logger"');
    expect(container.querySelectorAll("li")).toHaveLength(2);
    expect(container.querySelector("blockquote")?.textContent).toBe("caveat");
  });
  it("leaves snake_case component names alone", () => {
    render(<Markdown text="cg_logger restarts before cg_alert starts" />);
    expect(screen.getByText("cg_logger restarts before cg_alert starts")).toBeInTheDocument();
  });
  it("never injects HTML", () => {
    const { container } = render(<Markdown text={'<img src=x onerror="alert(1)"> **<b>x</b>**'} />);
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("b")).toBeNull();
  });
});

describe("analysis insights", () => {
  it("explains the demo pair from the analysis data", async () => {
    const { readAnalysis, nextSteps } = await import("../lib/insights");
    const demo = (await import("./fixtures/demo-analysis.json")).default as unknown as import("../api/types").PairAnalysis;
    const i = readAnalysis(demo);
    expect(i.status).toBe("review");
    expect(i.worst?.target).toBe("cg_logger");
    expect(i.worst?.delta).toBe(2);
    expect(i.maxCertain).toEqual({ updated: 3, baseline: 2, target: "cg_sensor" });
    const titles = (n: number) => nextSteps(demo, i, n).map((s) => s.title);
    expect(titles(0)).toContain("Validate on a QNX 8.0 target");
    expect(titles(1)).not.toContain("Validate on a QNX 8.0 target");
  });

  it("builds a review checklist of at most three items from the analysis", async () => {
    const { readAnalysis, checklist } = await import("../lib/insights");
    const demo = (await import("./fixtures/demo-analysis.json")).default as unknown as import("../api/types").PairAnalysis;
    const i = readAnalysis(demo);
    expect(i.summary).toBe("Restarting cg_logger would now certainly stop 2 other services (before: 0).");
    const items = checklist(demo, i, 0);
    expect(items.length).toBeLessThanOrEqual(3);
    expect(items[0]).toMatchObject({ key: "gates", detail: "1 blocking · 1 advisory", tone: "bad" });
    expect(items[1]).toMatchObject({ key: "changes", detail: `${demo.diff.changes.length} changes in ${i.changedComponents.length} components` });
    expect(items[2]).toMatchObject({ key: "runtime", detail: "Pending: no QNX evidence imported yet" });
    expect(checklist(demo, i, 2)[2].detail).toMatch(/^2 experiments imported/);
  });

  it("does not report a blocking result when every gate passes", async () => {
    const { readAnalysis } = await import("../lib/insights");
    const demo = (await import("./fixtures/demo-analysis.json")).default as unknown as import("../api/types").PairAnalysis;
    const passing = { ...demo, passed: true, checks: demo.checks.map((c) => ({ ...c, triggered: false })) };
    const i = readAnalysis(passing);
    expect(i.status).toBe("pass");
    expect(i.failing).toHaveLength(0);
    expect(i.explanation).toMatch(/not a runtime guarantee/);
  });

  it("mentions triggered advisory checks and weakened startup ordering even when the review passes", async () => {
    const { readAnalysis, nextSteps } = await import("../lib/insights");
    const demo = (await import("./fixtures/demo-analysis.json")).default as unknown as import("../api/types").PairAnalysis;
    const advisory = {
      ...demo, passed: true,
      checks: [
        ...demo.checks.map((c) => ({ ...c, triggered: false })),
        { id: "ordering-weakened", description: "d", triggered: true, enforced: false, detail: ["pump_controller no longer waits for dose_limits at startup."] },
      ],
    };
    const i = readAnalysis(advisory);
    expect(i.status).toBe("advisory");
    expect(i.headline).toBe("Passes the enforced gates, with advisory findings");
    expect(i.explanation).toMatch(/1 advisory check still triggered \(ordering-weakened\)/);
    const step = nextSteps(advisory, i, 0).find((s) => s.title === "Check the weakened startup ordering");
    expect(step?.detail).toMatch(/dose_limits/);
  });
});
