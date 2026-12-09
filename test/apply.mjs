/**
 * Loads the manager against a stand-in context and drives its HTTP API:
 * discovery, group mutation, per-node flags, bulk actions, and the
 * per-conversation selection.
 *
 * Usage: node test/apply.mjs
 */

import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const scratch = await mkdtemp(join(tmpdir(), 'dsh-skills-manager-apply-'))
process.env.DSH_HOME = scratch
// The external-agent scan reads the user home; point it at the scratch tree so
// the test never looks at the machine running it.
const fakeHome = join(scratch, 'user')
process.env.USERPROFILE = fakeHome
process.env.HOME = fakeHome

const { apply, inject, name: pluginName } = await import('../bundle/index.js')
const { paths } = await import('../bundle/lib/state.js')

let failures = 0
function check(condition, message) {
  if (condition) return
  failures += 1
  console.error(`FAIL ${message}`)
}

// One managed skill and one .NET-source skill on disk.
const managed = join(paths().managedSkillsDir, 'alpha-demo')
await mkdir(managed, { recursive: true })
await writeFile(join(managed, 'SKILL.md'), '---\nname: alpha-demo\ndescription: "A demo skill."\nlicense: MIT\n---\n\n# Alpha\n\nBody.\n', 'utf8')
const dotnet = join(paths().dotnetSkillsDir, 'beta-net')
await mkdir(dotnet, { recursive: true })
await writeFile(join(dotnet, 'SKILL.md'), '---\nname: beta-net\ndescription: "A .NET skill."\nlicense: MIT\n---\n\n# Beta\n\nBody.\n', 'utf8')
// One skill that another agent installed outside the manager.
const externalDir = join(fakeHome, '.cc-switch', 'skills', 'gamma-ext')
await mkdir(join(externalDir, 'reference'), { recursive: true })
await writeFile(join(externalDir, 'SKILL.md'), '---\nname: gamma-ext\ndescription: "Installed by another agent."\n---\n\n# Gamma\n\nExternal body v1.\n', 'utf8')
await writeFile(join(externalDir, 'reference', 'notes.md'), '# external notes\n', 'utf8')

const logs = []
const disposers = []
const sessionHandlers = []
let route
let provider
const ctx = {
  logger: { info: (message) => logs.push(`info ${message}`), warn: (message) => logs.push(`warn ${message}`) },
  skills: {
    registerProvider: (create) => {
      const controller = new AbortController()
      provider = create({ signal: controller.signal, invalidate: () => {} })
      return () => controller.abort(new Error('disposed'))
    },
  },
  webServer: {
    register: (definition) => {
      route = definition
      return () => { route = undefined }
    },
  },
  effect: (setup) => {
    const dispose = setup()
    if (typeof dispose === 'function') disposers.push(dispose)
    return dispose
  },
  // Skill-usage tracking subscribes to Session events; this stand-in records the
  // handler so the test can replay one `tool/call` + result pair through it.
  on: (event, handler) => {
    if (event === 'session/event') sessionHandlers.push(handler)
    return () => {}
  },
  get: () => undefined,
}

/** One fake HTTP exchange against the prefix route. */
function exchange(method, pathname, body) {
  return new Promise((resolve, reject) => {
    const listeners = new Map()
    const req = {
      method,
      url: pathname,
      headers: { host: '127.0.0.1:1' },
      on(event, handler) {
        const list = listeners.get(event) ?? []
        list.push(handler)
        listeners.set(event, list)
        return req
      },
      destroy() {
        reject(new Error('destroyed'))
      },
      resume() {
        // The fake request is already fully buffered; draining is a no-op.
      },
    }
    const result = { status: 200, headers: {}, body: '' }
    const res = {
      writeHead(status, headers) {
        result.status = status
        result.headers = headers ?? {}
        return res
      },
      end(text) {
        if (text !== undefined) result.body += String(text)
        resolve(result)
      },
    }
    route.handler(req, res).then(
      () => { if (result.body === '' && result.status === 200) resolve(result) },
      reject,
    )
    setTimeout(() => {
      const emit = (event, value) => { for (const handler of listeners.get(event) ?? []) handler(value) }
      if (body !== undefined) emit('data', Buffer.from(JSON.stringify(body)))
      emit('end')
    }, 0)
  })
}

async function readState(query = '') {
  const response = await exchange('GET', `/skills-manager/api/state${query}`)
  check(response.status === 200, `GET api/state answers 200 (${response.status})`)
  return JSON.parse(response.body)
}

async function post(path, body) {
  const response = await exchange('POST', path, body)
  const parsed = JSON.parse(response.body)
  return { response, parsed }
}

check(pluginName === 'skills-manager', 'plugin name')
check(inject.includes('skills') && inject.includes('webServer'), 'inject covers skills and webServer')

apply(ctx)
check(route !== undefined && route.kind === 'prefix' && route.path === '/skills-manager', 'the prefix route is registered')
check(provider !== undefined, 'the skill provider is registered')

// 1. Discovery materializes one group per source.
let state = await readState()
check(state.ok === true, 'state answers ok')
check(state.skills.length === 2, `both skills are discovered (${state.skills.length})`)
check(state.groups.length === 2, `one group per source (${state.groups.length})`)
const managedGroup = state.groups.find((group) => group.name === '本地导入')
const dotnetGroup = state.groups.find((group) => group.name === 'dotnet')
check(managedGroup !== undefined && dotnetGroup !== undefined, 'both default groups exist')
check(dotnetGroup.auto === false, 'the .NET group is not automatic by default')
check(state.roots.dotnet === undefined, 'the .NET installer directory is not listed as an install root')
check(typeof state.roots.managed === 'string' && state.roots.managed.includes('skills-manager'), 'the managed root is listed')
check(state.session.effective.length === 1 && state.session.effective[0] === 'alpha-demo', 'a fresh conversation gets only the automatic skill')

// 2. Provider gating follows the tree and the conversation's selection.
const visible = await provider.list({ scope: { id: 'session-test' }, cwd: scratch })
check(visible.length === 1 && visible[0].name === 'alpha-demo', 'the provider publishes the automatic skill')
const body = await provider.get(visible[0], { scope: { id: 'session-test' }, cwd: scratch })
check(body !== undefined && body.content.includes('Alpha'), 'the provider loads the body')

// 3. Group create, rename, move.
let result = await post('/skills-manager/api/group', { action: 'create', name: '实验组', parentId: managedGroup.id })
check(result.parsed.ok === true, `creating a group succeeds (${result.response.status} ${result.parsed.error ?? ''})`)
const created = result.parsed.state?.groups?.find((group) => group.name === '实验组')
check(created !== undefined && created.parentId === managedGroup.id, 'the new group is a child of the requested parent')
check(result.parsed.state?.groups?.some((group) => group.id === created.id && group.parentId === managedGroup.id), 'the state reflects the nesting')

result = await post('/skills-manager/api/group', { action: 'rename', id: created.id, name: '实验组二' })
check(result.parsed.state.groups.some((group) => group.id === created.id && group.name === '实验组二'), 'renaming works')

result = await post('/skills-manager/api/group', { action: 'move', id: created.id, parentId: dotnetGroup.id })
check(result.parsed.state.groups.some((group) => group.id === created.id && group.parentId === dotnetGroup.id), 'moving works')
result = await post('/skills-manager/api/group', { action: 'move', id: created.id, parentId: created.id })
check(result.response.status === 400, 'moving a group under itself is rejected')
result = await post('/skills-manager/api/group', { action: 'delete', id: created.id })
check(result.parsed.ok === true && !result.parsed.state.groups.some((group) => group.id === created.id), 'deleting works')

// 4. Per-node flags, including clearing back to inherit.
result = await post('/skills-manager/api/set', { target: `skill:alpha-demo`, enabled: false })
check(result.parsed.state.skills.find((skill) => skill.name === 'alpha-demo').enabled === false, 'a skill can be disabled')
check(result.parsed.state.session.effective.length === 0, 'a disabled skill leaves the conversation')
result = await post('/skills-manager/api/set', { target: `skill:alpha-demo`, enabled: null })
check(result.parsed.state.skills.find((skill) => skill.name === 'alpha-demo').enabled === true, 'clearing the override restores inheritance')

result = await post('/skills-manager/api/set', { target: `skill:alpha-demo`, scope: 'workspace:C:\\elsewhere' })
let scoped = result.parsed.state.skills.find((skill) => skill.name === 'alpha-demo')
check(scoped.scope === 'workspace:C:\\elsewhere', 'a workspace scope is stored')
check(result.parsed.state.session.effective.length === 0, 'a workspace-scoped skill leaves a conversation outside it')
result = await post('/skills-manager/api/set', { target: `skill:alpha-demo`, scope: 'global' })
check(result.parsed.state.session.effective.length === 1, 'setting the scope back to global restores it')

// 5. Bulk: disable a subtree, then keep exactly one skill.
result = await post('/skills-manager/api/bulk', { groupId: managedGroup.id, enabled: false })
check(result.parsed.state.session.effective.length === 0, 'disabling a group silences its skills')
result = await post('/skills-manager/api/bulk', { groupId: managedGroup.id, enabled: true })
check(result.parsed.state.session.effective.length === 1, 'enabling the group publishes them again')
result = await post('/skills-manager/api/bulk', { groupId: managedGroup.id, only: 'alpha-demo' })
check(result.parsed.state.session.effective.length === 1, '只启用这一个 keeps the survivor')
result = await post('/skills-manager/api/bulk', { groupId: managedGroup.id, only: 'nope' })
check(result.response.status === 400, 'only with an unknown skill is rejected')

// 6. The conversation selection: custom narrows, auto restores.
result = await post('/skills-manager/api/session', { sessionId: 'session-test', mode: 'custom', skills: [] })
check(result.parsed.ok === true && result.parsed.state.session.mode === 'custom', 'a custom selection is stored')
check(result.parsed.state.session.effective.length === 0, 'an empty custom selection publishes nothing')
check((await provider.list({ scope: { id: 'session-test' }, cwd: scratch })).length === 0, 'the provider agrees with the empty selection')
result = await post('/skills-manager/api/session', { sessionId: 'session-test', mode: 'custom', skills: ['beta-net'] })
check(result.parsed.state.session.effective.includes('beta-net'), 'a manually picked .NET skill publishes')
result = await post('/skills-manager/api/session', { sessionId: 'session-test', mode: 'auto' })
check(result.parsed.state.session.effective.length === 1, 'reverting to auto restores the default set')

// 7. The page and its assets are served.
for (const [path, type] of [['/', 'text/html'], ['/app.css', 'text/css'], ['/app.js', 'javascript']]) {
  const response = await exchange('GET', `/skills-manager${path}`)
  check(response.status === 200 && String(response.headers['content-type']).includes(type), `${path} is served (${response.status})`)
}
const page = await exchange('GET', '/skills-manager/')
for (const id of ['check-updates', 'notice', 'add-tabs', 'pane-local', 'pane-registry', 'updates', 'local-results', 'updates-results']) {
  check(String(page.body).includes(`id="${id}"`), `the page carries #${id}`)
}

// 8. Bad input is rejected without a crash.
const badJson = await exchange('POST', '/skills-manager/api/group')
check(badJson.status === 200 || badJson.status === 400, 'an empty body does not crash')
const unknown = await post('/skills-manager/api/set', { target: 'g-zzzzzz', enabled: true })
check(unknown.response.status === 400, 'an unknown group is a 400')
const oversized = await exchange('POST', '/skills-manager/api/updates/apply', { padding: 'x'.repeat(300 * 1024) })
check(oversized.status === 413, `an oversized body answers 413 instead of hanging (${oversized.status})`)

// 9. Usage tracking: the session event stream decides what counts as usage.
await new Promise((resolve) => setTimeout(resolve, 60))
const replay = (event) => { for (const handler of sessionHandlers) handler({ id: 'session-usage' }, event) }
replay({ type: 'tool/call', data: { turn: 2, callId: 'c1', name: 'skill', arguments: '{"name":"alpha-demo"}' } })
replay({ type: 'tool/result', data: { message: { toolCallId: 'c1', isError: false } } })
replay({ type: 'tool/call', data: { turn: 2, callId: 'c2', name: 'skill', arguments: '{"name":"ghost-skill"}' } })
replay({ type: 'tool/result', data: { message: { toolCallId: 'c2', isError: true } } })
const usage = JSON.parse((await exchange('GET', '/skills-manager/api/usage?sessionId=session-usage')).body)
check(usage.ok === true && usage.names.length === 1 && usage.names[0] === 'alpha-demo', `usage counts the successful load only (${JSON.stringify(usage.names)})`)
check(usage.turns?.['2']?.length === 1, 'usage keeps the turn it happened on')

// 10. Local scan → import → update check → update apply, through the HTTP surface.
const localScanResponse = await exchange('GET', '/skills-manager/api/local/scan')
const localScan = JSON.parse(localScanResponse.body)
check(localScanResponse.status === 200 && localScan.ok === true, 'the local scan answers')
const gamma = (localScan.skills ?? []).find((skill) => skill.name === 'gamma-ext')
check(gamma !== undefined && gamma.existing === null, `an external skill is importable (${localScan.skills?.length ?? 0} found)`)
if (gamma !== undefined) {
  const imported = await post('/skills-manager/api/local/import', { picks: [{ source: gamma.sourceId, slug: gamma.slug }] })
  check(imported.response.status === 200 && imported.parsed.ok === true, `the import answers 200 (${imported.response.status} ${imported.parsed.error ?? ''})`)
  check(imported.parsed.imported?.length === 1, 'the import reports one skill')
  check(imported.parsed.state.skills.some((skill) => skill.name === 'gamma-ext'), 'the imported skill joins the board')
  check((await readFile(join(paths().managedSkillsDir, 'gamma-ext', 'reference', 'notes.md'), 'utf8')).includes('external notes'), 'supporting files are copied into the managed store')
  const registryEntry = imported.parsed.state.registry.skills.find((entry) => entry.slug === 'gamma-ext')
  check(registryEntry?.origin?.kind === 'local' && registryEntry.origin.agent === 'CC Switch', 'the state exposes the local origin')

  let checked = await post('/skills-manager/api/updates/check', {})
  check(checked.response.status === 200 && checked.parsed.ok === true, 'the update check answers')
  check(checked.parsed.counts?.total === 1, `the check covers the imported skill (${checked.parsed.counts?.total})`)
  check(checked.parsed.counts?.updatable === 0, 'an unchanged origin is not marked updatable')
  check(checked.parsed.state.registry.skills[0]?.update?.status === 'current', 'the state carries the check result')

  await writeFile(join(externalDir, 'SKILL.md'), '---\nname: gamma-ext\ndescription: "Installed by another agent."\n---\n\n# Gamma\n\nExternal body v2.\n', 'utf8')
  checked = await post('/skills-manager/api/updates/check', {})
  check(checked.parsed.counts?.updatable === 1, 'a changed origin is detected')
  const applied = await post('/skills-manager/api/updates/apply', { slugs: ['gamma-ext'] })
  check(applied.response.status === 200 && applied.parsed.ok === true, `the update applies (${applied.response.status} ${applied.parsed.error ?? ''})`)
  check(applied.parsed.updated?.length === 1 && applied.parsed.failed?.length === 0, 'the update reports success')
  check((await readFile(join(paths().managedSkillsDir, 'gamma-ext', 'SKILL.md'), 'utf8')).includes('v2'), 'the managed copy is replaced')
  check((await readFile(join(paths().managedSkillsDir, 'gamma-ext', 'reference', 'notes.md'), 'utf8')).includes('external notes'), 'supporting files survive an update')
  check(applied.parsed.state.registry.skills[0]?.update?.status === 'current', 'the update record becomes current')
}

for (const dispose of disposers.reverse()) dispose()
await new Promise((resolve) => setTimeout(resolve, 150))
await rm(scratch, { recursive: true, force: true })
for (const line of logs) console.log(`  log: ${line}`)
console.log(failures === 0 ? '\nOK: the manager API, tree flags, bulk actions and conversation selection work' : `\nFAILED: ${failures} check(s)`)
process.exit(failures === 0 ? 0 : 1)
