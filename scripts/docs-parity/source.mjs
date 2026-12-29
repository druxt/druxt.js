// Reads the 2.x sources into the same inventory as baseline.mjs: each
// documented symbol and member, with its description, described parameters
// and examples, named as druxt-docgen named them.
//
// The composition shapes are read too: a props object's keys, a component's
// spread props, the contract a component passes to useDruxtModule() in
// setup (as `<Component>.druxt.<hook>`), and a Pinia store's state.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import path from 'node:path'
import ts from 'typescript'

const COMPONENT_GROUPS = ['props', 'computed', 'methods', 'druxt', 'watch']

/**
 * Every .ts and .vue file under a directory.
 *
 * @param {string} dir - The directory.
 * @returns {string[]} File paths.
 */
function files(dir) {
  return readdirSync(dir).flatMap((name) => {
    const file = path.join(dir, name)
    if (statSync(file).isDirectory()) return files(file)
    return /\.(ts|vue)$/.test(name) && !name.endsWith('.d.ts') ? [file] : []
  })
}

/**
 * The JSDoc on a node: its description, `@param` tags and `@example` tags.
 *
 * @param {ts.Node} node - A declaration.
 */
function doc(node) {
  const docs = ts.getJSDocCommentsAndTags(node).filter(ts.isJSDoc)
  const text = (comment) => (typeof comment === 'string' ? comment : ts.getTextOfJSDocComment(comment) || '')
  const description = docs.map((d) => text(d.comment)).join(' ').trim()
  const tags = docs.flatMap((d) => d.tags || [])
  const params = tags.filter(ts.isJSDocParameterTag)
  return {
    description: description.length > 0,
    arity: arity(node),
    params: params.length,
    describedParams: params.filter((p) => text(p.comment).replace(/^-\s*/, '').trim().length > 0).length,
    examples: tags.filter((t) => t.tagName.text === 'example').length,
  }
}

/**
 * How many parameters a declaration takes, as 1.x documented them: a
 * destructured parameter counts once, plus once per field, `context.name`.
 *
 * @param {ts.Node} node - A function, method, or property holding one.
 */
function arity(node) {
  let fn = node
  if (ts.isPropertyAssignment(node) || ts.isPropertyDeclaration(node)) fn = node.initializer
  if (ts.isVariableStatement(node)) fn = node.declarationList.declarations[0]?.initializer
  if (!fn || !('parameters' in fn) || !Array.isArray(fn.parameters)) return 0
  return fn.parameters.reduce((n, p) => n + 1 + (ts.isObjectBindingPattern(p.name) ? p.name.elements.length : 0), 0)
}

/** The name a property assignment or method declares. */
const memberName = (member) => (member.name && (ts.isIdentifier(member.name) || ts.isStringLiteral(member.name)) ? member.name.text : undefined)

/** An expression without the `as const`, `satisfies` or parentheses around it. */
function unwrap(expression) {
  let e = expression
  while (e && (ts.isAsExpression(e) || ts.isSatisfiesExpression(e) || ts.isParenthesizedExpression(e) || ts.isTypeAssertionExpression(e))) e = e.expression
  return e
}

/** The members an object has: of those with one name, the last, which replaces the others. */
const effective = (list) => [...new Map(list.map((member) => [member.name, member])).values()]

/**
 * The members of an object literal, with each `...spread` of an identifier
 * replaced by the members of the object it names.
 *
 * @param {ts.ObjectLiteralExpression} object - The object.
 * @param {(name: string) => ts.ObjectLiteralExpression | undefined} resolve - Finds the object an identifier names.
 * @param {number} depth - How many spreads deep this is, against cycles.
 * @returns {{ name: string, node: ts.Node }[]} The members, by name.
 */
function members(object, resolve, depth = 0) {
  return effective(object.properties.flatMap((property) => {
    if (ts.isSpreadAssignment(property)) {
      const target = depth < 5 && ts.isIdentifier(property.expression) ? resolve(property.expression.text) : undefined
      return target ? members(target, resolve, depth + 1) : []
    }
    const name = memberName(property)
    return name ? [{ name, node: property }] : []
  }))
}

/**
 * The declarations directly in a function's body, by name.
 *
 * @param {ts.Node} fn - The function.
 * @returns {Map<string, ts.VariableDeclaration>} Its variables.
 */
function locals(fn) {
  const map = new Map()
  for (const statement of fn.body && ts.isBlock(fn.body) ? fn.body.statements : []) {
    if (!ts.isVariableStatement(statement)) continue
    for (const declaration of statement.declarationList.declarations) if (ts.isIdentifier(declaration.name)) map.set(declaration.name.text, declaration)
  }
  return map
}

/** What a function returns at its end: an arrow's expression, or its last `return`. */
function returned(fn) {
  if (!fn.body) return undefined
  if (!ts.isBlock(fn.body)) return unwrap(fn.body)
  return unwrap(fn.body.statements.filter(ts.isReturnStatement).at(-1)?.expression)
}

/**
 * The members of a contract, with each `...spread` replaced by the members it adds.
 *
 * A contract is an object literal, a name for one, or a call of a function that returns one, such as
 * `entityContract({ props })`. A function that returns the contract it was given with more hooks is followed too.
 *
 * @param {ts.Expression} expression - The contract.
 * @param {object} scope - Where its names are declared.
 * @param {Map<string, ts.VariableDeclaration>} scope.declared - The variables of the function it is in.
 * @param {Map<string, Function>} scope.given - What gives the members of each parameter of that function.
 * @param {Function} scope.resolve - Finds what a name outside the function stands for.
 * @param {number} depth - How many contracts deep this is, against cycles.
 * @returns {{ name: string, node: ts.Node }[]} The members, by name.
 */
function contractMembers(expression, scope, depth = 0) {
  const e = unwrap(expression)
  if (!e || depth > 9) return []
  if (ts.isObjectLiteralExpression(e)) {
    return effective(e.properties.flatMap((property) => {
      if (ts.isSpreadAssignment(property)) return contractMembers(property.expression, scope, depth + 1)
      const name = memberName(property)
      if (!name) return []
      // `{ componentOptions }`: the JSDoc is on the declaration it is short for.
      const declaration = ts.isShorthandPropertyAssignment(property) && scope.declared.get(name)
      return [{ name, node: declaration ? declaration.parent.parent : property }]
    }))
  }
  if (ts.isIdentifier(e)) {
    const given = scope.given.get(e.text)
    if (given) return given(depth + 1)
    const initializer = scope.declared.get(e.text)?.initializer
    return contractMembers(initializer || scope.resolve(e.text), scope, depth + 1)
  }
  const found = ts.isCallExpression(e) && ts.isIdentifier(e.expression) && scope.resolve(e.expression.text, 'function')
  if (!found) return []
  const { fn, resolve } = found
  const given = new Map(fn.parameters.flatMap((parameter, i) => (ts.isIdentifier(parameter.name) && e.arguments[i]
    ? [[parameter.name.text, (deeper) => contractMembers(e.arguments[i], scope, deeper)]]
    : [])))
  return contractMembers(returned(fn), { declared: locals(fn), given, resolve }, depth + 1)
}

/**
 * The contract a component's `setup` passes to `useDruxtModule(props, contract)`.
 *
 * @param {ts.Node} setup - The `setup` method or property.
 * @param {Function} resolve - Finds what a name outside `setup` stands for.
 * @returns {{ hooks: { name: string, node: ts.Node }[], owner: ts.Node } | undefined} The contract's members, and the node its JSDoc sits on.
 */
function setupContract(setup, resolve) {
  let call
  const declared = new Map()
  const visit = (node) => {
    if (ts.isCallExpression(node) && node.expression.getText() === 'useDruxtModule' && node.arguments.length > 1) call ??= node
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) declared.set(node.name.text, node)
    ts.forEachChild(node, visit)
  }
  visit(setup)
  if (!call) return undefined
  const argument = unwrap(call.arguments[1])
  const hooks = contractMembers(argument, { declared, given: new Map(), resolve })
  if (!hooks.length) return undefined
  if (ts.isIdentifier(argument)) {
    // The JSDoc of `const contract = {...}` sits on its statement.
    const local = declared.get(argument.text)
    return { hooks, owner: local ? local.parent.parent : resolve(argument.text) || argument }
  }
  // The JSDoc of `viewsContract({ props })` is the function's.
  const made = ts.isCallExpression(argument) && ts.isIdentifier(argument.expression) && resolve(argument.expression.text, 'function')
  return { hooks, owner: made ? made.owner : argument }
}

/**
 * Entries for a component or mixin options object, as `Name.group.member`.
 *
 * @param {string} name - The component or mixin name.
 * @param {ts.ObjectLiteralExpression} object - Its options.
 * @param {ts.Node} owner - The node its own JSDoc sits on.
 * @param {string} pkg - The package.
 * @param {Function} resolve - Finds the object an identifier names, or with `'function'`, the function.
 */
function componentEntries(name, object, owner, pkg, resolve) {
  // What it inherits from: `extends` and `mixins`, by identifier.
  const bases = []
  for (const property of object.properties) {
    if (!ts.isPropertyAssignment(property)) continue
    const key = memberName(property)
    if (key === 'extends' && ts.isIdentifier(property.initializer)) bases.push(property.initializer.text)
    if (key === 'mixins' && ts.isArrayLiteralExpression(property.initializer)) {
      bases.push(...property.initializer.elements.filter(ts.isIdentifier).map((e) => e.text))
    }
  }
  const entries = [{ package: pkg, id: name, bases, ...doc(owner) }]
  for (const property of object.properties) {
    const group = memberName(property)
    if (!group) continue
    const initializer = ts.isPropertyAssignment(property) ? property.initializer : undefined
    // `props: druxtRouterProps` is the props object it names.
    const value = initializer && ts.isIdentifier(initializer) ? resolve(initializer.text) : initializer
    if (COMPONENT_GROUPS.includes(group) || group === 'mixins' || group === 'extends') {
      entries.push({ package: pkg, id: `${name}.${group}`, ...doc(property) })
    }
    if (COMPONENT_GROUPS.includes(group) && value && ts.isObjectLiteralExpression(value)) {
      // A spread props object, `...druxtModuleProps`, gives its keys.
      for (const member of members(value, resolve)) entries.push({ package: pkg, id: `${name}.${group}.${member.name}`, ...doc(member.node) })
    } else if (['data', 'fetch', 'fetchKey', 'head', 'render', 'setup'].includes(group)) {
      entries.push({ package: pkg, id: `${name}.${group}`, ...doc(property) })
    }
    // The contract passed to useDruxtModule() in setup: 1.x's `druxt: {}` hooks.
    const contract = group === 'setup' && setupContract(property, resolve)
    if (contract) {
      entries.push({ package: pkg, id: `${name}.druxt`, ...doc(contract.owner) })
      for (const member of contract.hooks) entries.push({ package: pkg, id: `${name}.druxt.${member.name}`, ...doc(member.node) })
    }
  }
  return entries
}

/** The options object of `defineComponent({...})` or `defineStore(id, {...})`, if that is what an expression is. */
function definedObject(expression, callee) {
  if (!expression || !ts.isCallExpression(expression) || expression.expression.getText() !== callee) return undefined
  return expression.arguments.find(ts.isObjectLiteralExpression)
}

/**
 * The entries of one source file.
 *
 * @param {string} file - A .ts or .vue file.
 * @param {string} pkg - The package it belongs to.
 * @param {string} [root] - The repository root, to resolve a props object spread from another file or package.
 * @returns {object[]} One entry per documented symbol or member.
 */
export function fileEntries(file, pkg, root) {
  const parsed = parse(file)
  if (parsed.setup) {
    // `<script setup>`: the component, by file name, with its first comment as its doc.
    const first = parsed.source.statements.find((s) => ts.getJSDocCommentsAndTags(s).length)
    return [{ package: pkg, id: path.basename(file, '.vue'), ...(first ? doc(first) : { description: false, params: 0, describedParams: 0, examples: 0 }) }]
  }
  const { source } = parsed
  const resolve = resolver(source, pkg, root)
  const entries = []
  // Exported inline, or by name in an `export { }` clause or `export default`.
  const named = new Set()
  for (const statement of source.statements) {
    if (ts.isExportDeclaration(statement) && statement.exportClause && ts.isNamedExports(statement.exportClause)) {
      for (const element of statement.exportClause.elements) named.add((element.propertyName || element.name).text)
    }
    if (ts.isExportAssignment(statement) && ts.isIdentifier(statement.expression)) named.add(statement.expression.text)
  }
  const exported = (node) => (ts.getCombinedModifierFlags(node) & ts.ModifierFlags.Export) !== 0
    || (node.name && named.has(node.name.text))
    || (ts.isVariableStatement(node) && node.declarationList.declarations.some((d) => ts.isIdentifier(d.name) && named.has(d.name.text)))

  for (const statement of source.statements) {
    // `export { default as X } from './X'`: a re-export with its own JSDoc.
    if (ts.isExportDeclaration(statement) && statement.moduleSpecifier && statement.exportClause && ts.isNamedExports(statement.exportClause) && ts.getJSDocCommentsAndTags(statement).length) {
      for (const element of statement.exportClause.elements) entries.push({ package: pkg, id: element.name.text, ...doc(statement) })
      continue
    }
    if (ts.isExportAssignment(statement)) {
      if (definedObject(statement.expression, 'defineNuxtModule')) {
        entries.push({ package: pkg, id: 'module', ...doc(statement) })
        continue
      }
      const object = definedObject(statement.expression, 'defineComponent')
      if (object) {
        const nameProp = object.properties.find((p) => memberName(p) === 'name' && ts.isPropertyAssignment(p))
        const name = nameProp && ts.isStringLiteral(nameProp.initializer) ? nameProp.initializer.text : path.basename(file).replace(/\.(ts|vue)$/, '')
        entries.push(...componentEntries(name, object, statement, pkg, resolve))
      }
    } else if (ts.isClassDeclaration(statement) && statement.name && exported(statement)) {
      const name = statement.name.text
      entries.push({ package: pkg, id: name, ...doc(statement) })
      for (const member of statement.members) {
        if (ts.isConstructorDeclaration(member)) entries.push({ package: pkg, id: `${name}.constructor`, ...doc(member) })
        const id = memberName(member)
        if (!id || (ts.getCombinedModifierFlags(member) & ts.ModifierFlags.Private)) continue
        // An overloaded method's JSDoc sits on its first signature, so it counts once.
        if (entries.some((e) => e.id === `${name}.${id}`)) continue
        entries.push({ package: pkg, id: `${name}.${id}`, ...doc(member) })
      }
    } else if ((ts.isFunctionDeclaration(statement) || ts.isInterfaceDeclaration(statement) || ts.isTypeAliasDeclaration(statement)) && statement.name && exported(statement)) {
      entries.push({ package: pkg, id: statement.name.text, ...doc(statement) })
      if (ts.isInterfaceDeclaration(statement)) {
        for (const member of statement.members) {
          const id = memberName(member)
          if (id) entries.push({ package: pkg, id: `${statement.name.text}.${id}`, ...doc(member) })
        }
      }
    } else if (ts.isVariableStatement(statement)) {
      for (const declaration of statement.declarationList.declarations) {
        if (!ts.isIdentifier(declaration.name)) continue
        // A component or store defined locally and exported by name later, such as DruxtModule, counts too.
        if (!exported(statement) && !definedObject(declaration.initializer, 'defineComponent') && !definedObject(declaration.initializer, 'defineStore')) continue
        const name = declaration.name.text
        const component = definedObject(declaration.initializer, 'defineComponent')
        const store = definedObject(declaration.initializer, 'defineStore')
        if (component) entries.push(...componentEntries(name, component, statement, pkg, resolve))
        else if (store) {
          entries.push({ package: pkg, id: name, ...doc(statement) })
          for (const group of store.properties) {
            const groupName = memberName(group)
            // The state is a function returning it: one entry, for the state type.
            if (groupName === 'state') entries.push({ package: pkg, id: `${name}.state`, ...doc(group) })
            if (!groupName || !ts.isPropertyAssignment(group) || !ts.isObjectLiteralExpression(group.initializer)) continue
            for (const member of group.initializer.properties) {
              const id = memberName(member)
              if (id) entries.push({ package: pkg, id: `${name}.${groupName}.${id}`, ...doc(member) })
            }
          }
        } else {
          entries.push({ package: pkg, id: name, ...doc(statement) })
          // A props object, `druxtRouterProps`, gives each key with its JSDoc.
          const object = unwrap(declaration.initializer)
          if (object && ts.isObjectLiteralExpression(object)) {
            for (const member of members(object, resolve)) entries.push({ package: pkg, id: `${name}.${member.name}`, ...doc(member.node) })
          }
        }
      }
    }
  }
  return entries
}

const parsed = new Map()

/**
 * A source file's script, parsed once: a `.vue` file's `<script>`, or its
 * `<script setup>` when it has no other.
 *
 * @param {string} file - A .ts or .vue file.
 * @returns {{ source: ts.SourceFile, setup: boolean }} The parsed script.
 */
function parse(file) {
  if (parsed.has(file)) return parsed.get(file)
  let code = readFileSync(file, 'utf8')
  let setup = false
  if (file.endsWith('.vue')) {
    const script = code.match(/<script(?![^>]*\bsetup\b)[^>]*>([\s\S]*?)<\/script>/)
    const setupScript = script ? undefined : code.match(/<script[^>]*\bsetup\b[^>]*>([\s\S]*?)<\/script>/)
    setup = !script
    code = script ? script[1] : setupScript ? setupScript[1] : ''
  }
  const result = { source: ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true), setup }
  parsed.set(file, result)
  return result
}

/**
 * The top-level object literals a file declares, by name.
 *
 * @param {ts.SourceFile} source - The file.
 * @returns {Map<string, ts.ObjectLiteralExpression>} The objects.
 */
function objects(source) {
  const map = new Map()
  for (const statement of source.statements) {
    if (!ts.isVariableStatement(statement)) continue
    for (const declaration of statement.declarationList.declarations) {
      const object = unwrap(declaration.initializer)
      if (ts.isIdentifier(declaration.name) && object && ts.isObjectLiteralExpression(object)) map.set(declaration.name.text, object)
    }
  }
  return map
}

/**
 * The top-level functions a file declares, by name, each with the node its JSDoc sits on.
 *
 * @param {ts.SourceFile} source - The file.
 * @returns {Map<string, { fn: ts.Node, owner: ts.Node }>} The functions.
 */
function functions(source) {
  const map = new Map()
  for (const statement of source.statements) {
    if (ts.isFunctionDeclaration(statement) && statement.name) map.set(statement.name.text, { fn: statement, owner: statement })
    if (!ts.isVariableStatement(statement)) continue
    for (const declaration of statement.declarationList.declarations) {
      const fn = unwrap(declaration.initializer)
      if (ts.isIdentifier(declaration.name) && fn && (ts.isArrowFunction(fn) || ts.isFunctionExpression(fn))) map.set(declaration.name.text, { fn, owner: statement })
    }
  }
  return map
}

/**
 * What a file declares under a name: an object literal, or a function with the resolver of its own file.
 *
 * @param {ts.SourceFile} source - The file.
 * @param {string} pkg - Its package.
 * @param {string} root - The repository root.
 * @param {string} name - The name.
 * @param {'object' | 'function'} kind - What to find.
 */
function declaredIn(source, pkg, root, name, kind) {
  if (kind === 'object') return objects(source).get(name)
  const found = functions(source).get(name)
  return found && { ...found, resolve: resolver(source, pkg, root) }
}

/**
 * Finds what a package declares under a name, in any of its files.
 *
 * @param {string} root - The repository root.
 * @param {string} pkg - The package directory.
 * @param {string} name - The name.
 * @param {'object' | 'function'} kind - What to find.
 */
function packageDeclaration(root, pkg, name, kind) {
  const dir = path.join(root, 'packages', pkg, 'src')
  if (!existsSync(dir)) return undefined
  for (const file of files(dir)) {
    const found = declaredIn(parse(file).source, pkg, root, name, kind)
    if (found) return found
  }
  return undefined
}

/**
 * The file a relative import names.
 *
 * @param {string} from - The importing file.
 * @param {string} specifier - The import, such as `./props`.
 * @returns {string | undefined} The file, or nothing when there is none.
 */
function importedFile(from, specifier) {
  const target = path.resolve(path.dirname(from), specifier)
  return [target, target.replace(/\.m?js$/, '.ts'), `${target}.ts`, `${target}.vue`, path.join(target, 'index.ts')]
    .find((file) => /\.(?:ts|vue)$/.test(file) && existsSync(file))
}

/**
 * Resolves an identifier in a file to the object literal it names, or to the function: declared in the file,
 * imported from the file or the `@druxt/<package>` it names, or else in its own package.
 *
 * @param {ts.SourceFile} source - The file.
 * @param {string} pkg - Its package.
 * @param {string} [root] - The repository root.
 * @returns {Function} The resolver. It takes the name, and `'function'` to find a function in place of an object.
 */
function resolver(source, pkg, root) {
  return (name, kind = 'object') => {
    const local = declaredIn(source, pkg, root, name, kind)
    if (local || !root) return local
    for (const statement of source.statements) {
      const bindings = ts.isImportDeclaration(statement) && statement.importClause?.namedBindings
      if (!bindings || !ts.isNamedImports(bindings)) continue
      const element = bindings.elements.find((e) => e.name.text === name)
      if (!element) continue
      const imported = (element.propertyName || element.name).text
      const specifier = statement.moduleSpecifier.text
      const from = specifier.match(/^@druxt\/([\w-]+)/)
      const file = specifier.startsWith('.') && importedFile(source.fileName, specifier)
      // A file that only passes the name on, such as an index, does not declare it.
      return (file && declaredIn(parse(file).source, pkg, root, imported, kind)) || packageDeclaration(root, from ? from[1] : pkg, imported, kind)
    }
    return packageDeclaration(root, pkg, name, kind)
  }
}

/**
 * The inventory of every package's sources.
 *
 * @param {string} root - The repository root.
 * @param {string[]} packages - Package directories under packages/.
 * @returns {object[]} One entry per documented symbol or member.
 */
export function sourceEntries(root, packages) {
  return packages.flatMap((pkg) => {
    const dir = path.join(root, 'packages', pkg, 'src')
    return existsSync(dir) ? files(dir).flatMap((file) => fileEntries(file, pkg, root)) : []
  })
}
