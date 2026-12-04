/**
 * Static guard: no bundle module may assign to a `const`.
 *
 * A single `const value = await ...` followed by `value = {...}` shipped once
 * and surfaced in the composer picker as "TypeError: Assignment to constant
 * variable." — a runtime failure `node --check` cannot see.
 *
 * Usage: node test/syntax.mjs
 */

import { createRequire } from 'node:module'
import { readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'

const bundle = new URL('../bundle/', import.meta.url)
let acorn
const anchors = [import.meta.url]
if (typeof process.env.DSH_INSTALL_DIR === 'string' && process.env.DSH_INSTALL_DIR !== '') {
  anchors.push(join(process.env.DSH_INSTALL_DIR, 'index.js'))
}
for (const anchor of anchors) {
  try {
    acorn = createRequire(anchor)('acorn')
    break
  } catch {
    // Try the next anchor: a local devDependency first, the DSH installation next.
  }
}
if (acorn === undefined) {
  console.log('SKIP: acorn is unavailable in this runtime')
  process.exit(0)
}

const files = ['client.js', 'index.js', 'ui/app.js']
for (const name of await readdir(new URL('../bundle/lib/', import.meta.url))) {
  if (name.endsWith('.js')) files.push('lib/' + name)
}

const problems = []
for (const file of files) {
  const source = await readFile(new URL(file, bundle), 'utf8')
  let ast
  try {
    ast = acorn.parse(source, { ecmaVersion: 'latest', sourceType: 'module', locations: true })
  } catch (error) {
    problems.push(file + ': parse failed: ' + error.message)
    continue
  }
  const walk = (node, scope) => {
    if (node === null || typeof node !== 'object') return
    if (Array.isArray(node)) { for (const child of node) walk(child, scope); return }
    if (['Program', 'BlockStatement', 'FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression', 'ForStatement', 'ForOfStatement', 'ForInStatement', 'SwitchStatement', 'CatchClause'].includes(node.type)) {
      scope = new Map(scope)
    }
    if (node.type === 'VariableDeclaration') {
      for (const declaration of node.declarations) {
        if (declaration.id.type === 'Identifier') scope.set(declaration.id.name, declaration.kind)
      }
    }
    if (node.type === 'AssignmentExpression' && node.left.type === 'Identifier' && scope.get(node.left.name) === 'const') {
      problems.push(file + ':' + node.left.loc.start.line + ' assignment to const ' + node.left.name)
    }
    for (const key of Object.keys(node)) {
      if (key === 'loc' || key === 'start' || key === 'end') continue
      walk(node[key], scope)
    }
  }
  walk(ast, new Map())
}

if (problems.length > 0) {
  console.error(problems.join('\n'))
  process.exit(1)
}
console.log('OK: no bundle module assigns to a const')
