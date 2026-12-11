/**
 * Startup guard. Pi imports every extension entry before its first paint; a
 * static `effect` import there costs ~110 ms. From an entry, the static import
 * graph (relative modules followed transitively) may reach only the packages
 * below; the program loads via import(), which this scan does not follow.
 */
import { assert, describe, it } from "@effect/vitest"
import { existsSync, readdirSync, readFileSync } from "node:fs"
import { dirname, join, relative, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../..")
const extensionsDir = join(root, "agent/extensions")

/**
 * Packages an entry may load at startup: the manifest bridge, pi-schema
 * builders (~4 ms once), and Pi itself, which Pi's loader aliases to the copy
 * it already loaded (dist/core/extensions/loader.js, getAliases).
 */
const ALLOWED_PACKAGES = new Set([
  "@vh/pi-effect/manifest",
  "@earendil-works/pi-schema",
  "@earendil-works/pi-coding-agent"
])

/** Static value imports and re-exports; `import type` and `import("…")` are not matched. */
const STATIC_IMPORT = /^\s*(?:import|export)\s+(?!type\b)(?:[^"';]*?\sfrom\s+)?["']([^"']+)["']/gm

/** Every package the static import graph from `entry` reaches, with the file that imports it. */
const reachedPackages = (entry: string): ReadonlyArray<string> => {
  const seen = new Set<string>()
  const packages: Array<string> = []
  const visit = (file: string): void => {
    if (seen.has(file)) return
    seen.add(file)
    for (const [, specifier = ""] of readFileSync(file, "utf8").matchAll(STATIC_IMPORT)) {
      if (specifier.startsWith(".")) visit(resolve(dirname(file), specifier))
      else packages.push(`${specifier} (from ${relative(extensionsDir, file)})`)
    }
  }
  visit(entry)
  return packages
}

const children = readdirSync(extensionsDir, { withFileTypes: true }).filter((d) => d.name !== "node_modules")

const entries = children
  .filter((d) => d.isDirectory() && existsSync(join(extensionsDir, d.name, "package.json")))
  .flatMap((d) => {
    const pkg: { pi?: { extensions?: ReadonlyArray<string> } } = JSON.parse(
      readFileSync(join(extensionsDir, d.name, "package.json"), "utf8")
    )
    return (pkg.pi?.extensions ?? []).map((entry) => ({ name: d.name, file: join(extensionsDir, d.name, entry) }))
  })

describe("extension entries", () => {
  it("are all workspace packages, so each one goes through this guard", () => {
    const strays = children
      .filter((d) => !d.isDirectory() || !existsSync(join(extensionsDir, d.name, "package.json")))
      .map((d) => d.name)
    assert.deepStrictEqual(strays, [])
    assert.strictEqual(new Set(entries.map((e) => e.name)).size, children.length)
  })

  for (const { name, file } of entries) {
    it(`${name} reaches no heavy package at startup`, () => {
      const heavy = reachedPackages(file).filter((p) => !ALLOWED_PACKAGES.has(p.slice(0, p.indexOf(" "))))
      assert.deepStrictEqual(heavy, [])
    })
  }
})
