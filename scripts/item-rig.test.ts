import { existsSync, readFileSync } from "node:fs"
import path from "node:path"
import { Node, Project, type SourceFile } from "ts-morph"
import { describe, expect, it } from "vitest"
import { ROOT, TYPOGRAPHY_TOKEN, readRegistry } from "./lib/registry"

// Every item takes its place in the rig as it lands: a test beside its primary file, a playground scene, and,
// for anything but a theme, a smoke scene that the consumer matrix mounts in all three styles, with the color
// tokens it paints in the smoke index. validate-registry checks the item; this checks what surrounds it.
// The docs page and its demo have their own tests in scripts/site/.

const registry = readRegistry()
const read = (file: string) => readFileSync(path.join(ROOT, file), "utf8")
const smokeIndex = read("fixtures/smoke/scenes/index.tsx")
const project = new Project({ useInMemoryFileSystem: true })

/**
 * The names an index registers, each with the component its entry renders, kept only when that component is
 * imported from the item's own scene file: `"data-grid": { Scene: DataGridScene }` in the playground's `items` map,
 * `{ name: "data-grid", Scene: DataGridScene }` in the smoke `scenes` array. An import with no entry registers nothing.
 */
function registered(file: string, variable: string): Set<string> {
  const sf: SourceFile = project.createSourceFile(file, read(file), { overwrite: true })
  const source = new Map(sf.getImportDeclarations().flatMap((d) => d.getNamedImports().map((n) => [n.getAliasNode()?.getText() ?? n.getName(), d.getModuleSpecifierValue()] as const)))
  const initializer = sf.getVariableDeclarationOrThrow(variable).getInitializerOrThrow()
  const entries = Node.isObjectLiteralExpression(initializer)
    ? initializer.getProperties().flatMap((p) => (Node.isPropertyAssignment(p) ? [{ name: p.getNameNode().getText().replace(/^["']|["']$/g, ""), value: p.getInitializer() }] : []))
    : Node.isArrayLiteralExpression(initializer)
      ? initializer.getElements().map((e) => {
          const name = Node.isObjectLiteralExpression(e) ? e.getProperty("name") : undefined
          return { name: Node.isPropertyAssignment(name) ? name.getInitializer()?.getText().replace(/^["']|["']$/g, "") : undefined, value: e }
        })
      : []
  const names = new Set<string>()
  for (const { name, value } of entries) {
    const scene = Node.isObjectLiteralExpression(value) ? value.getProperty("Scene") : undefined
    const component = Node.isPropertyAssignment(scene) ? scene.getInitializer()?.getText() : Node.isShorthandPropertyAssignment(scene) ? scene.getName() : undefined
    if (name && component && source.get(component) === `./${name}`) names.add(name)
  }
  return names
}
const playgroundScenes = registered("playground/src/items/index.tsx", "items")
const smokeScenes = registered("fixtures/smoke/scenes/index.tsx", "scenes")

function missingFor(item: (typeof registry.items)[number]): string[] {
  const missing: string[] = []
  const primary = item.files?.find((file) => file.type === item.type)?.path
  if (primary && /\.tsx?$/.test(primary)) {
    const base = primary.replace(/\.tsx?$/, "")
    if (!existsSync(path.join(ROOT, `${base}.test.tsx`)) && !existsSync(path.join(ROOT, `${base}.test.ts`))) missing.push(`a test beside its primary file: ${base}.test.ts or .test.tsx`)
  }
  if (!existsSync(path.join(ROOT, `playground/src/items/${item.name}.tsx`))) missing.push(`a playground scene: playground/src/items/${item.name}.tsx`)
  else if (!playgroundScenes.has(item.name)) missing.push(`an entry for its scene in the \`items\` map of playground/src/items/index.tsx`)
  if (item.type !== "registry:theme") {
    if (!existsSync(path.join(ROOT, `fixtures/smoke/scenes/${item.name}.tsx`))) missing.push(`a smoke scene: fixtures/smoke/scenes/${item.name}.tsx`)
    else if (!smokeScenes.has(item.name)) missing.push(`an entry for its smoke scene in the \`scenes\` array of fixtures/smoke/scenes/index.tsx`)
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
      for (const scope of [item.cssVars?.light, item.cssVars?.dark]) for (const token of Object.keys(scope ?? {})) if (!TYPOGRAPHY_TOKEN.test(token) && token !== "radius") declared.add(token)
    }
    expect([...listed].sort(), "fixtures/smoke/scenes/index.tsx `tokens` must name every color token in an item's cssVars, and only those").toEqual([...declared].sort())
  })
})
