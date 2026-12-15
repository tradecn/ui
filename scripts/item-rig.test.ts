import { existsSync, readFileSync } from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { ROOT, readRegistry } from "./lib/registry"

// Every item takes its place in the rig as it lands: a test beside its primary file, a playground scene, and,
// for anything but a theme, a smoke scene that the consumer matrix mounts in all three styles, with the color
// tokens it paints in the smoke index. validate-registry checks the item; this checks what surrounds it.
// The docs page and its demo have their own tests in scripts/site/.

const registry = readRegistry()
const read = (file: string) => readFileSync(path.join(ROOT, file), "utf8")
const playgroundIndex = read("playground/src/items/index.tsx")
const smokeIndex = read("fixtures/smoke/scenes/index.tsx")
const imports = (index: string, name: string) => index.includes(`from "./${name}"`)

function missingFor(item: (typeof registry.items)[number]): string[] {
  const missing: string[] = []
  const primary = item.files?.find((file) => file.type === item.type)?.path
  if (primary && /\.tsx?$/.test(primary)) {
    const base = primary.replace(/\.tsx?$/, "")
    if (!existsSync(path.join(ROOT, `${base}.test.tsx`)) && !existsSync(path.join(ROOT, `${base}.test.ts`))) missing.push(`a test beside its primary file: ${base}.test.ts or .test.tsx`)
  }
  if (!existsSync(path.join(ROOT, `playground/src/items/${item.name}.tsx`))) missing.push(`a playground scene: playground/src/items/${item.name}.tsx`)
  else if (!imports(playgroundIndex, item.name)) missing.push(`its playground scene in playground/src/items/index.tsx`)
  if (item.type !== "registry:theme") {
    if (!existsSync(path.join(ROOT, `fixtures/smoke/scenes/${item.name}.tsx`))) missing.push(`a smoke scene: fixtures/smoke/scenes/${item.name}.tsx`)
    else if (!imports(smokeIndex, item.name)) missing.push(`its smoke scene in fixtures/smoke/scenes/index.tsx`)
  }
  return missing
}

describe("every item has its place in the rig", () => {
  it.each(registry.items.map((item) => [item.name, item] as const))("%s", (name, item) => {
    const missing = missingFor(item)
    expect(missing, `${name} needs ${missing.join("; ")}`).toEqual([])
  })

  it("the smoke index lists exactly the color tokens the items declare", () => {
    const listed = /export const tokens: string\[\] = \[([^\]]*)\]/.exec(smokeIndex)?.[1]?.match(/"([^"]+)"/g)?.map((token) => token.slice(1, -1)) ?? []
    const declared = new Set<string>()
    for (const item of registry.items) {
      if (item.type === "registry:theme") continue
      for (const scope of [item.cssVars?.light, item.cssVars?.dark]) for (const token of Object.keys(scope ?? {})) if (!token.startsWith("tradecn-")) declared.add(token)
    }
    expect([...listed].sort(), "fixtures/smoke/scenes/index.tsx `tokens` must name every color token in an item's cssVars, and only those").toEqual([...declared].sort())
  })
})
