import { readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const src = join(root, 'packages/breadcrumb/src')

/** Every file under a directory. */
const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    return statSync(path).isDirectory() ? files(path) : [path]
  })

/**
 * Every reference a file makes to the menu package, and whether the compiler removes it.
 *
 * It reads the syntax and not the lines, so an import over several lines, a re-export, `import()` and `require()` all
 * count, in either quotes. An import whose names are each marked `type` counts as one that stays, because the compiler
 * can keep the empty import.
 */
const menuReferences = (code: string): Array<{ text: string, typeOnly: boolean }> => {
  const source = ts.createSourceFile('file.ts', code, ts.ScriptTarget.Latest, true)
  const found: Array<{ text: string, typeOnly: boolean }> = []
  const note = (node: ts.Node, name: ts.Node | undefined, typeOnly: boolean) => {
    if (name && ts.isStringLiteralLike(name) && /^@druxt\/menu(?:\/|$)/.test(name.text)) found.push({ text: node.getText(source), typeOnly })
  }
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node)) note(node, node.moduleSpecifier, !!node.importClause?.isTypeOnly)
    else if (ts.isExportDeclaration(node)) note(node, node.moduleSpecifier, node.isTypeOnly)
    else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)) note(node, node.moduleReference.expression, node.isTypeOnly)
    else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) note(node, node.argument.literal, true)
    else if (ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword || node.expression.getText(source) === 'require')) note(node, node.arguments[0], false)
    ts.forEachChild(node, visit)
  }
  visit(source)
  return found
}

// The menu is an optional integration: a breadcrumb built from a path works with @druxt/menu not installed. So the
// package may name the menu's types, which the compiler removes, and may import nothing else from it.
describe('@druxt/breadcrumb and @druxt/menu', () => {
  it('imports only types from the menu package', () => {
    const imports = files(src).flatMap((file) => menuReferences(readFileSync(file, 'utf8')).map((entry) => ({ file: file.slice(root.length + 1), ...entry })))
    expect(imports.length).toBeGreaterThan(0)
    expect(imports.filter((entry) => !entry.typeOnly)).toEqual([])
  })

  it.each([
    ['an import over several lines', 'import {\n  buildTree,\n} from \'@druxt/menu/tree\''],
    ['double quotes', 'import { buildTree } from "@druxt/menu/tree"'],
    ['an import for its effects', 'import \'@druxt/menu\''],
    ['names marked type one by one', 'import { type DruxtMenuLink } from \'@druxt/menu/tree\''],
    ['a re-export', 'export { buildTree } from \'@druxt/menu/tree\''],
    ['a re-export of everything', 'export * from \'@druxt/menu/tree\''],
    ['import()', 'const load = () => import(\'@druxt/menu/tree\')'],
    ['require()', 'const tree = require(\'@druxt/menu/tree\')'],
  ])('finds a reference that stays when compiled: %s', (_, code) => {
    expect(menuReferences(code).map(({ typeOnly }) => typeOnly)).toEqual([false])
  })

  it('leaves out other packages, and tells a type apart', () => {
    expect(menuReferences('import { x } from \'@druxt/menus\'\nimport { y } from \'@druxt/core\'')).toEqual([])
    const types = 'import type { A } from \'@druxt/menu/tree\'\nexport type { B } from \'@druxt/menu/tree\'\ntype C = import(\'@druxt/menu/tree\').DruxtMenuLink'
    expect(menuReferences(types).map(({ typeOnly }) => typeOnly)).toEqual([true, true, true])
  })

  it('lists the menu as an optional peer, not as a dependency', () => {
    const manifest = JSON.parse(readFileSync(join(root, 'packages/breadcrumb/package.json'), 'utf8')) as {
      dependencies?: Record<string, string>
      peerDependencies?: Record<string, string>
      peerDependenciesMeta?: Record<string, { optional?: boolean }>
    }
    expect(manifest.dependencies).not.toHaveProperty('@druxt/menu')
    expect(manifest.peerDependencies).toHaveProperty('@druxt/menu')
    expect(manifest.peerDependenciesMeta?.['@druxt/menu']?.optional).toBe(true)
  })
})
