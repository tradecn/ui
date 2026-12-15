import { describe, expect, it } from "vitest"
import { machineMismatch } from "./lib/registry"

// bench and the agent kit eval file a recorded run under bench/**/results/<machine>/, and bench reads that machine's
// thresholds. A name for another chip would mix two machines' numbers.
describe("machineMismatch", () => {
  it.each([
    ["Apple M2 Max", "m2-max", true],
    ["Apple M2 Max", "m2-max-battery", true],
    ["Apple M2 Max", "m2", false],
    ["Apple M2 Max", "m5-max", false],
    ["Apple M2", "m2", true],
    ["Apple M2", "m2-battery", true],
    ["Apple M2", "m2-max", false],
    ["Apple M2", "m2-pro", false],
    ["Apple M2", "m2-ultra-lab", false],
    ["Apple M5 Max", "m5-max", true],
    ["Apple M5 Pro", "m5-max", false],
    ["Apple M3 Ultra", "m3-ultra", true],
    ["AMD EPYC 7763 64-Core Processor", "ci-linux", true],
    ["", "anything", true],
  ])("%s files a run under %s: %s", (model, name, fits) => {
    expect(machineMismatch(model, name) === null).toBe(fits)
  })
})
