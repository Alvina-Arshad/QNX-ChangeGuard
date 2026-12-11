import { describe, expect, it } from "vitest";
import { tokenize } from "../components/XmlView";

const join = (l: string) => tokenize(l).map((t) => t.v).join("");

describe("XML tokenizer", () => {
  it("round-trips every character", () => {
    for (const l of [
      '  <SLM:depend state="session">cg_sensor</SLM:depend>',
      '<?xml version="1.0"?>',
      "<!-- comment -->",
      '<SLM:waitfor wait="pathname" polltime="100:5000">/dev/name/local/cg_logger</SLM:waitfor>',
      "<SLM:envvar>A=1 B=2</SLM:envvar>",
      "plain text",
    ]) expect(join(l)).toBe(l);
  });
  it("classifies prefix, tag, attribute and value", () => {
    const t = tokenize('<SLM:depend state="session">cg_sensor</SLM:depend>');
    expect(t.find((x) => x.t === "prefix")?.v).toBe("SLM:");
    expect(t.find((x) => x.t === "tag")?.v).toBe("depend");
    expect(t.find((x) => x.t === "attr")?.v).toBe("state");
    expect(t.find((x) => x.t === "value")?.v).toBe('"session"');
    expect(t.find((x) => x.t === "text")?.v).toBe("cg_sensor");
  });
});
