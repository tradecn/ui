// Run the browser bench against a production build of the playground and print the numbers.
//   bun scripts/bench.ts [--machine "<name>"] [--scenario updates|arrivals|chart] [--rows N] [--visible N] [--cols N] [--updates N] [--arrivals N] [--burst-ms MS] [--bars N] [--kind line|candles] [--seconds N] [--warmup-ms MS] [--preset rfq] [--hold MS] [--no-build]
// Without --machine nothing is written. With it, results land in bench/results/<machine>/<date>.json and,
// if bench/thresholds/<machine>.json (or <machine>.arrivals.json, <machine>.chart.json for those scenarios)
// exists, the run fails when it misses a threshold written before the run.
import { existsSync, mkdirSync, writeFileSync } from "node:fs"
import path from "node:path"
import { chromium } from "@playwright/test"
import { ROOT, checkMachine, readJson } from "./lib/registry"

interface BenchInvariants {
  focusedHeld: boolean
  activeHeld: boolean
  firstVisibleHeld: boolean
  arrived: number
}

interface BenchResult {
  done: boolean
  frames: number
  p50: number
  p99: number
  max: number
  mean: number
  droppedFrames: number
  droppedThresholdMs: number
  droppedAt: { frame: number; ms: number; scriptMs: number }[]
  longTasks: number
  cellsPaintedPerFrame: number
  scriptP50: number
  scriptP99: number
  scriptMax: number
  userAgent: string
  invariants?: BenchInvariants
  chart?: { ticks: number; lastHeld: boolean }
}
type BenchWindow = Window & { __tradecnBench?: BenchResult }

interface Thresholds {
  machine: string
  writtenOn: string
  /** `updates` when left out: the first files predate the scenarios. */
  scenario?: "updates" | "arrivals" | "chart"
  rows: number
  visible: number
  columns: number
  /** Patches a frame for `updates`; ticks a frame for `chart`. */
  updatesPerFrame?: number
  arrivals?: number
  burstMs?: number
  /** Chart: bars of history under the ticks. */
  bars?: number
  seconds: number
  /** Frame p99 under vsync is quantized to the display interval, so a limit here says only whether a frame was missed. The first m5-max file used it; later files gate script time instead. */
  p99FrameMs?: number
  /** Script time per frame at p99: the headroom number. */
  scriptP99Ms?: number
  droppedFramesAllowed: number
  longTasksAllowed: number
  /** Arrivals: the focused row, the active inquiry, and the first visible row must never move. Chart: the header prints the last tick after every commit. */
  invariantsHeld?: boolean
  /** The file this one replaced. A superseded file is kept beside it, unedited, as the record. */
  supersedes?: string
}

const args = process.argv.slice(2)
const opt = (name: string): string | undefined => {
  const i = args.indexOf(`--${name}`)
  return i >= 0 ? args[i + 1] : undefined
}
const machine = opt("machine")
const wrongMachine = machine ? checkMachine(machine) : null
if (wrongMachine) {
  console.error(wrongMachine)
  process.exit(1)
}
const scenario = opt("scenario") === "arrivals" ? "arrivals" : opt("scenario") === "chart" ? "chart" : "updates"
const params = {
  scenario,
  rows: Number(opt("rows") ?? 1000),
  visible: Number(opt("visible") ?? 60),
  cols: Number(opt("cols") ?? (scenario === "arrivals" ? 10 : 12)),
  updates: Number(opt("updates") ?? (scenario === "chart" ? 50 : 2000)),
  arrivals: Number(opt("arrivals") ?? 2000),
  burstMs: Number(opt("burst-ms") ?? 2000),
  bars: Number(opt("bars") ?? 5000),
  kind: opt("kind") === "candles" ? "candles" : "line",
  seconds: Number(opt("seconds") ?? 10),
  preset: opt("preset") ?? "rfq",
  hold: Number(opt("hold") ?? 0),
  warmupMs: Number(opt("warmup-ms") ?? 1000),
}
const port = 5181
const playground = path.join(ROOT, "playground")

if (!args.includes("--no-build")) {
  console.log("building playground")
  const build = Bun.spawnSync(["bun", "run", "build"], { cwd: playground, stdout: "ignore", stderr: "inherit" })
  if (build.exitCode !== 0) process.exit(build.exitCode)
}

// Spawn vite itself with no inherited pipes: killing a wrapper leaves the server holding stderr open and the script never exits.
const server = Bun.spawn([path.join(ROOT, "node_modules/.bin/vite"), "preview", "--port", String(port), "--strictPort", "--host", "127.0.0.1"], { cwd: playground, stdin: "ignore", stdout: "ignore", stderr: "ignore" })
let exitCode = 0
try {
  await waitFor(`http://127.0.0.1:${port}/`)
  const browser = await chromium.launch()
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } })
  const query = new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)] as [string, string]))
  await page.goto(`http://127.0.0.1:${port}/bench?${query}`)
  await page.waitForFunction(() => (window as BenchWindow).__tradecnBench?.done === true, undefined, { timeout: (params.seconds + params.warmupMs / 1000 + 30) * 1000 })
  const result = (await page.evaluate(() => (window as BenchWindow).__tradecnBench))!
  await browser.close()

  const rows: [string, string][] = [
    ["frames", String(result.frames)],
    ["p50 ms", result.p50.toFixed(2)],
    ["p99 ms", result.p99.toFixed(2)],
    ["max ms", result.max.toFixed(2)],
    ["mean ms", result.mean.toFixed(2)],
    [`dropped (>${result.droppedThresholdMs.toFixed(1)} ms)`, String(result.droppedFrames)],
    ["long tasks", String(result.longTasks)],
    [scenario === "arrivals" ? "arrivals / frame" : scenario === "chart" ? "ticks / frame" : "cells painted / frame", result.cellsPaintedPerFrame.toFixed(scenario === "arrivals" ? 1 : 0)],
    ["script p50 ms", result.scriptP50.toFixed(2)],
    ["script p99 ms", result.scriptP99.toFixed(2)],
    ["script max ms", result.scriptMax.toFixed(2)],
  ]
  if (result.invariants) {
    rows.push(["arrived", String(result.invariants.arrived)])
    rows.push(["focused row held", result.invariants.focusedHeld ? "yes" : "NO"])
    rows.push(["active inquiry held", result.invariants.activeHeld ? "yes" : "NO"])
    rows.push(["first visible held", result.invariants.firstVisibleHeld ? "yes" : "NO"])
  }
  if (result.chart) {
    rows.push(["ticks folded", String(result.chart.ticks)])
    rows.push(["last price held", result.chart.lastHeld ? "yes" : "NO"])
  }
  const shape =
    scenario === "arrivals"
      ? `${params.rows} open inquiries, ${params.visible} visible, ${params.arrivals} arriving over ${params.burstMs} ms, ${params.seconds}s, preset rfq`
      : scenario === "chart"
        ? `${params.bars} bars of history, ${params.updates} ticks/frame into the open bar, ${params.seconds}s, ${params.kind}`
        : `${params.rows} rows, ${params.visible} visible, ${params.cols} cols, ${params.updates} patches/frame, ${params.seconds}s, preset ${params.preset}`
  console.log(`\nbench ${scenario}: ${shape}`)
  for (const [k, v] of rows) console.log(`  ${k.padEnd(22)} ${v}`)
  if (result.droppedAt.length) console.log("  dropped at             " + result.droppedAt.slice(0, 12).map((d) => `#${d.frame} ${d.ms.toFixed(1)}ms (script ${d.scriptMs.toFixed(1)})`).join(", "))

  if (!machine) {
    console.log("\nno --machine given: nothing written")
  } else {
    exitCode = record(result)
  }
} finally {
  server.kill("SIGKILL")
}
process.exit(exitCode)

function record(result: BenchResult): number {
  if (!machine) return 0
  const now = new Date()
  const date = now.toISOString().slice(0, 10)
  const time = now.toISOString().slice(11, 16).replace(":", "")
  const dir = path.join(ROOT, "bench/results", machine)
  mkdirSync(dir, { recursive: true })
  const load = scenario === "arrivals" ? `a${params.arrivals}-${params.burstMs}ms` : scenario === "chart" ? `t${params.updates}` : `u${params.updates}`
  const shapeName = scenario === "arrivals" ? `arrivals-${params.rows}x${params.cols}` : scenario === "chart" ? `chart-${params.kind}-${params.bars}` : `${params.preset}-${params.rows}x${params.cols}`
  const file = path.join(dir, `${date}T${time}-${shapeName}-${load}.json`)
  writeFileSync(file, JSON.stringify({ machine, date, ...result, userAgent: result.userAgent }, null, 2) + "\n")
  console.log(`\nwrote ${path.relative(ROOT, file)}`)

  const thresholdsFile = path.join(ROOT, "bench/thresholds", scenario === "updates" ? `${machine}.json` : `${machine}.${scenario}.json`)
  if (existsSync(thresholdsFile)) {
    const t = readJson<Thresholds>(thresholdsFile)
    const applies =
      (t.scenario ?? "updates") === scenario &&
      (scenario === "chart"
        ? t.bars === params.bars && t.updatesPerFrame === params.updates
        : t.rows === params.rows && t.visible === params.visible && t.columns === params.cols && (scenario === "arrivals" ? t.arrivals === params.arrivals && t.burstMs === params.burstMs : t.updatesPerFrame === params.updates))
    if (!applies) {
      console.log(`thresholds in ${path.relative(ROOT, thresholdsFile)} are for a different shape; not compared`)
    } else {
      const fails: string[] = []
      if (t.p99FrameMs !== undefined && result.p99 > t.p99FrameMs) fails.push(`p99 ${result.p99.toFixed(2)} ms > ${t.p99FrameMs} ms`)
      if (t.scriptP99Ms !== undefined && result.scriptP99 > t.scriptP99Ms) fails.push(`script p99 ${result.scriptP99.toFixed(2)} ms > ${t.scriptP99Ms} ms`)
      if (result.droppedFrames > t.droppedFramesAllowed) fails.push(`dropped ${result.droppedFrames} > ${t.droppedFramesAllowed}`)
      if (result.longTasks > t.longTasksAllowed) fails.push(`long tasks ${result.longTasks} > ${t.longTasksAllowed}`)
      if (t.invariantsHeld && result.invariants && !(result.invariants.focusedHeld && result.invariants.activeHeld && result.invariants.firstVisibleHeld)) fails.push("an id moved: focused, active, or first visible")
      if (t.invariantsHeld && result.chart && !result.chart.lastHeld) fails.push("the header fell behind the store: the last price printed was not the last tick folded")
      if (fails.length) {
        console.error(`\nthresholds (written ${t.writtenOn}) missed:\n  ` + fails.join("\n  "))
        return 1
      }
      console.log(`thresholds written ${t.writtenOn} met`)
    }
  }
  return 0
}

async function waitFor(url: string) {
  for (let i = 0; i < 100; i++) {
    try {
      const r = await fetch(url)
      if (r.ok) return
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 100))
  }
  throw new Error(`server at ${url} did not come up`)
}
