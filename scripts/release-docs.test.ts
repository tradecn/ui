import { readFileSync } from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { ROOT } from "./lib/registry"

// The release facts the docs repeat, held to the files release-please actually reads.
const read = (file: string) => readFileSync(path.join(ROOT, file), "utf8")

describe("release docs", () => {
  it("every version between the README's release-please markers is version.txt's", () => {
    // Every release PR rewrites these lines from version.txt. A hand edit drifts from the release and is lost at the next one.
    const version = read("version.txt").trim()
    const blocks = [...read("README.md").matchAll(/<!-- x-release-please-start-version -->([\s\S]*?)<!-- x-release-please-end -->/g)].map((m) => m[1]!)
    const versions = blocks.flatMap((block) => [...block.matchAll(/\bv?(\d+\.\d+\.\d+)\b/g)].map((m) => m[1]))
    expect(blocks.length).toBeGreaterThan(0)
    expect(versions.length).toBeGreaterThan(0)
    expect(new Set(versions), "README.md: the lines between the release-please markers are written by each release PR; don't edit them by hand").toEqual(new Set([version]))
  })

  it("CONTRIBUTING names exactly the paths release-please excludes", () => {
    const excluded = (JSON.parse(read("release-please-config.json")) as { "exclude-paths": string[] })["exclude-paths"]
    const line = read("CONTRIBUTING.md").split("\n").find((l) => l.startsWith("Commits that only touch"))
    const named = [...(line ?? "").matchAll(/`([^`]+?)\/?`/g)].map((m) => m[1]!)
    expect(named.sort(), "CONTRIBUTING.md's list of paths that never release must match exclude-paths in release-please-config.json").toEqual([...excluded].sort())
  })
})
