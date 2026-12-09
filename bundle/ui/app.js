/* Skills 管理 — single-page card accordion with Anime.js.
 *
 * There is no drill-down. Group cards expand *in place*: the card grows into a
 * full-width region, siblings slide out of the way, and child groups/skills
 * appear inside that region. A group's own controls sit at the right edge of its
 * name row and reveal themselves once the card is open. Only leaf skills get a
 * fan, and that fan is a filled annular sector (two arcs, two straight edges).
 *
 * Data and mutations come from the plugin's own HTTP routes; this file only
 * renders and animates. Anime.js is vendored under ui/vendor (no CDN).
 */

import { animate, stagger, set as animeSet, engine } from './vendor/anime.esm.min.js'

// Every user-visible string, paired as [Chinese, English].
const TEXT = {
  title: ['Skills 管理', 'Skills Manager'],
  subtitle: ['启用/停用 = 能不能用 · 默认带入 = 新对话是否自动勾选 · 工作区 = 在哪些工作区生效。点卡片原地展开。', 'Enabled/Disabled = can it be used · Default = ticked in a new chat · Workspace = where it applies. Click a card to expand it.'],
  statsGroups: ['分组', 'Groups'], statsSkills: ['技能', 'Skills'], statsEnabled: ['启用', 'Enabled'], statsEffective: ['本对话生效', 'Active here'],
  sessionNone: ['没有关联的对话：改动对新对话生效。', 'No chat attached: changes apply to new chats.'],
  sessionLabel: ['对话', 'Chat'], sessionAuto: ['默认', 'Default'], sessionCustom: ['自定义', 'Custom'],
  restoreAuto: ['恢复默认', 'Use default'], sessionEffective: ['本对话生效 {n}', '{n} active here'],
  boardRoot: ['所有分组', 'All groups'],
  boardRootNote: ['卡片原地展开，同级卡片被自然挤开。', 'Cards expand in place and push neighbours aside.'],
  groupsCount: ['{n} 个分组', '{n} groups'], skillsCount: ['{n} 个技能', '{n} skills'],
  collapseAll: ['全部折叠', 'Collapse all'],
  exportPlugin: ['导出插件', 'Export plugin'],
  exportStarted: ['已开始导出，检查浏览器下载', 'Export started; check your downloads'],
  cardBatch: ['批量移动…', 'Batch move…'], dragHint: ['拖动到分组即可移动', 'Drag onto a group to move'],
  batchAll: ['全选', 'Select all'], batchNone: ['取消全选', 'Clear all'], batchExit: ['退出批量', 'Exit selection'],
  boardBatchHint: ['要一次移动多个分组或技能？点这里开始多选。', 'Need to move several groups or skills at once? Start selecting here.'],
  boardBatchOpen: ['批量移动…', 'Batch move…'],
  batchTitle: ['已选 {n} 项', '{n} selected'], batchMove: ['移动到…', 'Move…'], batchClear: ['清除', 'Clear'],
  batchHint: ['点分组卡片 = 选中该组全部内容（再点取消）；点技能卡片 = 只选该技能。', 'Clicking a group card selects its whole subtree (again clears it); a skill card selects just that skill.'],
  batchMoveTitle: ['移动 {n} 项', 'Move {n} item(s)'],
  batchMoveDesc: ['选中的分组与技能会一起移到目标分组。分组不能移进它自己或它的子分组。', 'Selected groups and skills move into the target group. A group cannot move into itself or a descendant.'],
  batchMoved: ['已移动 {n} 项', 'Moved {n} item(s)'],
  batchMoveRoot: ['（根级 / 未分组）', '(top level / ungrouped)'],
  stateEnabled: ['启用', 'Enabled'], stateDisabled: ['停用', 'Disabled'], stateAuto: ['默认带入', 'Default'], stateScope: ['工作区', 'Workspace'],
  on: ['开', 'on'], off: ['关', 'off'], inherited: ['继承', 'inherited'], global: ['全部', 'all'],
  workspaceShort: ['指定', 'chosen'], scopeAll: ['所有工作区', 'All workspaces'], scopeChosen: ['指定工作区', 'Chosen workspace'], closed: ['停用', 'Off'], ungrouped: ['未分组', 'Ungrouped'],
  bulkOn: ['全部启用', 'Enable all'], bulkOff: ['全部停用', 'Disable all'],
  newChild: ['新建子分组', 'New subgroup'], rename: ['重命名…', 'Rename…'], move: ['移动到…', 'Move…'], remove: ['删除…', 'Delete…'],
  groupActions: ['分组操作', 'Group actions'], expandAria: ['展开 {name}', 'Expand {name}'], collapseAria: ['折叠 {name}', 'Collapse {name}'],
  fanEnable: ['可用', 'Available'], fanAuto: ['默认带入', 'Default'], fanScope: ['工作区…', 'Workspace…'], fanOnly: ['只留这一个', 'Keep only this'],
  fanCaption: ['{name} 的操作', 'Actions for {name}'],
  newGroup: ['新建分组', 'New group'], newSubgroup: ['新建子分组', 'New subgroup'], addSkill: ['添加技能', 'Add skills'],
  nameLabel: ['分组名称', 'Group name'], moveLabel: ['目标分组', 'Target group'], moveRoot: ['（根级）', '(top level)'],
  create: ['创建', 'Create'], cancel: ['取消', 'Cancel'], confirm: ['确定', 'Confirm'], save: ['保存', 'Save'], deleteAction: ['删除', 'Delete'],
  renameTitle: ['重命名分组', 'Rename group'], deleteTitle: ['删除分组「{name}」', 'Delete group “{name}”'],
  deleteDesc: ['它的子分组会上移一层，组内技能会变成未分组。', 'Its subgroups move up one level, and its skills become ungrouped.'],
  scopeTitle: ['工作区设置', 'Workspace'], scopeDesc: ['技能只在匹配的工作区里出现；“跟随上级”表示沿用分组的设置。', 'The skill only appears in matching workspaces; “follow parent” reuses the group setting.'],
  scopeInherit: ['跟随上级', 'Follow parent'], scopePathLabel: ['工作区路径', 'Workspace path'], scopePathPlaceholder: ['例如 C:\\work\\project', 'e.g. C:\\work\\project'],
  emptyRootTitle: ['还没有分组', 'No groups yet'], emptyRootDesc: ['用右下角「新建分组」开始，或用「添加技能」安装第三方技能。', 'Use “New group” at the bottom right, or install third-party skills.'],
  emptyGroup: ['这个分组还是空的。', 'This group is empty.'],
  loading: ['正在读取…', 'Loading…'], loadFailed: ['读取失败', 'Could not load'], loadFailedDesc: ['无法读取管理状态，请稍后重试。', 'The manager state could not be read. Try again.'], retry: ['重试', 'Retry'],
  requestFailed: ['请求失败（HTTP {status}）', 'Request failed (HTTP {status})'], networkFailed: ['网络错误，请检查连接。', 'Network error. Check the connection.'],
  genericFailed: ['操作失败。', 'The operation failed.'], dismiss: ['关闭提示', 'Dismiss'],
  rootsHeading: ['安装根目录', 'Install roots'], rootManaged: ['托管目录', 'Managed'], rootWorkspace: ['工作区技能目录', 'Workspace roots'],
  footerNote: ['安装不等于生效：技能要进入对话，需要处于「启用」、工作区匹配，并且在该对话里被选中。每个对话的选择器在输入框里；「默认带入」决定新对话是否自动勾选它。', 'Installed is not active: a skill needs to be Enabled, in a matching Workspace, and selected in that chat. Each chat’s picker lives in the composer; “Default” controls whether a new chat ticks it.'],
  registryHint: ['第三方内容不受审核：安装前先看 SKILL.md。', 'Third-party content is unmoderated: review SKILL.md first.'],
  registryRefPlaceholder: ['粘贴 skills.sh 技能链接，或 owner/repo（如 vercel-labs/skills/find-skills）', 'Paste a skills.sh skill link, or owner/repo (e.g. vercel-labs/skills/find-skills)'],
  registryScan: ['扫描仓库', 'Scan repo'], registryPopular: ['热门推荐', 'Popular'], registryScanning: ['正在读取…', 'Loading…'],
  registryFound: ['{source}：找到 {n} 个可安装技能{skipped}', '{source}: {n} installable skill(s){skipped}'],
  registrySkippedSuffix: ['（{n} 个不可用：{why}）', ' ({n} unavailable: {why})'], registryEmpty: ['这个仓库里没有可安装的技能。', 'No installable skill in this repository.'],
  registryName: ['技能', 'Skill'], registrySource: ['来源', 'Source'], registryDescription: ['说明', 'Description'], registryInstall: ['安装', 'Install'],
  registryInstallSelected: ['安装选中', 'Install selected'], registryInstallAll: ['全部安装', 'Install all'],
  registryNothingSelected: ['先勾选要安装的技能。', 'Select at least one skill first.'], registryInstalling: ['正在安装…', 'Installing…'],
  registryInstalledDone: ['已安装 {n} 个技能，分组已建好。', 'Installed {n} skill(s); groups are ready.'],
  addSkillHeading: ['添加技能', 'Add skills'],
  addTabLocal: ['本机扫描', 'This computer'], addTabRegistry: ['skills.sh / GitHub', 'skills.sh / GitHub'],
  localHint: ['扫描其他 agent 的技能目录；勾选后复制到托管目录，原目录不动。', 'Scan other agents’ skill folders; picked skills are copied into the managed store and the originals stay untouched.'],
  localScanning: ['正在扫描本机…', 'Scanning this computer…'], localRescan: ['重新扫描', 'Scan again'],
  localFound: ['{sources} 个位置、{skills} 个技能，其中 {importable} 个可导入。', '{skills} skills in {sources} locations; {importable} importable.'],
  localNone: ['没有在本机其他 agent 的目录里找到技能。', 'No skills were found in other agents’ folders.'],
  localDetected: ['检测到的位置', 'Detected locations'],
  localImport: ['导入', 'Import'], localImportSelected: ['导入选中', 'Import selected'], localImportAll: ['全部导入', 'Import all'],
  localImporting: ['正在导入…', 'Importing…'], localImported: ['已导入 {n} 个技能。', 'Imported {n} skill(s).'],
  localSkipped: ['跳过 {n} 个：{why}', 'Skipped {n}: {why}'], localNothingSelected: ['先勾选要导入的技能。', 'Select at least one skill first.'],
  localExisting: ['已有同名技能', 'Already present'], localImportedBadge: ['已导入', 'Imported'],
  localAlso: ['同见 {names}', 'also in {names}'], localOrigin: ['本机', 'Local'],
  localSectionImportable: ['可导入（{n}）', 'Importable ({n})'], localSectionExisting: ['已有同名技能（{n}）', 'Already present ({n})'],
  localNote: ['导入会复制到 {path}，按标准结构保存（<name>/SKILL.md 与附带文件）。', 'Imports are copied to {path} as a standard skill folder (<name>/SKILL.md plus support files).'],
  localProblems: ['{n} 个 SKILL.md 无法解析，已跳过。', '{n} SKILL.md files could not be parsed and were skipped.'],
  localScanFailed: ['导入完成，但重新扫描失败；可以点「重新扫描」。', 'The import finished, but the rescan failed; use “Scan again”.'],
  noticeLocal: ['本机发现 {n} 个可导入的技能。', '{n} importable skill(s) found on this computer.'],
  noticeReview: ['查看并导入', 'Review and import'],
  updatesHeading: ['技能更新', 'Skill updates'], updatesHint: ['按内容哈希比对来源；有变化才提示。', 'Compares content hashes with the source; only real changes are reported.'],
  checkUpdates: ['检查更新', 'Check updates'], checkUpdatesBusy: ['正在检查…', 'Checking…'], checkUpdatesShort: ['{n} 个可更新', '{n} updatable'],
  updatesNever: ['还没有检查过更新。', 'Updates have not been checked yet.'], updatesLastChecked: ['上次检查：{time}', 'Last checked: {time}'],
  updatesChecking: ['正在检查来源…', 'Checking sources…'], updatesChecked: ['检查完成：{n} 个可更新。', 'Check finished: {n} updatable.'],
  updatesNone: ['还没有导入技能。用「添加技能」从本机或其他仓库导入。', 'No imported skills yet. Use “Add skills” to import from this computer or a repository.'],
  updatesIdle: ['未检查', 'Not checked'], updatesCurrent: ['已是最新', 'Up to date'], updatesUpdate: ['可更新', 'Updatable'],
  updatesColumnStatus: ['状态', 'Status'],
  updatesMissing: ['不可用', 'Unavailable'], updatesGone: ['已移除', 'Removed'], updatesError: ['检查失败', 'Check failed'],
  updatesFailedCount: ['{n} 个来源读取失败。', '{n} source(s) failed.'],
  updateOne: ['更新', 'Update'], updateAll: ['全部更新（{n}）', 'Update all ({n})'], updating: ['正在更新…', 'Updating…'],
  removing: ['正在移除…', 'Removing…'],
  updated: ['已更新 {n} 个技能。', 'Updated {n} skill(s).'], updateFailed: ['{n} 个更新失败：{why}', '{n} update(s) failed: {why}'],
  updatesNote: ['更新会用来源内容替换本地目录；替换前备份到 {path}。', 'Updating replaces the local folder with the source content after backing it up to {path}.'],
  updatesRemoved: ['已移除 {name}', 'Removed {name}'],
  registryRemove: ['移除', 'Remove'], registryRemoveConfirm: ['确认移除', 'Confirm remove'], registryRemoved: ['已移除 {name}', 'Removed {name}'],
  explicit: ['本节点设置', 'set here'],
  hintEnabled: ['停用后，它不会出现在任何对话里，选择器里也点不到。', 'When disabled it disappears from every chat and cannot be picked.'],
  hintDefault: ['「默认带入」决定新对话打开时是否自动勾选它；已经进行中的对话不受影响。', 'Default decides whether a new chat ticks it; existing chats are untouched.'],
  toastScopeInherit: ['已设为跟随上级', 'Now Following parent'],
  toastScopeAll: ['已设为所有工作区', 'Applied to all workspaces'],
  toastScopeWorkspace: ['已设为指定工作区', 'Applied to the chosen workspace'],
  toastNothingChanged: ['已保存（当前结果与之前相同）', 'Saved (result unchanged)'],
  hintFileSwitch: ['工作区技能由文件开关控制：停用会把 SKILL.md 改名为 SKILL.md.disabled，DSH 自带的项目级发现立刻看不到它；启用时改回。', 'Workspace skills are file-switched: disabling renames SKILL.md to SKILL.md.disabled so DSH’s own project discovery stops seeing it; enabling renames it back.'],
  hintFileScope: ['这类技能只在它自己的工作区可见；「默认带入」决定新对话是否自动勾选，对话里的「技能」选择器还能逐个对话调整。', 'These skills exist only in their own workspace; Default decides new chats, and the composer skill picker adjusts each conversation.'],
  fileScope: ['仅本工作区', 'This workspace'],
  hintScope: ['「工作区」决定它能在哪些工作区使用；「跟随上级」表示沿用分组设置。', 'Workspace decides where it can be used; “follow parent” reuses the group setting.'],
}
const locale = /^zh/i.test(navigator.language || '') ? 'zh' : 'en'
const dict = Object.fromEntries(Object.entries(TEXT).map(([key, [zh, en]]) => [key, locale === 'zh' ? zh : en]))
const SESSION_ID = new URLSearchParams(location.search).get('sessionId')
const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches
// 动画引擎按 120 fps 推进（显示器支持时就是 120 帧；60Hz 屏上浏览器仍按刷新率画）
try { engine.fps = 120 } catch { /* 老版本没有 engine.fps 时忽略 */ }

function t(key, vars) {
  let value = dict[key] ?? key
  if (vars !== undefined) for (const [name, replacement] of Object.entries(vars)) value = value.replaceAll(`{${name}}`, String(replacement))
  return value
}
function $(id) { return document.getElementById(id) }

/** Tiny DOM builder: class, attrs, dataset, text, on. */
function h(tag, props = {}, ...children) {
  const element = document.createElement(tag)
  if (props.class !== undefined) element.className = props.class
  if (props.text !== undefined) element.textContent = String(props.text)
  if (props.attrs !== undefined) for (const [name, value] of Object.entries(props.attrs)) if (value !== undefined && value !== null) element.setAttribute(name, String(value))
  if (props.dataset !== undefined) for (const [name, value] of Object.entries(props.dataset)) element.dataset[name] = String(value)
  if (props.on !== undefined) for (const [name, handler] of Object.entries(props.on)) element.addEventListener(name, handler)
  for (const child of children.flat()) if (child !== null && child !== undefined && child !== false) element.append(child)
  return element
}

/** Run an Anime.js animation, or jump to its final state when motion is reduced. */
function motion(targets, params) {
  if (!REDUCED) return animate(targets, params)
  const finals = {}
  for (const [key, value] of Object.entries(params)) {
    if (key === 'delay' || key === 'duration' || key === 'ease' || key === 'onComplete' || key === 'loop') continue
    finals[key] = Array.isArray(value) ? value[value.length - 1] : typeof value === 'function' ? 0 : value
  }
  return animeSet(targets, finals)
}

const ui = {
  title: $('title'), subtitle: $('subtitle'), stats: $('stats'), sessionStatus: $('session-status'),
  banner: $('banner'), notice: $('notice'), boardHead: $('board-head'), board: $('board'),
  roots: $('roots'), footerNote: $('footer-note'), fan: $('fan'), modal: $('modal'),
  registry: $('registry'), registryHeading: $('registry-heading'), registryHint: $('registry-hint'),
  registryForm: $('registry-form'), registryRef: $('registry-ref'), registryScan: $('registry-scan'),
  registryPopular: $('registry-popular'), registryStatus: $('registry-status'), registryResults: $('registry-results'),
  registryActions: $('registry-actions'), registryClose: $('registry-close'),
  addTabs: $('add-tabs'), tabLocal: $('tab-local'), tabRegistry: $('tab-registry'),
  paneLocal: $('pane-local'), paneRegistry: $('pane-registry'), localStatus: $('local-status'),
  localSources: $('local-sources'), localResults: $('local-results'), localActions: $('local-actions'), localNote: $('local-note'),
  updates: $('updates'), updatesHeading: $('updates-heading'), updatesHint: $('updates-hint'), updatesStatus: $('updates-status'),
  updatesActions: $('updates-actions'), updatesResults: $('updates-results'), updatesNote: $('updates-note'), updatesClose: $('updates-close'),
  checkUpdates: $('check-updates'),
  addSkill: $('add-skill'), createRoot: $('create-root'), collapseAll: $('collapse-all'), exportPlugin: $('export-plugin'),
  selectionBar: $('selection-bar'),
}

// ---------------------------------------------------------------- network
const apiPath = (path) => (SESSION_ID === null ? path : `${path}?sessionId=${encodeURIComponent(SESSION_ID)}`)
async function request(path, body) {
  const init = { method: body === undefined ? 'GET' : 'POST', headers: { accept: 'application/json' }, cache: 'no-store' }
  if (body !== undefined) { init.headers['content-type'] = 'application/json'; init.body = JSON.stringify(body) }
  const response = await fetch(path, init)
  let data = null
  try { data = await response.json() } catch { data = null }
  if (!response.ok || data === null || data.ok === false) {
    if (data?.state) applyState(data.state)
    throw new Error(typeof data?.error === 'string' && data.error !== '' ? data.error : t('requestFailed', { status: response.status }))
  }
  return data
}
function messageOf(error) {
  if (error instanceof TypeError) return t('networkFailed')
  return error instanceof Error && error.message !== '' ? error.message : t('genericFailed')
}
function showError(message) {
  ui.banner.replaceChildren(h('div', { class: 'banner' },
    h('span', { class: 'banner-text', text: String(message) }),
    h('button', { class: 'banner-x', attrs: { type: 'button', 'aria-label': t('dismiss'), title: t('dismiss') }, text: '×', on: { click: hideError } })))
}
function hideError() { ui.banner.replaceChildren() }

// ---------------------------------------------------------------- model
let state = null
let busy = false
let loadError = false
/** Group ids whose region is expanded; survives every re-render. */
const openGroups = new Set()
/** Multi-select mode for batch moves: keys are `g:<groupId>` / `s:<skillName>`. */
let selectMode = false
const selection = new Set()
const isSelected = (kind, id) => selection.has(`${kind}:${id}`)
function toggleSelect(kind, id) {
  const key = `${kind}:${id}`
  if (selection.has(key)) selection.delete(key)
  else selection.add(key)
  renderBoard()
  renderChrome()
}
function pruneSelection() {
  for (const key of [...selection]) {
    const [kind, ...rest] = key.split(':')
    const id = rest.join(':')
    if (kind === 'g' && !index.byId.has(id)) selection.delete(key)
    if (kind === 's' && !(state?.skills ?? []).some((skill) => skill.name === id)) selection.delete(key)
  }
}
function selectedGroups() { return [...selection].filter((key) => key.startsWith('g:')).map((key) => key.slice(2)) }
function selectedSkills() { return [...selection].filter((key) => key.startsWith('s:')).map((key) => key.slice(2)) }
const index = { byId: new Map(), children: new Map(), skills: new Map(), roots: [], ungrouped: [] }

function applyState(next) {
  if (!next || typeof next !== 'object') return
  state = next
  loadError = false
  buildIndex()
  pruneSelection()
  hideError()
  renderChrome()
  renderBoard({ animate: false })
  renderSelectionBar()
  renderNotice()
  if (registryOpen) renderAddSheet()
  if (updatesOpen) renderUpdatesSheet()
}
function buildIndex() {
  index.byId.clear(); index.children.clear(); index.skills.clear(); index.roots = []; index.ungrouped = []
  const groups = Array.isArray(state?.groups) ? state.groups : []
  const skills = Array.isArray(state?.skills) ? state.skills : []
  for (const group of groups) index.byId.set(group.id, group)
  for (const group of groups) {
    if (group.parentId === null || !index.byId.has(group.parentId)) { index.roots.push(group); continue }
    const list = index.children.get(group.parentId) ?? []
    list.push(group)
    index.children.set(group.parentId, list)
  }
  for (const list of index.children.values()) list.sort(byName)
  index.roots.sort(byName)
  for (const skill of skills) {
    if (skill.groupId === null || !index.byId.has(skill.groupId)) { index.ungrouped.push(skill); continue }
    const list = index.skills.get(skill.groupId) ?? []
    list.push(skill)
    index.skills.set(skill.groupId, list)
  }
  for (const list of index.skills.values()) list.sort(byName)
  index.ungrouped.sort(byName)
  // 已删除的分组不要留着展开状态
  for (const id of [...openGroups]) if (!index.byId.has(id)) openGroups.delete(id)
}
function byName(left, right) { return String(left.name).localeCompare(String(right.name)) }
function scopeLabel(scope) {
  if (scope === null || scope === undefined) return t('inherited')
  if (scope === 'global') return t('global')
  if (scope.startsWith('workspace:')) return t('workspaceShort')
  return t('inherited')
}
function explicit(detail) { return Array.isArray(detail) ? detail.length : 0 }
function nodeTarget(node) { return node.groupId !== undefined ? `skill:${node.name}` : node.id }

// ---------------------------------------------------------------- chrome
function renderChrome() {
  const summary = state?.summary
  ui.title.textContent = t('title')
  ui.subtitle.textContent = t('subtitle')
  const stats = [
    [t('statsGroups'), summary?.groups],
    [t('statsSkills'), summary?.skills],
    [t('statsEnabled'), summary?.enabledSkills],
    [t('statsEffective'), summary?.effectiveSkills],
  ]
  ui.stats.replaceChildren(...stats.map(([label, value]) => h('div', { class: 'stat' },
    h('span', { class: 'stat-label', text: label }),
    h('span', { class: 'stat-value', text: value === undefined ? '—' : value }))))
  renderSession()
  renderCheckUpdates()
  ui.addSkill.textContent = t('addSkill')
  ui.createRoot.textContent = t('newGroup')
  ui.collapseAll.textContent = t('collapseAll')
  ui.exportPlugin.textContent = t('exportPlugin')
  ui.footerNote.textContent = t('footerNote')
  const roots = state?.roots ?? {}
  const rootLabel = (kind) => (kind === 'managed' ? t('rootManaged') : kind === 'workspaces' ? t('rootWorkspace') : kind)
  const rootEntries = Object.entries(roots).filter(([, value]) => (typeof value === 'string' && value !== '') || (Array.isArray(value) && value.length > 0))
  ui.roots.replaceChildren(
    h('h2', { text: t('rootsHeading') }),
    h('dl', { class: 'roots' }, rootEntries.map(([kind, value]) => h('div', { class: 'root-row' },
      h('dt', { text: rootLabel(kind) }),
      h('dd', { text: Array.isArray(value) ? value.join('  ·  ') : value })))),
  )
}

/** Header entry to the updates sheet; the count comes from the last check. */
function renderCheckUpdates() {
  if (ui.checkUpdates === null || ui.checkUpdates === undefined) return
  const count = updatableCount()
  ui.checkUpdates.textContent = updatesBusy
    ? t('checkUpdatesBusy')
    : count > 0 ? t('checkUpdatesShort', { n: count }) : t('checkUpdates')
  ui.checkUpdates.classList.toggle('is-attention', count > 0)
  ui.checkUpdates.disabled = updatesBusy
}
function renderSession() {
  const session = state?.session
  ui.sessionStatus.replaceChildren()
  if (session?.id === undefined || session.id === null) {
    if (SESSION_ID !== null) ui.sessionStatus.append(h('p', { class: 'session-hint', text: t('sessionNone') }))
    return
  }
  const mode = session.mode === 'custom' ? t('sessionCustom') : t('sessionAuto')
  const picked = Array.isArray(session.effective) ? session.effective.length : 0
  ui.sessionStatus.append(h('div', { class: 'session-pill' },
    h('span', { class: 'session-label', text: t('sessionLabel') }),
    h('span', { class: 'session-id', attrs: { title: session.id }, text: String(session.id).replace(/^session-/, '').slice(0, 12) }),
    h('span', { class: 'tag', text: mode }),
    h('span', { class: 'session-count', text: t('sessionEffective', { n: picked }) }),
    session.mode === 'custom' && SESSION_ID !== null
      ? h('button', { class: 'btn btn-small', attrs: { type: 'button' }, text: t('restoreAuto'), on: { click: () => { void setSessionAuto() } } })
      : null))
}

// ---------------------------------------------------------------- board
function renderBoard(options = {}) {
  const cells = []
  for (const group of index.roots) cells.push(groupCell(group))
  if (index.ungrouped.length > 0) cells.push(ungroupedCell())
  if (cells.length === 0) {
    cells.push(h('div', { class: 'empty-card' },
      h('h3', { class: 'empty-title', text: t('emptyRootTitle') }),
      h('p', { class: 'empty-desc', text: t('emptyRootDesc') })))
  }
  ui.board.replaceChildren(...cells)
  ui.board.classList.toggle('is-selecting', selectMode)
  renderBoardHead()
  renderSelectionBar()
  if (options.animate === true && !REDUCED) {
    motion(ui.board.querySelectorAll(':scope > .cell'), { opacity: [0, 1], y: [12, 0], duration: 340, delay: stagger(22), ease: 'outCubic' })
  }
}
function renderBoardHead() {
  const summary = state?.summary
  ui.boardHead.replaceChildren(
    h('div', { class: 'board-title' },
      h('h2', { text: t('boardRoot') }),
      h('p', { class: 'board-note', text: selectMode ? t('batchHint') : t('boardRootNote') })),
    h('div', { class: 'board-meta' },
      h('span', { class: 'state-chip', text: t('groupsCount', { n: summary?.groups ?? index.byId.size }) }),
      h('span', { class: 'state-chip', text: t('skillsCount', { n: summary?.skills ?? 0 }) })),
  )
}

/** One group as an expandable cell: card head, note, and its inner region. */
function groupCell(group) {
  const children = index.children.get(group.id) ?? []
  const skills = index.skills.get(group.id) ?? []
  const open = openGroups.has(group.id)
  const closed = group.enabled === false
  const total = children.length + skills.length

  const head = h('div', {
    class: 'cell-head', attrs: { role: 'button', tabindex: '0', 'aria-expanded': open ? 'true' : 'false', 'aria-label': open ? t('collapseAria', { name: group.name }) : t('expandAria', { name: group.name }) },
    on: {
      click: (event) => {
        if (selectMode) return
        if (event.target instanceof Element && event.target.closest('.cell-actions') !== null) return
        toggleCell(head.closest('.cell'), group)
      },
      keydown: (event) => {
        if (event.key !== 'Enter' && event.key !== ' ') return
        if (event.target instanceof Element && event.target.closest('.cell-actions') !== null) return
        event.preventDefault()
        toggleCell(head.closest('.cell'), group)
      },
    },
  },
  dragHandle('group', group.id),
  selectMode ? h('span', { class: 'sel-box', attrs: { 'aria-hidden': 'true' }, text: isSelected('g', group.id) ? '✓' : '' }) : null,
  h('span', { class: 'cell-icon', text: '▦' }),
  h('span', { class: 'cell-name', attrs: { title: group.name }, text: group.name }),
  h('span', { class: 'cell-count', attrs: { title: `${t('skillsCount', { n: skills.length })} · ${t('groupsCount', { n: children.length })}` }, text: String(total) }),
  closed ? h('span', { class: 'cell-closed', text: t('closed') }) : null,
  groupActions(group),
  h('span', { class: 'cell-chev', attrs: { 'aria-hidden': 'true' } }, chevIcon()))

  const inner = h('div', { class: 'grid-inner' })
  if (total === 0) inner.append(h('p', { class: 'empty-inline', text: t('emptyGroup') }))
  for (const child of children) inner.append(groupCell(child))
  for (const skill of skills) inner.append(skillCard(skill))
  const region = h('div', { class: 'cell-region' }, inner)
  const note = group.description === null || group.description === undefined
    ? null
    : h('p', { class: 'cell-note', attrs: { title: group.description }, text: group.description })

  const cell = h('div', {
    // 已展开的卡片同时带着网格跨度：span 与展开态分开，收起时可以先让出跨度、
    // 再做宽高补间，避免动画结束时二次 reflow 造成抖动。
    class: 'cell' + (open ? ' is-open is-spanning' : '') + (closed ? ' is-disabled' : ''), dataset: { id: group.id },
  }, head, note, region)

  // 收起状态：整张卡片任意位置都可以点开（不只是标题行）。
  // 展开状态：只有标题行负责折叠，避免点内容区时误收起。
  cell.addEventListener('click', (event) => {
    if (!(event.target instanceof Element)) return
    if (selectMode) {
      // The chevron keeps working as expand/collapse so a selection can reach
      // nested cards without leaving selection mode.
      if (event.target.closest('.cell-chev') !== null) { toggleCell(cell, group); return }
      event.stopPropagation()
      toggleSubtree(group.id)
      return
    }
    if (event.target.closest('.cell-actions') !== null) return
    if (cell.classList.contains('is-open')) {
      const clickedHead = event.target.closest('.cell-head')
      if (clickedHead === null || clickedHead.parentElement !== cell) return
    }
    toggleCell(cell, group)
  })
  wireDrop(cell, group.id)
  return cell
}

/** Ungrouped skills as a read-only cell so they are reachable at the top level. */
function ungroupedCell() {
  return h('div', { class: 'cell is-open is-skill-cell' },
    h('div', { class: 'cell-head' },
      h('span', { class: 'cell-icon', text: '⌘' }),
      h('span', { class: 'cell-name', text: t('ungrouped') }),
      h('span', { class: 'cell-count', text: String(index.ungrouped.length) })),
    h('div', { class: 'cell-region' }, h('div', { class: 'grid-inner' }, index.ungrouped.map((skill) => skillCard(skill)))))
}

function chevIcon() {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.setAttribute('viewBox', '0 0 16 16')
  svg.setAttribute('width', '12')
  svg.setAttribute('height', '12')
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path')
  path.setAttribute('d', 'M6 4l4 4-4 4')
  path.setAttribute('fill', 'none')
  path.setAttribute('stroke', 'currentColor')
  path.setAttribute('stroke-width', '1.6')
  path.setAttribute('stroke-linecap', 'round')
  path.setAttribute('stroke-linejoin', 'round')
  svg.append(path)
  return svg
}

/** Group controls: right side of the name row, revealed only while open. */
let toastTimer = 0
/** 页面底部的轻提示：操作生效的即时反馈。 */
function showToast(text) {
  let element = document.getElementById('smk-toast')
  if (element === null) {
    element = document.createElement('div')
    element.id = 'smk-toast'
    element.setAttribute('role', 'status')
    element.setAttribute('aria-live', 'polite')
    document.body.append(element)
  }
  element.textContent = text
  element.classList.add('is-on')
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => { element.classList.remove('is-on') }, 1900)
}

/** The per-card batch entry that hands this card to the selection. */
function batchEntry(onClick) {
  return h('button', {
    class: 'act act-batch', attrs: { type: 'button', title: t('cardBatch') }, text: t('cardBatch'),
    on: { click: (event) => { event.stopPropagation(); onClick() } },
  })
}

function groupActions(group) {
  const enabled = group.enabled !== false
  const auto = group.auto === true
  // Workspace skills are switched by their own file, so a group of them gets
  // bulk on/off only: the tree switches would claim control they do not have.
  const members = index.skills.get(group.id) ?? []
  const fileGroup = members.length > 0 && members.every((skill) => skill.control === 'file')
  if (fileGroup) {
    return h('div', { class: 'cell-actions', attrs: { role: 'group', 'aria-label': t('groupActions') } },
      h('button', { class: 'act', attrs: { type: 'button' }, text: t('bulkOn'), on: { click: () => { void mutate('api/bulk', { groupId: group.id, enabled: true }) } } }),
      h('button', { class: 'act', attrs: { type: 'button' }, text: t('bulkOff'), on: { click: () => { void mutate('api/bulk', { groupId: group.id, enabled: false }) } } }),
      batchEntry(() => setSelectMode(true, subtreeKeys(group.id))),
    )
  }
  return h('div', { class: 'cell-actions', attrs: { role: 'group', 'aria-label': t('groupActions') } },
    h('button', {
      class: 'act' + (enabled ? ' is-on' : ''), attrs: { type: 'button', title: `${t('stateEnabled')} — ${t('hintEnabled')}` },
      on: { click: () => { void setNode(group, { enabled: !enabled }) } },
    }, h('i'), h('span', { text: enabled ? t('stateEnabled') : t('stateDisabled') })),
    h('button', {
      class: 'act' + (auto ? ' is-on' : ''), attrs: { type: 'button', title: `${t('stateAuto')} — ${t('hintDefault')}` },
      on: { click: () => { void setNode(group, { auto: !auto }) } },
    }, h('i'), h('span', { text: `${t('stateAuto')} ${auto ? t('on') : t('off')}` })),
    h('button', {
      class: 'act' + (explicit(group.scopeExplicit) === 0 ? ' is-inherited' : ''), attrs: { type: 'button', title: `${t('stateScope')} — ${t('hintScope')}` },
      on: { click: () => openScopeModal(group) },
    }, h('span', { text: `${t('stateScope')} · ${scopeLabel(group.scope)}` })),
    batchEntry(() => setSelectMode(true, subtreeKeys(group.id))),
    h('span', { class: 'act-sep', attrs: { 'aria-hidden': 'true' } }),
    h('button', { class: 'act', attrs: { type: 'button' }, text: t('bulkOn'), on: { click: () => { void mutate('api/bulk', { groupId: group.id, enabled: true }) } } }),
    h('button', { class: 'act', attrs: { type: 'button' }, text: t('bulkOff'), on: { click: () => { void mutate('api/bulk', { groupId: group.id, enabled: false }) } } }),
    h('span', { class: 'act-sep', attrs: { 'aria-hidden': 'true' } }),
    h('button', { class: 'act act-icon', attrs: { type: 'button', title: t('newChild'), 'aria-label': t('newChild') }, text: '＋', on: { click: () => openNameModal({ title: t('newSubgroup'), parentId: group.id }) } }),
    h('button', { class: 'act act-icon', attrs: { type: 'button', title: t('rename'), 'aria-label': t('rename') }, text: '✎', on: { click: () => openRenameModal(group) } }),
    h('button', { class: 'act act-icon', attrs: { type: 'button', title: t('move'), 'aria-label': t('move') }, text: '⇄', on: { click: () => openMoveModal(group) } }),
    h('button', { class: 'act act-icon is-danger', attrs: { type: 'button', title: t('remove'), 'aria-label': t('remove') }, text: '✕', on: { click: () => openDeleteModal(group) } }),
  )
}

function skillCard(skill) {
  const picked = Array.isArray(state?.session?.effective) && state.session.effective.includes(skill.name)
  const selected = selectMode && isSelected('s', skill.name)
  const card = h('div', {
    class: 'card is-skill' + (skill.enabled === false ? ' is-disabled' : '') +
      (selectMode ? ' is-selectable' : '') + (selected ? ' is-selected' : ''),
    attrs: { role: 'button', tabindex: '0', title: selectMode ? t('batchAll') : t('fanCaption', { name: skill.name }) },
    on: {
      click: (event) => {
        if (selectMode) {
          event.stopPropagation()
          toggleSelect('s', skill.name)
          return
        }
        openSkillFan(skill, event.currentTarget)
      },
      keydown: (event) => {
        if (event.key !== 'Enter' && event.key !== ' ') return
        event.preventDefault()
        if (selectMode) { toggleSelect('s', skill.name); return }
        openSkillFan(skill, event.currentTarget)
      },
    },
  },
  h('div', { class: 'card-top' },
    dragHandle('skill', skill.name),
    selectMode ? h('span', { class: 'sel-box', attrs: { 'aria-hidden': 'true' }, text: selected ? '✓' : '' }) : null,
    h('span', { class: 'card-icon', text: '⌘' }),
    h('span', { class: 'card-name', text: skill.name }),
    picked ? h('span', { class: 'tag is-ok', attrs: { title: t('sessionEffective', { n: 1 }) }, text: '●' }) : null),
  h('span', { class: 'card-note', text: skill.description ?? '' }),
  h('div', { class: 'card-foot' }, stateMinis(skill)))
  wireDrop(card, skill.groupId ?? null)
  return card
}

function stateMinis(node) {
  if (node.control === 'file') {
    const enabled = node.enabled !== false
    const auto = node.auto === true
    const chip = h('button', {
      class: 'mini' + (enabled ? ' is-on' : ''), attrs: { type: 'button', title: t('hintFileSwitch') },
      on: { click: (event) => { event.stopPropagation(); void setNode(node, { enabled: !enabled }) } },
    }, h('i'), h('span', { text: enabled ? t('stateEnabled') : t('stateDisabled') }))
    const autoChip = h('button', {
      class: 'mini' + (auto ? ' is-on' : ''), attrs: { type: 'button', title: `${t('stateAuto')} — ${t('hintDefault')}` },
      on: { click: (event) => { event.stopPropagation(); void setNode(node, { auto: !auto }) } },
    }, h('i'), h('span', { text: `${t('stateAuto')} ${auto ? t('on') : t('off')}` }))
    const local = h('span', { class: 'mini is-inherited', attrs: { title: t('hintFileScope') }, text: t('fileScope') })
    return [chip, autoChip, local]
  }
  const minis = [
    h('span', {
      class: 'mini ' + (node.enabled === false ? 'is-off' : 'is-on') + (explicit(node.enabledExplicit) === 0 ? ' is-inherited' : ''),
      attrs: { title: `${t('stateEnabled')} ${node.enabled === false ? t('off') : t('on')} · ${explicit(node.enabledExplicit) === 0 ? t('inherited') : t('explicit')} — ${t('hintEnabled')}` },
    }, h('i'), h('span', { text: node.enabled === false ? t('stateDisabled') : t('stateEnabled') })),
    h('span', {
      class: 'mini ' + (node.auto === true ? 'is-on' : 'is-off') + (explicit(node.autoExplicit) === 0 ? ' is-inherited' : ''),
    }, h('i'), h('span', { text: `${t('stateAuto')} ${node.auto === true ? t('on') : t('off')}` })),
    h('span', { class: 'mini' + (explicit(node.scopeExplicit) === 0 ? ' is-inherited' : ''), attrs: { title: `${t('stateScope')} · ${scopeLabel(node.scope)} — ${t('hintScope')}` } },
      h('i'), h('span', { text: `${t('stateScope')} · ${scopeLabel(node.scope)}` })),
  ]
  return minis
}

// ---------------------------------------------------------------- expand / collapse
/** Width of a collapsed card in this grid — the open card animates back to it. */
function collapsedWidth(grid) {
  const sibling = [...grid.querySelectorAll(':scope > .cell:not(.is-open)')].find((el) => el.getClientRects().length > 0)
  if (sibling !== undefined) return sibling.getBoundingClientRect().width
  return grid.getBoundingClientRect().width
}

/** Animations must not overlap on one level or their transforms fight. */
function gridBusy(grid) {
  return grid.querySelector(':scope > .cell[data-animating="1"]') !== null
}

/**
 * Position compensation for a single reflow: every direct child animates from
 * where it was before the layout change back to its new place.
 */
function flipFrom(container, before) {
  if (REDUCED) return
  for (const [node, rect] of before) {
    if (!node.isConnected) continue
    const now = node.getBoundingClientRect()
    const dx = rect.left - now.left
    const dy = rect.top - now.top
    if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) continue
    // 用代理对象驱动并自己写 transform：
    // 1) anime 直接作用在元素上时会先清掉内联 transform，布局变化会抢先在动画首帧前渲染；
    // 2) 卡片的 transform 有 0.18s 过渡，若不关掉会把位移再缓动一层（首帧几乎不动 ⇒ 看起来跳一下）。
    node.classList.add('is-flipping')
    node.style.transform = `translate(${dx}px, ${dy}px)`
    const state = { progress: 0 }
    animate(state, {
      progress: 1, duration: 420, ease: 'outCubic',
      onUpdate: () => {
        const rest = 1 - state.progress
        node.style.transform = rest <= 0.001 ? '' : `translate(${(dx * rest).toFixed(2)}px, ${(dy * rest).toFixed(2)}px)`
      },
      onComplete: () => {
        node.style.transform = ''
        node.classList.remove('is-flipping')
      },
    })
  }
}

/**
 * Toggle one card. The whole interaction is planned as a single layout change
 * followed by one FLIP and one round of width/height tweens:
 *
 * - A collapse gives up its grid span at the *start* (keeping its visual width
 *   inline), so the reflow happens once, together with the FLIP. The old code
 *   dropped the span when the height tween finished, which reflowed the grid a
 *   second time and made the cards below jitter.
 * - When another card opens in the same click, both cards share that one reflow
 *   and one FLIP, so their transforms never fight.
 */
function toggleCell(cell, group) {
  if (cell === null) return
  const grid = cell.parentElement
  if (gridBusy(grid)) return
  const isOpen = cell.classList.contains('is-open')
  const closing = isOpen
    ? [{ cell, group }]
    : [...grid.querySelectorAll(':scope > .cell.is-open:not([data-animating="1"])')]
      .map((el) => ({ cell: el, group: index.byId.get(el.dataset.id) }))
      .filter((item) => item.group !== undefined)
  const opening = isOpen ? null : { cell, group }

  // 1) 记录旧位置与旧尺寸，再一次性切到新布局
  const before = new Map([...grid.querySelectorAll(':scope > .cell')].map((el) => [el, el.getBoundingClientRect()]))
  const starts = new Map()
  for (const item of closing) {
    const region = item.cell.querySelector(':scope > .cell-region')
    item.cell.dataset.animating = '1'
    starts.set(item.cell, {
      width: item.cell.getBoundingClientRect().width,
      height: region === null ? 0 : region.offsetHeight,
      regionWidth: region === null ? 0 : region.getBoundingClientRect().width,
    })
  }
  let openingInfo = null
  if (opening !== null) {
    opening.cell.dataset.animating = '1'
    openingInfo = { startWidth: opening.cell.getBoundingClientRect().width }
  }

  for (const item of closing) {
    const region = item.cell.querySelector(':scope > .cell-region')
    const start = starts.get(item.cell)
    const head = item.cell.querySelector(':scope > .cell-head')
    // 第一阶段保持原尺寸和网格跨度：布局完全不动，只有内容在退场
    item.cell.style.overflow = 'hidden'
    // 收缩阶段邻居会回流到它原来的位置，这张卡片必须盖在最上面，否则文字互相穿插
    item.cell.style.position = 'relative'
    item.cell.style.zIndex = '2'
    item.cell.style.background = 'var(--ui-bg-1)'
    if (region !== null) {
      // 冻结内容宽度：卡片变窄时是"收拢裁切"，内部网格不会中途换列
      region.style.width = `${start.regionWidth}px`
      region.style.overflow = 'hidden'
    }
    openGroups.delete(item.group.id)
    head?.setAttribute('aria-expanded', 'false')
    head?.setAttribute('aria-label', t('expandAria', { name: item.group.name }))
  }
  if (opening !== null) {
    const region = opening.cell.querySelector(':scope > .cell-region')
    const head = opening.cell.querySelector(':scope > .cell-head')
    opening.cell.classList.add('is-spanning', 'is-open')
    opening.cell.style.overflow = 'hidden'
    opening.cell.style.position = 'relative'
    opening.cell.style.zIndex = '2'
    opening.cell.style.background = 'var(--ui-bg-1)'
    region.style.display = 'block'
    region.style.height = '0px'
    region.style.overflow = 'hidden'
    openGroups.add(opening.group.id)
    head?.setAttribute('aria-expanded', 'true')
    head?.setAttribute('aria-label', t('collapseAria', { name: opening.group.name }))
    openingInfo.region = region
    openingInfo.endWidth = opening.cell.getBoundingClientRect().width
    openingInfo.regionWidth = region.getBoundingClientRect().width
    openingInfo.targetHeight = region.scrollHeight
    opening.cell.style.width = `${openingInfo.startWidth}px`
    region.style.width = `${openingInfo.regionWidth}px`
  }

  // 2) 唯一的一次位置补偿（此时布局已定型，之后只有宽高补间）
  flipFrom(grid, before)

  // 3) 收起分两段：先在"完全不动"的状态下让内容按相反顺序全部消失，
  //    等最后一片也隐去后，才让出网格跨度并同步收缩宽高。
  const collapseWidth = collapsedWidth(grid)
  const closeDuration = opening !== null ? 320 : 380
  for (const item of closing) {
    const region = item.cell.querySelector(':scope > .cell-region')
    const start = starts.get(item.cell)
    const note = item.cell.querySelector(':scope > .cell-note')
    const clear = () => {
      item.cell.classList.remove('is-open')
      item.cell.style.width = ''
      item.cell.style.overflow = ''
      item.cell.style.position = ''
      item.cell.style.zIndex = ''
      item.cell.style.background = ''
      if (note !== null) note.style.opacity = ''
      delete item.cell.dataset.animating
      if (region !== null) {
        region.style.display = ''
        region.style.height = ''
        region.style.overflow = ''
        region.style.width = ''
        region.style.opacity = ''
      }
    }
    if (REDUCED) { clear(); continue }

    // 第一段：内容按"展开顺序的相反方向"（自下而上）全部消失，尺寸与跨度都不动
    const kidsEls = region === null ? [] : [...region.querySelectorAll(':scope > .grid-inner > *')]
    const step = Math.max(6, Math.min(22, 220 / Math.max(kidsEls.length, 1)))
    const kidsMs = kidsEls.length === 0 ? 0 : 140 + step * (kidsEls.length - 1)
    if (kidsEls.length > 0) {
      motion(kidsEls, { opacity: [1, 0], y: [0, -6], scale: [1, 0.99], duration: 140, delay: stagger(step, { from: 'last' }), ease: 'inQuad' })
    }
    const hideMs = Math.max(kidsMs, 180)
    if (region !== null) motion(region, { opacity: [1, 0], duration: hideMs, ease: 'inQuad' })
    motion(item.cell.querySelectorAll(':scope > .cell-head .cell-actions > *'), { opacity: [1, 0], duration: 120, ease: 'inQuad' })
    if (note !== null) motion(note, { opacity: [1, 0], duration: 160, ease: 'inQuad' })

    // 第二段：内容已全部不可见 → 让出跨度（唯一一次布局变化）+ 一次 FLIP + 宽高同步收缩
    setTimeout(() => {
      const ownerGrid = item.cell.parentElement
      const positions = new Map([...ownerGrid.querySelectorAll(':scope > .cell')].map((el) => [el, el.getBoundingClientRect()]))
      item.cell.style.width = `${start.width}px`
      if (region !== null) region.style.height = `${start.height}px`
      item.cell.classList.remove('is-spanning')
      flipFrom(ownerGrid, positions)
      animate(item.cell, { width: [start.width, collapseWidth], duration: closeDuration, ease: 'inOutQuad' })
      animate(region, { height: [start.height, 0], duration: closeDuration, ease: 'inOutQuad', onComplete: clear })
    }, hideMs + 40)
  }
  if (opening !== null) {
    const { cell: openingCell } = opening
    const region = openingInfo.region
    const clear = () => {
      openingCell.style.width = ''
      openingCell.style.overflow = ''
      openingCell.style.position = ''
      openingCell.style.zIndex = ''
      openingCell.style.background = ''
      delete openingCell.dataset.animating
      region.style.height = ''
      region.style.overflow = ''
      region.style.width = ''
    }
    if (REDUCED) { clear(); return }
    const kidsEls = [...region.querySelectorAll(':scope > .grid-inner > *')]
    const actionEls = [...openingCell.querySelectorAll(':scope > .cell-head .cell-actions > *')]
    const openingNote = openingCell.querySelector(':scope > .cell-note')
    // 展开期间不渲染内容：先把它们藏起来（清掉上一轮的内联样式），只让卡片盒子长大
    for (const node of [...kidsEls, ...actionEls]) {
      node.style.opacity = '0'
      node.style.transform = ''
    }
    if (openingNote !== null) openingNote.style.opacity = '0'
    region.style.opacity = ''

    // 卡片完全展开之后才渲染内容，顺序与收起的反向消失对应（自上而下依次出现）
    const revealContent = () => {
      const step = Math.max(6, Math.min(26, 300 / Math.max(kidsEls.length, 1)))
      motion(actionEls, { opacity: [0, 1], x: [-8, 0], duration: 280, delay: stagger(16), ease: 'outCubic' })
      if (openingNote !== null) motion(openingNote, { opacity: [0, 1], duration: 260, delay: 40, ease: 'outCubic' })
      const revealed = motion(kidsEls, { opacity: [0, 1], y: [10, 0], scale: [0.99, 1], duration: 340, delay: stagger(step, { start: 80 }), ease: 'outCubic' })
      const clearInline = () => {
        for (const node of [...kidsEls, ...actionEls]) node.style.transform = ''
      }
      if (typeof revealed?.then === 'function') void revealed.then(clearInline)
      else clearInline()
    }

    animate(openingCell, { width: [openingInfo.startWidth, openingInfo.endWidth], duration: 500, ease: 'outCubic', onComplete: () => { openingCell.style.width = ''; openingCell.style.overflow = '' } })
    animate(region, {
      height: [0, openingInfo.targetHeight], duration: 500, ease: 'outCubic',
      onComplete: () => {
        region.style.height = ''
        region.style.overflow = ''
        region.style.width = ''
        delete openingCell.dataset.animating
        revealContent()
      },
    })
  }
  if (REDUCED) return
}

/** Collapse every open card, deepest level first. */
/** The bar that shows how much is selected and offers the batch move. */
function renderSelectionBar() {
  if (ui.selectionBar === undefined || ui.selectionBar === null) return
  if (!selectMode) { ui.selectionBar.hidden = true; return }
  ui.selectionBar.hidden = false
  const count = selection.size
  const moveButton = h('button', {
    class: 'btn btn-accent btn-small', attrs: { type: 'button' }, text: t('batchMove'),
    on: { click: () => openBatchMoveModal() },
  })
  moveButton.disabled = count === 0
  ui.selectionBar.replaceChildren(
    h('span', { class: 'selection-count', text: count === 0 ? t('batchHint') : t('batchTitle', { n: count }) }),
    moveButton,
    h('button', {
      class: 'btn btn-small', attrs: { type: 'button' }, text: t('batchClear'),
      on: { click: () => { selection.clear(); renderBoard(); renderChrome() } },
    }),
    h('button', {
      class: 'btn btn-small', attrs: { type: 'button' }, text: t('batchExit'),
      on: { click: () => setSelectMode(false) },
    }),
  )
}
function setSelectMode(next, preselect = []) {
  selectMode = next
  selection.clear()
  if (selectMode) {
    for (const key of preselect) selection.add(key)
    closeFan()
  }
  renderChrome()
  renderBoard()
  renderSelectionBar()
}

/** Every selection key inside one group: itself, its descendants, and their skills. */
/** Select or clear a whole group card (the card's own click behaviour in selection mode). */
function toggleSubtree(groupId) {
  const keys = subtreeKeys(groupId)
  const all = keys.length > 0 && keys.every((key) => selection.has(key))
  if (all) for (const key of keys) selection.delete(key)
  else for (const key of keys) selection.add(key)
  renderBoard()
  renderChrome()
}

function subtreeKeys(groupId) {
  const keys = [`g:${groupId}`]
  const walk = (id) => {
    for (const child of index.children.get(id) ?? []) { keys.push(`g:${child.id}`); walk(child.id) }
    for (const skill of index.skills.get(id) ?? []) keys.push(`s:${skill.name}`)
  }
  walk(groupId)
  return keys
}



// ---------------------------------------------------------------- drag & drop
/** The card being dragged, or null. */
let dragging = null

/** A grip that starts a drag for one card; hidden while selecting. */
function dragHandle(kind, id) {
  if (selectMode) return null
  return h('span', {
    class: 'drag-handle', attrs: { draggable: 'true', title: t('dragHint'), 'aria-hidden': 'true' }, text: '⠿',
    on: {
      dragstart: (event) => {
        if (selectMode) { event.preventDefault(); return }
        dragging = kind === 'group' ? { kind, id } : { kind, name: id }
        if (event.dataTransfer !== null && event.dataTransfer !== undefined) {
          event.dataTransfer.setData('text/plain', `${kind}:${id}`)
          event.dataTransfer.effectAllowed = 'move'
        }
        document.body.classList.add('is-dragging')
        const card = event.currentTarget.closest('.cell, .card')
        if (card !== null && event.dataTransfer?.setDragImage !== undefined) {
          const rect = card.getBoundingClientRect()
          event.dataTransfer.setDragImage(card, event.clientX - rect.left, event.clientY - rect.top)
        }
      },
      dragend: () => endDrag(),
    },
  })
}

function endDrag() {
  dragging = null
  document.body.classList.remove('is-dragging')
  for (const node of document.querySelectorAll('.is-drop-target, .is-drop-root')) {
    node.classList.remove('is-drop-target', 'is-drop-root')
  }
}

/** Whether the group (or the top level, null) can accept the current drag. */
function canDrop(groupId) {
  if (dragging === null) return false
  if (dragging.kind === 'skill') return true
  if (groupId === null) return true
  if (groupId === dragging.id) return false
  return !isDescendant(groupId, dragging.id)
}

/** Make one card a drop target that moves the dragged card into it. */
function wireDrop(target, groupId) {
  target.addEventListener('dragover', (event) => {
    if (!canDrop(groupId)) return
    event.preventDefault()
    if (event.dataTransfer !== null && event.dataTransfer !== undefined) event.dataTransfer.dropEffect = 'move'
    target.classList.add('is-drop-target')
  })
  target.addEventListener('dragleave', (event) => {
    if (event.relatedTarget instanceof Node && target.contains(event.relatedTarget)) return
    target.classList.remove('is-drop-target')
  })
  target.addEventListener('drop', (event) => {
    if (!canDrop(groupId)) return
    event.preventDefault()
    event.stopPropagation()
    const item = dragging
    endDrag()
    if (item !== null) void applyMove(item, groupId)
  })
}

/** One drag-and-drop move through the same endpoint the batch bar uses. */
async function applyMove(item, targetId) {
  const body = item.kind === 'group'
    ? { groups: [item.id], skills: [], targetId }
    : { groups: [], skills: [item.name], targetId }
  try {
    const data = await request(apiPath('api/move'), body)
    applyState(data.state)
    showToast(t('batchMoved', { n: data.moved ?? 1 }))
  } catch (error) {
    showError(messageOf(error))
  }
}
/** Move everything selected into one group. Groups cannot enter their own subtree. */
function openBatchMoveModal() {
  const groupIds = selectedGroups()
  const skillNames = selectedSkills()
  const count = groupIds.length + skillNames.length
  if (count === 0) return
  const banned = new Set(groupIds)
  let changed = true
  while (changed) {
    changed = false
    for (const group of index.byId.values()) {
      if (group.parentId !== null && banned.has(group.parentId) && !banned.has(group.id)) {
        banned.add(group.id)
        changed = true
      }
    }
  }
  const options = []
  if (skillNames.length === 0) options.push({ value: '', label: t('batchMoveRoot') })
  const candidates = [...index.byId.values()].filter((group) => !banned.has(group.id))
  candidates.sort((left, right) => depthOf(left.id) - depthOf(right.id) || String(left.name).localeCompare(String(right.name)))
  for (const group of candidates) options.push({ value: group.id, label: `${'　'.repeat(depthOf(group.id))}${group.name}` })
  if (options.length === 0) { showError(t('batchHint')); return }
  openModal({
    title: t('batchMoveTitle', { n: count }),
    description: t('batchMoveDesc'),
    fields: [h('select', { class: 'select', attrs: { name: 'targetId' } }, options.map((option) => h('option', { attrs: { value: option.value }, text: option.label })))],
    confirmLabel: t('save'),
    onSubmit: (values) => {
      void (async () => {
        try {
          const data = await request(apiPath('api/move'), { groups: groupIds, skills: skillNames, targetId: values.targetId === '' ? null : values.targetId })
          applyState(data.state)
          selectMode = false
          selection.clear()
          renderChrome()
          renderBoard()
          showToast(t('batchMoved', { n: data.moved ?? count }))
        } catch (error) {
          showError(messageOf(error))
        }
      })()
    },
  })
}

function collapseEverything() {
  const open = [...document.querySelectorAll('#board .cell.is-open')].reverse()
  for (const cell of open) {
    const group = index.byId.get(cell.dataset.id)
    if (group !== undefined) toggleCell(cell, group)
  }
  openGroups.clear()
}

// ---------------------------------------------------------------- mutations
async function mutate(path, body) {
  if (busy) return
  busy = true
  try {
    const data = await request(apiPath(path), body)
    applyState(data.state)
    hideError()
  } catch (error) {
    showError(messageOf(error))
  } finally {
    busy = false
  }
}
const setNode = (node, patch) => mutate('api/set', { target: nodeTarget(node), ...patch })
async function setSessionAuto() {
  if (SESSION_ID === null) return
  await mutate('api/session', { sessionId: SESSION_ID, mode: 'auto' })
}

// ---------------------------------------------------------------- fan (annular sector menu)
// 扇形菜单：以技能卡片中心为圆心，在可用空间更大的一侧张开一个环形扇区。
// 扇区被切成 N 个内嵌切片（每个操作一片），从正面（圆心指向外侧的角度 0）向两侧
// 依次扫开；卡片本体同时悬浮起来，并跟着鼠标围绕圆心轻微晃动。
let fanState = null
// 关闭动画会清空图层；新扇形打开时必须让旧的收尾失效，否则会把新的一起清掉。
let fanToken = 0
let fanFrame = null

const fanPoint = (radius, angle) => [Math.cos(angle) * radius, Math.sin(angle) * radius]

/** 一段环形扇区的路径：两条弧 + 两条直边。 */
function fanSlicePath(inner, outer, a0, a1) {
  const [x0, y0] = fanPoint(inner, a0)
  const [x1, y1] = fanPoint(outer, a0)
  const [x2, y2] = fanPoint(outer, a1)
  const [x3, y3] = fanPoint(inner, a1)
  const large = a1 - a0 > Math.PI ? 1 : 0
  return `M ${x0} ${y0} L ${x1} ${y1} A ${outer} ${outer} 0 ${large} 1 ${x2} ${y2} L ${x3} ${y3} A ${inner} ${inner} 0 ${large} 0 ${x0} ${y0} Z`
}

function stopFanFrame() {
  if (fanFrame === null) return
  cancelAnimationFrame(fanFrame)
  fanFrame = null
}

function closeFan(instant = false) {
  if (fanState === null) return
  const { layer, source, stage, ghost, slices, labels, onPointer, onClick } = fanState
  fanState = null
  const layerNode = layer
  // 外圈/输入条随扇形一起收掉
  setTimeout(() => { layerNode.querySelectorAll('.fan-wedge-outer, .fan-input').forEach((node) => node.remove()) }, 0)
  const token = ++fanToken
  stopFanFrame()
  if (onPointer !== null) window.removeEventListener('pointermove', onPointer)
  if (onClick !== null && onClick !== undefined) layer.removeEventListener('click', onClick)
  layer.style.cursor = ''
  const restore = () => {
    if (token !== fanToken) return
    source.style.visibility = ''
    layer.hidden = true
    layer.replaceChildren()
  }
  if (instant || REDUCED) { restore(); return }
  const finish = () => { if (token === fanToken) restore() }
  for (const slice of slices) {
    animate(slice.proxy, {
      p: 0, duration: 190, delay: slice.order * 16, ease: 'inQuad',
      onUpdate: () => {
        const half = ((slice.a1 - slice.a0) / 2) * slice.proxy.p
        slice.path.setAttribute('d', fanSlicePath(slice.inner, slice.outer, slice.mid - half, slice.mid + half))
      },
    })
  }
  motion(layer.querySelectorAll('.fan-base, .fan-sheen, .fan-outline, .fan-rim, .fan-separator, .fan-glow'), { opacity: 0, duration: 170, ease: 'inQuad' })
  motion(labels, { opacity: 0, duration: 140, ease: 'inQuad' })
  motion(stage, { opacity: 0, duration: 200 })
  motion(ghost, { opacity: 0, scale: 1, y: 0, x: 0, rotate: 0, duration: 220, ease: 'inQuad' })
  motion(layer.querySelector('.fan-backdrop'), { opacity: 0, duration: 240, onComplete: finish })
}

/**
 * 打开扇形：圆心 = 卡片中心；扇区朝空间较大的一侧；切片自中间向两侧扫开；
 * 卡片复制一份悬浮起来（原卡片隐藏），两者一起跟随鼠标围绕圆心晃动。
 */
/** 扇形切片上的线性小图标，和卡片图标同一套线条语言。 */
function fanIcon(kind) {
  const svgNS = 'http://www.w3.org/2000/svg'
  const svg = document.createElementNS(svgNS, 'svg')
  svg.setAttribute('viewBox', '0 0 16 16')
  svg.setAttribute('width', '14')
  svg.setAttribute('height', '14')
  svg.setAttribute('fill', 'none')
  svg.setAttribute('stroke', 'currentColor')
  svg.setAttribute('stroke-width', '1.4')
  svg.setAttribute('stroke-linecap', 'round')
  svg.setAttribute('stroke-linejoin', 'round')
  const shapes = {
    check: [['path', { d: 'M3.2 8.3l3.2 3.2 6.4-6.9' }]],
    pin: [['path', { d: 'M8 14c3.2-3.3 4.7-5.8 4.7-8a4.7 4.7 0 1 0-9.4 0c0 2.2 1.5 4.7 4.7 8z' }], ['circle', { cx: '8', cy: '6', r: '1.6' }]],
    globe: [['circle', { cx: '8', cy: '8', r: '5.2' }], ['path', { d: 'M2.8 8h10.4' }], ['path', { d: 'M8 2.8c2.5 2.6 2.5 7.8 0 10.4' }], ['path', { d: 'M8 2.8c-2.5 2.6-2.5 7.8 0 10.4' }]],
    target: [['circle', { cx: '8', cy: '8', r: '5.2' }], ['circle', { cx: '8', cy: '8', r: '2.3' }], ['circle', { cx: '8', cy: '8', r: '0.7' }]],
    cross: [['path', { d: 'M4.4 4.4l7.2 7.2' }], ['path', { d: 'M11.6 4.4l-7.2 7.2' }]],
    inherit: [['path', { d: 'M8 12.4V4.2' }], ['path', { d: 'M4.7 7.5L8 4.2l3.3 3.3' }], ['path', { d: 'M3.2 13.2h9.6' }]],
    folder: [['path', { d: 'M2.9 4.7h3.7l1.5 1.7h5v6.2H2.9z' }]],
  }
  for (const [tag, attrs] of shapes[kind] ?? shapes.check) {
    const element = document.createElementNS(svgNS, tag)
    for (const [name, value] of Object.entries(attrs)) element.setAttribute(name, value)
    svg.append(element)
  }
  return svg
}

function openFan(anchor, items, captionText) {
  closeFan(true)
  clearCardTilt()
  fanToken += 1
  const layer = ui.fan
  layer.hidden = false
  layer.replaceChildren()

  const source = anchor.closest?.('.card') ?? anchor
  const rect = source.getBoundingClientRect()
  const cx = rect.left + rect.width / 2
  const cy = rect.top + rect.height / 2
  const count = items.length
  const spreadTarget = ((56 + count * 12) * Math.PI) / 180

  /** 沿某个方向到视口边缘还剩多少空间。 */
  const wallRoom = (angle) => {
    const dx = Math.cos(angle)
    const dy = Math.sin(angle)
    const x = dx > 0.001 ? (window.innerWidth - 16 - cx) / dx : dx < -0.001 ? (16 - cx) / dx : Infinity
    const y = dy > 0.001 ? (window.innerHeight - 16 - cy) / dy : dy < -0.001 ? (16 - cy) / dy : Infinity
    return Math.max(0, Math.min(x, y))
  }
  // 八个方向里挑空间最大的那个（按扇区两侧边缘一起估），同分优先右边
  const halfProbe = spreadTarget / 2
  const directions = [0, Math.PI / 4, -Math.PI / 4, Math.PI / 2, -Math.PI / 2, (3 * Math.PI) / 4, (-3 * Math.PI) / 4, Math.PI]
  let baseAngle = directions[0]
  let room = -1
  for (const angle of directions) {
    const score = Math.min(wallRoom(angle), wallRoom(angle - halfProbe), wallRoom(angle + halfProbe))
    if (score > room + 0.5) { room = score; baseAngle = angle }
  }
  layer.dataset.direction = String(Math.round((baseAngle * 180) / Math.PI))

  // 内弧与卡片之间留出空隙；环宽保持窄，读起来像一圈菜单而不是翅膀
  const inner = Math.hypot(rect.width, rect.height) / 2 + 24
  const band = Math.max(46, Math.min(78, Math.max(inner + 48, room - 10) - inner))
  const outer = inner + band
  const spread = spreadTarget
  const sliceAngle = spread / count
  const gap = Math.min(0.012, sliceAngle * 0.05)
  const size = Math.ceil(outer + 30)
  layer.dataset.geometry = JSON.stringify({ cx, cy, inner, outer, spread, baseAngle, count })

  const backdrop = h('div', { class: 'fan-backdrop' })
  const stage = h('div', { class: 'fan-stage' })
  stage.style.left = `${cx}px`
  stage.style.top = `${cy}px`

  // 圆心处的柔光，把扇形和卡片连成一个整体
  const glowSize = Math.round((outer + 70) * 2)
  const glow = h('div', { class: 'fan-glow' })
  glow.style.width = `${glowSize}px`
  glow.style.height = `${glowSize}px`
  glow.style.left = `${-glowSize / 2}px`
  glow.style.top = `${-glowSize / 2}px`
  stage.append(glow)

  const svgNS = 'http://www.w3.org/2000/svg'
  const svg = document.createElementNS(svgNS, 'svg')
  svg.setAttribute('class', 'fan-wedge')
  svg.setAttribute('viewBox', `${-size} ${-size} ${size * 2} ${size * 2}`)
  svg.setAttribute('width', String(size * 2))
  svg.setAttribute('height', String(size * 2))
  svg.style.left = `${-size}px`
  svg.style.top = `${-size}px`

  // 一片从内弧到外弧的品牌色渐变，让整块扇区像一个玻璃面
  const defs = document.createElementNS(svgNS, 'defs')
  const gradient = document.createElementNS(svgNS, 'linearGradient')
  gradient.setAttribute('id', 'fan-fill')
  gradient.setAttribute('gradientUnits', 'userSpaceOnUse')
  gradient.setAttribute('x1', '0')
  gradient.setAttribute('y1', '0')
  gradient.setAttribute('x2', String(Math.cos(baseAngle) * outer))
  gradient.setAttribute('y2', String(Math.sin(baseAngle) * outer))
  const stopA = document.createElementNS(svgNS, 'stop')
  stopA.setAttribute('offset', '0%')
  stopA.setAttribute('class', 'fan-stop-a')
  const stopB = document.createElementNS(svgNS, 'stop')
  stopB.setAttribute('offset', '100%')
  stopB.setAttribute('class', 'fan-stop-b')
  gradient.append(stopA, stopB)
  defs.append(gradient)
  svg.append(defs)
  stage.append(svg)

  const sectorStart = baseAngle - spread / 2
  const sectorEnd = baseAngle + spread / 2
  const base = document.createElementNS(svgNS, 'path')
  base.setAttribute('class', 'fan-base')
  base.setAttribute('d', fanSlicePath(inner, outer, sectorStart, sectorEnd))
  const outline = document.createElementNS(svgNS, 'path')
  outline.setAttribute('class', 'fan-outline')
  outline.setAttribute('d', fanSlicePath(inner, outer, sectorStart, sectorEnd))
  svg.append(base)

  // 标签居中在环带里：图标 + 名称 + 状态胶囊；整片扇区都是热区，标签本身不接指针
  const midRadius = (inner + outer) / 2
  const labelWidth = Math.max(58, Math.round(midRadius * sliceAngle - 6))
  const slices = []
  const labels = []
  // 无论向哪个方向张开，切片都按屏幕从上到下的顺序对应菜单项：
  // 先把几何槽位按 y 排序，再把 items 依次放进这些槽位。
  const slotMids = Array.from({ length: count }, (_, slot) => sectorStart + sliceAngle * (slot + 0.5))
  const itemForSlot = new Array(count)
  slotMids
    .map((mid, slot) => ({ slot, y: Math.sin(mid) }))
    .sort((left, right) => left.y - right.y)
    .forEach((entry, position) => { itemForSlot[entry.slot] = items[position] })
  for (let slot = 0; slot < count; slot += 1) {
    const item = itemForSlot[slot]
    const a0 = sectorStart + sliceAngle * slot + gap / 2
    const a1 = sectorStart + sliceAngle * (slot + 1) - gap / 2
    const mid = (a0 + a1) / 2
    const path = document.createElementNS(svgNS, 'path')
    path.setAttribute('class', 'fan-slice-path')
    path.setAttribute('fill', 'url(#fan-fill)')
    path.setAttribute('d', fanSlicePath(inner, outer, mid, mid))
    svg.append(path)

    const [labelX, labelY] = fanPoint(midRadius, mid)
    const textWidth = [...item.label].reduce((sum, char) => sum + (char.charCodeAt(0) > 255 ? 12.6 : 6.4), 0)
    const withIcon = item.icon !== 'none' && 21 + textWidth <= labelWidth - 8
    const label = h('button', {
      class: 'fan-slice-label', attrs: { type: 'button', title: item.hint ?? item.label },
      on: {
        click: () => { if (typeof item.submenu === 'function') { openOuter(item.submenu(), { mid, path, label }) } else { closeFan(); item.run() } },
        focus: () => { path.classList.add('is-hot'); label.classList.add('is-hot') },
        blur: () => { path.classList.remove('is-hot'); label.classList.remove('is-hot') },
      },
    },
    h('span', { class: 'fan-slice-main' },
      withIcon ? h('span', { class: 'fan-slice-icon' }, fanIcon(item.icon ?? 'check')) : null,
      h('span', { class: 't', text: item.label })),
    item.key === undefined ? null : h('span', { class: 'k', text: item.key }))
    label.style.left = `${labelX}px`
    label.style.top = `${labelY}px`
    label.style.maxWidth = `${labelWidth}px`
    // 弧长不够时只缩小文字，不把字挤出这一片扇区
    const textEl = label.querySelector('.t')
    if (textEl !== null && textWidth + 14 > labelWidth) {
      textEl.style.fontSize = `${Math.max(10, Math.min(12, ((labelWidth - 14) / Math.max(textWidth, 1)) * 12)).toFixed(1)}px`
    }
    stage.append(label)
    labels.push(label)

    const proxy = { p: 0 }
    slices.push({ path, label, proxy, inner, outer, a0, a1, mid, item })
  }

  // 切片之间的发丝分隔线，最后再描一次整块轮廓
  const separators = []
  for (let index = 1; index < count; index += 1) {
    const angle = sectorStart + sliceAngle * index
    const [x0, y0] = fanPoint(inner + 2, angle)
    const [x1, y1] = fanPoint(outer - 2, angle)
    const line = document.createElementNS(svgNS, 'line')
    line.setAttribute('class', 'fan-separator')
    line.setAttribute('x1', String(x0))
    line.setAttribute('y1', String(y0))
    line.setAttribute('x2', String(x1))
    line.setAttribute('y2', String(y1))
    svg.append(line)
    separators.push(line)
  }
  // 自上而下的柔和高光：让扇面看起来是有材质的一层薄玻璃
  const sheenGradient = document.createElementNS(svgNS, 'linearGradient')
  sheenGradient.setAttribute('id', 'fan-sheen')
  sheenGradient.setAttribute('gradientUnits', 'userSpaceOnUse')
  sheenGradient.setAttribute('x1', '0')
  sheenGradient.setAttribute('y1', String(-outer))
  sheenGradient.setAttribute('x2', '0')
  sheenGradient.setAttribute('y2', String(outer))
  const sheenA = document.createElementNS(svgNS, 'stop')
  sheenA.setAttribute('offset', '0%')
  sheenA.setAttribute('class', 'fan-sheen-a')
  const sheenB = document.createElementNS(svgNS, 'stop')
  sheenB.setAttribute('offset', '62%')
  sheenB.setAttribute('class', 'fan-sheen-b')
  sheenGradient.append(sheenA, sheenB)
  defs.append(sheenGradient)
  const sheen = document.createElementNS(svgNS, 'path')
  sheen.setAttribute('class', 'fan-sheen')
  sheen.setAttribute('fill', 'url(#fan-sheen)')
  sheen.setAttribute('d', fanSlicePath(inner, outer, sectorStart, sectorEnd))
  svg.append(sheen)

  const rimStart = fanPoint(outer, sectorStart)
  const rimEnd = fanPoint(outer, sectorEnd)
  const rim = document.createElementNS(svgNS, 'path')
  rim.setAttribute('class', 'fan-rim')
  rim.setAttribute('d', `M ${rimStart[0]} ${rimStart[1]} A ${outer} ${outer} 0 ${spread > Math.PI ? 1 : 0} 1 ${rimEnd[0]} ${rimEnd[1]}`)
  svg.append(rim)
  svg.append(outline)
  svg.append(defs)
  layer.append(backdrop, stage)

  // 从正面（角度 0 附近）向两侧的顺序：扫开时中间先出现，两端后出现
  const center = baseAngle
  slices
    .map((slice, index) => ({ index, distance: Math.abs(((slice.mid - center + Math.PI * 3) % (Math.PI * 2)) - Math.PI) }))
    .sort((left, right) => left.distance - right.distance)
    .forEach((entry, order) => { slices[entry.index].order = order })

  // 悬浮卡片：克隆一份放在扇形中心，原卡片暂时隐藏
  const ghost = source.cloneNode(true)
  ghost.removeAttribute('tabindex')
  ghost.removeAttribute('role')
  ghost.classList.add('fan-ghost')
  ghost.style.left = `${rect.left}px`
  ghost.style.top = `${rect.top}px`
  ghost.style.width = `${rect.width}px`
  ghost.style.height = `${rect.height}px`
  layer.append(ghost)
  source.style.visibility = 'hidden'

  const sway = { x: 0, y: 0, rot: -17, ghostX: 0, ghostY: 12, ghostRot: 0, scale: 1 }
  const target = { x: 0, y: 0, rot: 0, ghostX: 0, ghostY: -6, ghostRot: 0, scale: 1.04 }
  let hotIndex = -1
  const sliceAt = (clientX, clientY) => {
    const dx = clientX - cx
    const dy = clientY - cy
    const radius = Math.hypot(dx, dy)
    if (radius < inner - 12 || radius > outer + 12) return -1
    const tau = Math.PI * 2
    let delta = (Math.atan2(dy, dx) - (baseAngle - spread / 2)) % tau
    if (delta < 0) delta += tau
    if (delta > spread) return -1
    return Math.min(count - 1, Math.max(0, Math.floor(delta / sliceAngle)))
  }
  const setHot = (index) => {
    if (index === hotIndex) return
    hotIndex = index
    slices.forEach((slice, position) => {
      const hot = position === index
      slice.path.classList.toggle('is-hot', hot)
      slice.label.classList.toggle('is-hot', hot)
    })
    layer.style.cursor = index >= 0 ? 'pointer' : ''
  }
  const onPointer = (event) => {
    const dx = Math.max(-1, Math.min(1, (event.clientX - cx) / Math.max(outer, 1)))
    const dy = Math.max(-1, Math.min(1, (event.clientY - cy) / Math.max(outer, 1)))
    target.x = dx * 9
    target.y = dy * 9
    target.rot = dx * 5
    target.ghostX = dx * 8
    target.ghostY = -6 + dy * 8
    target.ghostRot = dx * 2.4
    if (subRing !== null) { subRing.setHot(event.clientX, event.clientY); return }
    setHot(sliceAt(event.clientX, event.clientY))
  }
  const onClick = (event) => {
    if (!(event.target instanceof Element)) return
    if (event.target.closest('.fan-input') !== null) return
    if (event.target.closest('.fan-slice-label') !== null) return
    if (subRing !== null) {
      const outerIndex = subRing.hitTest(event.clientX, event.clientY)
      if (outerIndex >= 0) { subRing.pick(outerIndex); return }
      // 点二级菜单外（内圈或页面任意空白）一次性全部关闭
      closeFan()
      return
    }
    const index = sliceAt(event.clientX, event.clientY)
    if (index < 0) { closeFan(); return }
    const item = slices[index].item
    if (typeof item.submenu === 'function') { openOuter(item.submenu(), slices[index]); return }
    closeFan()
    item.run()
  }
  // ── 二级扇形：在第一圈外侧再开一圈，替代原来的对话框
  let subRing = null
  let subInput = null
  const removeSubInput = () => {
    if (subInput !== null) { subInput.remove(); subInput = null }
  }
  const unmuteRing = () => {
    svg.classList.remove('is-muted')
    for (const label of labels) { label.classList.remove('is-muted'); label.disabled = false }
  }
  function closeSubRing(instant = false) {
    removeSubInput()
    if (subRing === null) return
    const ring = subRing
    subRing = null
    unmuteRing()
    if (ring.trigger !== undefined && ring.trigger !== null) {
      ring.trigger.path.classList.remove('is-trigger')
      ring.trigger.label.classList.remove('is-trigger')
    }
    if (instant || REDUCED) {
      ring.labels.forEach((entry) => entry.label.remove())
      ring.svg.remove()
      return
    }
    stage.querySelectorAll('.fan-origin-pulse').forEach((node) => node.remove())
    motion(ring.labels.map((entry) => entry.label), { opacity: 0, duration: 120 })
    motion(ring.svg, { opacity: 0, duration: 170, onComplete: () => {
      ring.labels.forEach((entry) => entry.label.remove())
      ring.svg.remove()
    } })
  }

  function openOuter(entries, trigger) {
    closeSubRing()
    setHot(-1)
    // 外圈以「被点的那个按钮」的中线为轴，而不是整个一级扇形的中线
    const axis = trigger !== undefined && trigger !== null && typeof trigger.mid === 'number' ? trigger.mid : baseAngle
    const count2 = entries.length
    const spread2 = ((48 + count2 * 12) * Math.PI) / 180
    const inner2 = outer + 12
    const halfProbe2 = spread2 / 2
    const outerRoom = Math.min(wallRoom(axis), wallRoom(axis - halfProbe2), wallRoom(axis + halfProbe2))
    const maxOuter2 = Math.max(inner2 + 40, outerRoom - 12)
    const band2 = Math.max(38, Math.min(64, maxOuter2 - inner2))
    const outer2 = inner2 + band2
    const sliceAngle2 = spread2 / count2
    const start2 = axis - spread2 / 2
    const gap2 = Math.min(0.012, sliceAngle2 * 0.05)
    const size2 = Math.ceil(outer2 + 26)

    const svg2 = document.createElementNS(svgNS, 'svg')
    svg2.setAttribute('class', 'fan-wedge fan-wedge-outer')
    svg2.setAttribute('viewBox', `${-size2} ${-size2} ${size2 * 2} ${size2 * 2}`)
    svg2.setAttribute('width', String(size2 * 2))
    svg2.setAttribute('height', String(size2 * 2))
    svg2.style.left = `${-size2}px`
    svg2.style.top = `${-size2}px`
    const defs2 = document.createElementNS(svgNS, 'defs')
    const gradient2 = document.createElementNS(svgNS, 'linearGradient')
    gradient2.setAttribute('id', 'fan-fill-2')
    gradient2.setAttribute('gradientUnits', 'userSpaceOnUse')
    gradient2.setAttribute('x1', '0')
    gradient2.setAttribute('y1', '0')
    gradient2.setAttribute('x2', String(Math.cos(axis) * outer2))
    gradient2.setAttribute('y2', String(Math.sin(axis) * outer2))
    const stopA2 = document.createElementNS(svgNS, 'stop')
    stopA2.setAttribute('offset', '0%')
    stopA2.setAttribute('class', 'fan-stop-a')
    const stopB2 = document.createElementNS(svgNS, 'stop')
    stopB2.setAttribute('offset', '100%')
    stopB2.setAttribute('class', 'fan-stop-b')
    gradient2.append(stopA2, stopB2)
    defs2.append(gradient2)
    // 扫开用的裁切：一开始是一条零宽的线，随后沿弧面扫成整圈
    const sweepClip = document.createElementNS(svgNS, 'clipPath')
    sweepClip.setAttribute('id', 'fan-sweep-clip')
    const sweepShape = document.createElementNS(svgNS, 'path')
    sweepShape.setAttribute('class', 'fan-sweep-shape')
    sweepShape.setAttribute('d', fanSlicePath(inner2 - 3, outer2 + 3, axis - 0.0006, axis + 0.0006))
    sweepClip.append(sweepShape)
    defs2.append(sweepClip)
    const sweepGroup = document.createElementNS(svgNS, 'g')
    sweepGroup.setAttribute('clip-path', 'url(#fan-sweep-clip)')
    svg2.append(defs2)
    const base2 = document.createElementNS(svgNS, 'path')
    base2.setAttribute('class', 'fan-base')
    base2.setAttribute('d', fanSlicePath(inner2, outer2, start2, start2 + spread2))
    sweepGroup.append(base2)
    stage.append(svg2)

    // 外圈同样从上到下排
    const itemForSlot2 = new Array(count2)
    Array.from({ length: count2 }, (_, slot) => ({ slot, y: Math.sin(start2 + sliceAngle2 * (slot + 0.5)) }))
      .sort((left, right) => left.y - right.y)
      .forEach((entry, position) => { itemForSlot2[entry.slot] = entries[position] })

    const midRadius2 = (inner2 + outer2) / 2
    const labelWidth2 = Math.max(62, Math.round(midRadius2 * sliceAngle2 - 6))
    const slices2 = []
    for (let slot = 0; slot < count2; slot += 1) {
      const entry = itemForSlot2[slot]
      const mid = start2 + sliceAngle2 * (slot + 0.5)
      const path2 = document.createElementNS(svgNS, 'path')
      path2.setAttribute('class', 'fan-slice-path')
      path2.setAttribute('fill', 'url(#fan-fill-2)')
      path2.setAttribute('d', fanSlicePath(inner2, outer2, mid, mid))
      sweepGroup.append(path2)

      const [labelX2, labelY2] = fanPoint(midRadius2, mid)
      const textWidth2 = [...entry.label].reduce((sum, char) => sum + (char.charCodeAt(0) > 255 ? 12.6 : 6.4), 0)
      const withIcon2 = 21 + textWidth2 <= labelWidth2 - 8
      const label2 = h('button', {
        class: 'fan-slice-label', attrs: { type: 'button', title: entry.hint ?? entry.label },
        on: {
          click: () => pickOuter(slot),
          focus: () => { path2.classList.add('is-hot'); label2.classList.add('is-hot') },
          blur: () => { path2.classList.remove('is-hot'); label2.classList.remove('is-hot') },
        },
      },
      h('span', { class: 'fan-slice-main' },
        withIcon2 ? h('span', { class: 'fan-slice-icon' }, fanIcon(entry.icon ?? 'check')) : null,
        h('span', { class: 't', text: entry.label })))
      label2.style.left = `${labelX2}px`
      label2.style.top = `${labelY2}px`
      label2.style.maxWidth = `${labelWidth2}px`
      label2.style.opacity = '0'
      const textEl2 = label2.querySelector('.t')
      if (textEl2 !== null && textWidth2 + 14 > labelWidth2) {
        textEl2.style.fontSize = `${Math.max(10, Math.min(12, ((labelWidth2 - 14) / Math.max(textWidth2, 1)) * 12)).toFixed(1)}px`
      }
      stage.append(label2)
      slices2.push({ path: path2, label: label2, proxy: { p: 0 }, mid, a0: mid - sliceAngle2 / 2 + gap2 / 2, a1: mid + sliceAngle2 / 2 - gap2 / 2 })
    }

    const separators2 = []
    for (let index = 1; index < count2; index += 1) {
      const angle = start2 + sliceAngle2 * index
      const [x0, y0] = fanPoint(inner2 + 2, angle)
      const [x1, y1] = fanPoint(outer2 - 2, angle)
      const line2 = document.createElementNS(svgNS, 'line')
      line2.setAttribute('class', 'fan-separator')
      line2.setAttribute('x1', String(x0))
      line2.setAttribute('y1', String(y0))
      line2.setAttribute('x2', String(x1))
      line2.setAttribute('y2', String(y1))
      sweepGroup.append(line2)
      separators2.push(line2)
    }
    const outline2 = document.createElementNS(svgNS, 'path')
    outline2.setAttribute('class', 'fan-outline')
    outline2.setAttribute('d', fanSlicePath(inner2, outer2, start2, start2 + spread2))
    sweepGroup.append(outline2)
    const rimStart2 = fanPoint(outer2, start2)
    const rimEnd2 = fanPoint(outer2, start2 + spread2)
    const rim2 = document.createElementNS(svgNS, 'path')
    rim2.setAttribute('class', 'fan-rim')
    rim2.setAttribute('d', `M ${rimStart2[0]} ${rimStart2[1]} A ${outer2} ${outer2} 0 ${spread2 > Math.PI ? 1 : 0} 1 ${rimEnd2[0]} ${rimEnd2[1]}`)
    sweepGroup.append(rim2)
    svg2.append(sweepGroup)

    // 展开时用来"画"的两条参考线：从按钮中线出去，最后分别停在二级扇形的两条边上
    const guideLow = document.createElementNS(svgNS, 'line')
    guideLow.setAttribute('class', 'fan-guide')
    const guideHigh = document.createElementNS(svgNS, 'line')
    guideHigh.setAttribute('class', 'fan-guide')
    svg2.append(guideLow, guideHigh)

    const hitTest2 = (clientX, clientY) => {
      const dx = clientX - cx
      const dy = clientY - cy
      const radius = Math.hypot(dx, dy)
      if (radius < inner2 - 10 || radius > outer2 + 10) return -1
      const tau = Math.PI * 2
      let delta = (Math.atan2(dy, dx) - start2) % tau
      if (delta < 0) delta += tau
      if (delta > spread2) return -1
      return Math.min(count2 - 1, Math.max(0, Math.floor(delta / sliceAngle2)))
    }
    let hot2 = -1
    const setHot2 = (clientX, clientY) => {
      const index = hitTest2(clientX, clientY)
      if (index === hot2) return
      hot2 = index
      slices2.forEach((slice, position) => {
        slice.path.classList.toggle('is-hot', position === index)
        slice.label.classList.toggle('is-hot', position === index)
      })
      layer.style.cursor = index >= 0 ? 'pointer' : ''
    }
    const pickOuter = (slot) => {
      const entry = itemForSlot2[slot]
      if (entry.kind === 'path') { showPathInput(entry.run); return }
      closeFan()
      entry.run()
    }

    subRing = {
      svg: svg2, outer2, axis, labels: slices2, hitTest: hitTest2, setHot: setHot2, pick: pickOuter, trigger,
    }
    svg.classList.add('is-muted')
    for (const label of labels) { label.classList.add('is-muted'); label.disabled = true }
    // 触发按钮保持高亮：明确这圈是从它长出来的
    if (trigger !== undefined && trigger !== null) {
      trigger.path.classList.add('is-trigger')
      trigger.label.classList.add('is-trigger')
    }

    if (REDUCED) {
      sweepShape.setAttribute('d', fanSlicePath(inner2 - 3, outer2 + 3, start2 - 0.004, start2 + spread2 + 0.004))
      for (const slice of slices2) { slice.path.style.opacity = '1'; slice.label.style.opacity = '1' }
      guideLow.remove()
      guideHigh.remove()
    } else {
      const halfWave = spread2 / 2
      const guideStart = outer + 2
      const sweepState = { grow: 0, retract: 0, sweep: 0 }
      const placeGuide = (element, radiusIn, radiusOut, angle) => {
        const [x1, y1] = fanPoint(radiusIn, angle)
        const [x2, y2] = fanPoint(radiusOut, angle)
        element.setAttribute('x1', String(x1))
        element.setAttribute('y1', String(y1))
        element.setAttribute('x2', String(x2))
        element.setAttribute('y2', String(y2))
      }
      const renderSweep = () => {
        const low = axis - halfWave * sweepState.sweep
        const high = axis + halfWave * sweepState.sweep
        const radiusIn = guideStart + (inner2 - guideStart) * sweepState.retract
        const radiusOut = guideStart + (outer2 - guideStart) * sweepState.grow
        placeGuide(guideLow, radiusIn, radiusOut, low)
        placeGuide(guideHigh, radiusIn, radiusOut, high)
        if (sweepState.sweep > 0.0001) {
          sweepShape.setAttribute('d', fanSlicePath(inner2 - 3, outer2 + 3, low - 0.004, high + 0.004))
        }
      }
      renderSweep()
      const revealLabels = () => {
        slices2
          .map((slice, index) => ({ index, distance: Math.abs(slice.mid - axis) }))
          .sort((left, right) => left.distance - right.distance)
          .forEach((entry, order) => {
            motion(slices2[entry.index].label, { opacity: [0, 1], duration: 160, delay: 10 + order * 32, ease: 'outCubic' })
          })
      }
      // ① 从按钮中线向外伸出一条线，伸到二级外缘为止
      animate(sweepState, {
        grow: 1, duration: 75, ease: 'outCubic', onUpdate: renderSweep,
        onComplete: () => {
          if (fanState === null) return
          // ② 一级外缘到二级内缘之间的那一段线收掉
          animate(sweepState, {
            retract: 1, duration: 53, ease: 'inOutCubic', onUpdate: renderSweep,
            onComplete: () => {
              if (fanState === null) return
              // ③ 线分成两边，沿弧面往两侧移动，直到二级扇形最终的两条边
              animate(sweepState, {
                sweep: 1, duration: 119, ease: 'outCubic', onUpdate: renderSweep,
                onComplete: () => {
                  if (fanState === null) return
                  // ④ 扫完：补全轮廓、收掉参考线，再渲染按钮
                  sweepShape.setAttribute('d', fanSlicePath(inner2 - 3, outer2 + 3, start2 - 0.004, start2 + spread2 + 0.004))
                  motion([guideLow, guideHigh], {
                    opacity: 0, duration: 120, ease: 'inQuad',
                    onComplete: () => { guideLow.remove(); guideHigh.remove() },
                  })
                  revealLabels()
                },
              })
            },
          })
        },
      })
    }
  }

  // 指定工作区：在扇形旁边浮一个小输入条，而不是打开面板
  function showPathInput(onConfirm) {
    removeSubInput()
    const anchorRadius = (subRing === null ? outer : subRing.outer2) + 26
    const anchorAngle = subRing !== null && typeof subRing.axis === 'number' ? subRing.axis : baseAngle
    const rawX = cx + Math.cos(anchorAngle) * anchorRadius
    const rawY = cy + Math.sin(anchorAngle) * anchorRadius
    const box = h('div', { class: 'fan-input' })
    const input = h('input', {
      class: 'fan-input-field', attrs: { type: 'text', placeholder: t('scopePathPlaceholder'), spellcheck: 'false' },
      on: {
        keydown: (event) => {
          if (event.key === 'Enter') { event.preventDefault(); event.stopPropagation(); commit() }
          else if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); cancel() }
        },
      },
    })
    const commit = () => {
      const value = input.value.trim()
      if (value === '') { input.focus(); return }
      removeSubInput()
      closeFan()
      onConfirm(value)
    }
    const cancel = () => { removeSubInput(); closeSubRing() }
    box.append(
      h('span', { class: 'fan-input-label', text: t('scopePathLabel') }),
      input,
      h('button', { class: 'btn btn-accent fan-input-btn', attrs: { type: 'button' }, text: t('confirm'), on: { click: commit } }),
      h('button', { class: 'btn fan-input-btn', attrs: { type: 'button' }, text: t('cancel'), on: { click: cancel } }))
    box.style.left = `${Math.max(170, Math.min(window.innerWidth - 170, rawX))}px`
    box.style.top = `${Math.max(48, Math.min(window.innerHeight - 48, rawY))}px`
    layer.append(box)
    subInput = box
    input.focus()
  }

  const frame = () => {
    for (const key of Object.keys(sway)) sway[key] += (target[key] - sway[key]) * 0.12
    if (fanState === null) { fanFrame = null; return }
    stage.style.transform = `translate(${sway.x}px, ${sway.y}px) rotate(${sway.rot}deg)`
    ghost.style.transform = `translate(${sway.ghostX}px, ${sway.ghostY}px) rotate(${sway.ghostRot}deg) scale(${sway.scale})`
    fanFrame = requestAnimationFrame(frame)
  }

  fanState = { layer, source, stage, ghost, slices, labels, onPointer, onClick, sway, target, closeSub: () => { if (subRing === null && subInput === null) return false; closeSubRing(); return true } }
  window.addEventListener('pointermove', onPointer)
  layer.addEventListener('click', onClick)
  fanFrame = requestAnimationFrame(frame)

  // 入场：柔光展开，切片从正面依次扫开，轮廓与标签随后浮现
  if (!REDUCED) {
    motion(backdrop, { opacity: [0, 1], duration: 220 })
    motion(stage, { opacity: [0, 1], duration: 240 })
    motion(glow, { opacity: [0, 1], scale: [0.62, 1], duration: 520, ease: 'outCubic' })
    motion(ghost, { opacity: [0, 1], duration: 300, ease: 'outCubic' })
    motion(base, { opacity: [0, 0.92], duration: 320, ease: 'outCubic' })
    motion(sheen, { opacity: [0, 0.9], duration: 360, delay: 60, ease: 'outCubic' })
    for (const slice of slices) {
      animate(slice.proxy, {
        p: 1, duration: 280, delay: 40 + slice.order * 55, ease: 'outCubic',
        onUpdate: () => {
          const half = ((slice.a1 - slice.a0) / 2) * slice.proxy.p
          slice.path.setAttribute('d', fanSlicePath(slice.inner, slice.outer, slice.mid - half, slice.mid + half))
          slice.path.style.opacity = String(0.15 + 0.85 * slice.proxy.p)
        },
      })
    }
    motion(separators, { opacity: [0, 1], duration: 220, delay: 150, ease: 'outCubic' })
    motion(rim, { opacity: [0, 1], duration: 300, delay: 200, ease: 'outCubic' })
    motion(outline, { opacity: [0, 1], duration: 280, delay: 170, ease: 'outCubic' })
    labels.forEach((label, index) => {
      motion(label, { opacity: [0, 1], duration: 260, delay: 70 + (slices[index].order ?? index) * 55 + 110, ease: 'outCubic' })
    })
  } else {
    for (const slice of slices) slice.path.style.opacity = '1'
    base.style.opacity = '0.92'
    sheen.style.opacity = '0.9'
    outline.style.opacity = '1'
    rim.style.opacity = '1'
    for (const line of separators) line.style.opacity = '1'
  }
}

function openSkillFan(skill, anchor) {
  const enabled = skill.enabled !== false
  if (skill.control === 'file') {
    // Workspace skills are published by DSH itself: the only real switch is the
    // instruction file, so the fan offers exactly that.
    openFan(anchor, [
      {
        label: enabled ? t('stateDisabled') : t('stateEnabled'),
        icon: enabled ? 'cross' : 'check',
        hint: t('hintFileSwitch'),
        run: () => { void setNode(skill, { enabled: !enabled }) },
      },
      {
        label: t('fanAuto'),
        key: skill.auto === true ? t('on') : t('off'),
        icon: 'pin',
        hint: t('hintDefault'),
        run: () => { void setNode(skill, { auto: !(skill.auto === true) }) },
      },
    ], t('fanCaption', { name: skill.name }))
    return
  }
  const items = [
    { label: enabled ? t('stateDisabled') : t('stateEnabled'), icon: enabled ? 'cross' : 'check', hint: t('hintEnabled'), run: () => { void setNode(skill, { enabled: !enabled }) } },
    { label: t('fanAuto'), key: skill.auto === true ? t('on') : t('off'), icon: 'pin', hint: t('hintDefault'), run: () => { void setNode(skill, { auto: !(skill.auto === true) }) } },
    {
      label: t('fanScope'), key: scopeLabel(skill.scope), icon: 'globe', hint: t('hintScope'),
      // 二级菜单不弹面板：在扇形外侧再开一圈
      submenu: () => [
        { label: t('scopeInherit'), icon: 'inherit', hint: t('hintScope'), run: () => { void setNode(skill, { scope: null }); showToast(t('toastScopeInherit')) } },
        { label: t('scopeAll'), icon: 'globe', hint: t('hintScope'), run: () => { void setNode(skill, { scope: 'global' }); showToast(t('toastScopeAll')) } },
        { label: t('scopeChosen'), icon: 'folder', kind: 'path', hint: t('scopePathLabel'), run: (path) => { void setNode(skill, { scope: `workspace:${path}` }); showToast(t('toastScopeWorkspace')) } },
      ],
    },
  ]
  openFan(anchor, items, t('fanCaption', { name: skill.name }))
}

// ---------------------------------------------------------------- modal
let modalState = null
function closeModal() {
  if (modalState === null) return
  const { layer, box } = modalState
  modalState = null
  if (REDUCED) { layer.hidden = true; layer.replaceChildren(); return }
  motion(box, { opacity: 0, scale: 0.97, y: 8, duration: 150, ease: 'inQuad' })
  motion(layer.querySelector('.modal-backdrop'), { opacity: 0, duration: 150, onComplete: () => { layer.hidden = true; layer.replaceChildren() } })
}
function openModal(options) {
  closeModal()
  const layer = ui.modal
  layer.hidden = false
  layer.replaceChildren()
  const body = h('div', { class: 'modal-body' }, options.fields ?? [])
  const confirm = h('button', {
    class: 'btn ' + (options.danger === true ? 'btn-danger' : 'btn-accent'), attrs: { type: 'submit' }, text: options.confirmLabel ?? t('confirm'),
  })
  const cancel = h('button', { class: 'btn', attrs: { type: 'button' }, text: t('cancel'), on: { click: closeModal } })
  const form = h('form', {
    class: 'modal', attrs: { novalidate: '' },
    on: {
      submit: (event) => {
        event.preventDefault()
        const values = {}
        for (const input of form.querySelectorAll('input, select')) values[input.name] = input.value
        const problem = options.validate === undefined ? undefined : options.validate(values)
        if (problem !== undefined) { showError(problem); return }
        closeModal()
        options.onSubmit(values)
      },
    },
  },
  h('h3', { text: options.title }),
  options.description === undefined ? null : h('p', { text: options.description }),
  body,
  h('div', { class: 'modal-actions' }, cancel, h('span', { class: 'spacer' }), confirm))
  const backdrop = h('div', { class: 'modal-backdrop', on: { click: closeModal } })
  layer.append(backdrop, form)
  modalState = { layer, box: form }
  const first = form.querySelector('input, select')
  if (first !== null) requestAnimationFrame(() => first.focus())
  if (!REDUCED) {
    motion(backdrop, { opacity: [0, 1], duration: 180 })
    motion(form, { opacity: [0, 1], scale: [0.96, 1], y: [10, 0], duration: 260, ease: 'outCubic' })
  }
}
function fieldText(name, value, placeholder) {
  return h('input', { class: 'text-input', attrs: { type: 'text', name, value: value ?? '', placeholder: placeholder ?? '', autocomplete: 'off', spellcheck: 'false' } })
}
function openNameModal(options) {
  openModal({
    title: options.title,
    description: options.description,
    fields: [fieldText('name', options.value ?? '', t('nameLabel'))],
    confirmLabel: options.confirmLabel ?? t('create'),
    validate: (values) => (values.name.trim() === '' ? t('nameLabel') : undefined),
    onSubmit: (values) => {
      if (options.id === undefined) void mutate('api/group', { action: 'create', name: values.name.trim(), parentId: options.parentId ?? null })
      else void mutate('api/group', { action: 'rename', id: options.id, name: values.name.trim() })
    },
  })
}
function openRenameModal(group) {
  openNameModal({ title: t('renameTitle'), value: group.name, id: group.id, confirmLabel: t('save') })
}
function openMoveModal(group) {
  const legal = [{ value: '', label: t('moveRoot') }]
  for (const candidate of index.byId.values()) {
    if (candidate.id === group.id) continue
    if (isDescendant(candidate.id, group.id)) continue
    legal.push({ value: candidate.id, label: `${'　'.repeat(depthOf(candidate.id))}${candidate.name}` })
  }
  openModal({
    title: t('move'),
    description: group.name,
    fields: [h('select', { class: 'select', attrs: { name: 'parentId' } }, legal.map((option) => h('option', { attrs: { value: option.value }, text: option.label })))],
    confirmLabel: t('save'),
    onSubmit: (values) => { void mutate('api/group', { action: 'move', id: group.id, parentId: values.parentId === '' ? null : values.parentId }) },
  })
}
function openDeleteModal(group) {
  openModal({
    title: t('deleteTitle', { name: group.name }),
    description: t('deleteDesc'),
    fields: [],
    danger: true,
    confirmLabel: t('deleteAction'),
    onSubmit: () => { void mutate('api/group', { action: 'delete', id: group.id }) },
  })
}
function openScopeModal(node) {
  const isSkill = node.groupId !== undefined
  const current = node.scope === 'global' ? 'global' : typeof node.scope === 'string' && node.scope.startsWith('workspace:') ? 'workspace' : ''
  const pathValue = typeof node.scope === 'string' && node.scope.startsWith('workspace:') ? node.scope.slice('workspace:'.length) : ''
  const select = h('select', { class: 'select', attrs: { name: 'mode' } },
    h('option', { attrs: { value: '' }, text: t('scopeInherit') }),
    h('option', { attrs: { value: 'global' }, text: t('scopeAll') }),
    h('option', { attrs: { value: 'workspace' }, text: t('scopeChosen') }))
  select.value = current
  const path = fieldText('path', pathValue, t('scopePathPlaceholder'))
  const pathRow = h('div', { class: 'field-row' }, path)
  const sync = () => { pathRow.hidden = select.value !== 'workspace' }
  select.addEventListener('change', sync)
  sync()
  openModal({
    title: t('scopeTitle'),
    description: t('scopeDesc'),
    fields: [select, pathRow],
    confirmLabel: t('save'),
    validate: (values) => (values.mode === 'workspace' && values.path.trim() === '' ? t('scopePathLabel') : undefined),
    onSubmit: (values) => {
      const scope = values.mode === '' ? null : values.mode === 'global' ? 'global' : `workspace:${values.path.trim()}`
      void mutate('api/set', { target: isSkill ? `skill:${node.name}` : node.id, scope })
      // 明确反馈：跟随上级解析后的结果可能和之前相同，界面不会有可见变化
      showToast(scope === null ? t('toastScopeInherit') : scope === 'global' ? t('toastScopeAll') : t('toastScopeWorkspace'))
    },
  })
}
function depthOf(id) {
  let depth = 0
  let cursor = index.byId.get(id)
  const seen = new Set()
  while (cursor !== undefined && cursor.parentId !== null && !seen.has(cursor.id)) { seen.add(cursor.id); cursor = index.byId.get(cursor.parentId); depth += 1 }
  return depth
}
function isDescendant(candidateId, ancestorId) {
  let cursor = index.byId.get(candidateId)
  const seen = new Set()
  while (cursor !== undefined && cursor.parentId !== null && !seen.has(cursor.id)) {
    seen.add(cursor.id)
    if (cursor.parentId === ancestorId) return true
    cursor = index.byId.get(cursor.parentId)
  }
  return false
}

// ---------------------------------------------------------------- add sheet (local + registry)
let registryOpen = false
let registryBusy = false
let registryCandidates = null
let addTab = 'local'
let localScan = null
let localBusy = false
let localScanAt = 0
const NOTICE_KEY = 'skills-manager:local-notice'

/** The first-run hint is remembered for a day, so switching panels is quiet. */
function localNoticeHidden(count) {
  try {
    const stored = JSON.parse(localStorage.getItem(NOTICE_KEY) ?? 'null')
    if (stored === null || typeof stored !== 'object') return false
    if (Date.now() - Number(stored.at) > 24 * 60 * 60 * 1000) return false
    return count <= Number(stored.count)
  } catch {
    return false
  }
}
function rememberLocalNotice(count) {
  try {
    localStorage.setItem(NOTICE_KEY, JSON.stringify({ count, at: Date.now() }))
  } catch {
    // Private modes may refuse storage; the hint still has a close button.
  }
}

function openAddSheet(tab = 'local') {
  registryOpen = true
  ui.registry.hidden = false
  setAddTab(tab)
  focusSheet(ui.registry)
  if (!REDUCED) {
    motion(ui.registry.querySelector('.sheet-backdrop'), { opacity: [0, 1], duration: 200 })
    motion(ui.registry.querySelector('.sheet'), { opacity: [0, 1], scale: [0.97, 1], y: [14, 0], duration: 280, ease: 'outCubic' })
  }
}
function closeRegistry() {
  if (!registryOpen) return
  registryOpen = false
  const finish = () => { ui.registry.hidden = true; releaseSheetFocus() }
  if (REDUCED) { finish(); return }
  motion(ui.registry.querySelector('.sheet'), { opacity: 0, scale: 0.98, y: 10, duration: 160, ease: 'inQuad' })
  motion(ui.registry.querySelector('.sheet-backdrop'), { opacity: 0, duration: 160, onComplete: finish })
}

// One focus owner for both sheets: remember the opener, make the page inert,
// and keep Tab inside the dialog.
const INERT_BACKGROUND = ['.app', '#add-skill', '#create-root']
let sheetOpener = null
function focusSheet(layer) {
  if (sheetOpener === null) {
    sheetOpener = document.activeElement instanceof HTMLElement ? document.activeElement : null
  }
  document.body.classList.add('sheet-open')
  for (const selector of INERT_BACKGROUND) {
    const element = document.querySelector(selector)
    if (element !== null) element.inert = true
  }
  const box = layer.querySelector('.sheet')
  if (box !== null) {
    if (box.getAttribute('tabindex') === null) box.setAttribute('tabindex', '-1')
    box.focus({ preventScroll: true })
  }
}
function releaseSheetFocus() {
  if (registryOpen || updatesOpen) return
  document.body.classList.remove('sheet-open')
  for (const selector of INERT_BACKGROUND) {
    const element = document.querySelector(selector)
    if (element !== null) element.inert = false
  }
  const opener = sheetOpener
  sheetOpener = null
  // A re-render can detach the notice CTA that opened the sheet; fall back to a
  // stable page control rather than dropping focus on <body>.
  const target = opener !== null && opener.isConnected
    ? opener
    : (document.getElementById('add-skill') ?? document.getElementById('check-updates'))
  if (target !== null) target.focus({ preventScroll: true })
}
function trapTab(event, layer) {
  const nodes = [...layer.querySelectorAll('button:not(:disabled), input:not(:disabled), select:not(:disabled), [href], [tabindex]:not([tabindex="-1"])')]
    .filter((element) => element.getClientRects().length > 0)
  if (nodes.length === 0) return
  const first = nodes[0]
  const last = nodes[nodes.length - 1]
  const active = document.activeElement
  if (active === null || !layer.contains(active)) {
    event.preventDefault()
    first.focus()
    return
  }
  if (event.shiftKey && (active === first || active === layer.querySelector('.sheet'))) {
    event.preventDefault()
    last.focus()
  } else if (!event.shiftKey && active === last) {
    event.preventDefault()
    first.focus()
  }
}
/** Keep keyboard focus inside a sheet whose clicked control was re-rendered. */
function keepSheetFocus(layer) {
  if (layer.hidden) return
  if (document.activeElement !== null && document.activeElement !== document.body) return
  const box = layer.querySelector('.sheet')
  if (box !== null) box.focus({ preventScroll: true })
}
function applyAddTab(tab) {
  addTab = tab === 'registry' ? 'registry' : 'local'
  ui.paneLocal.hidden = addTab !== 'local'
  ui.paneRegistry.hidden = addTab !== 'registry'
  for (const [button, name] of [[ui.tabLocal, 'local'], [ui.tabRegistry, 'registry']]) {
    if (button === null) continue
    const active = addTab === name
    button.classList.toggle('is-on', active)
    button.setAttribute('aria-selected', active ? 'true' : 'false')
    button.setAttribute('tabindex', active ? '0' : '-1')
    button.setAttribute('aria-controls', name === 'local' ? 'pane-local' : 'pane-registry')
  }
}
function setAddTab(tab) {
  applyAddTab(tab)
  renderAddSheet()
  if (addTab === 'registry') ui.registryRef.focus()
  else if (!localBusy && (localScan === null || Date.now() - localScanAt > 15000)) void refreshLocalScan()
}
function renderAddSheet() {
  ui.registryHeading.textContent = t('addSkillHeading')
  ui.registryHint.textContent = addTab === 'local' ? t('localHint') : t('registryHint')
  ui.tabLocal.textContent = t('addTabLocal')
  ui.tabRegistry.textContent = t('addTabRegistry')
  ui.registryRef.placeholder = t('registryRefPlaceholder')
  ui.registryScan.textContent = t('registryScan')
  ui.registryPopular.textContent = t('registryPopular')
  ui.tabLocal.setAttribute('aria-controls', 'pane-local')
  ui.tabRegistry.setAttribute('aria-controls', 'pane-registry')
  ui.paneLocal.setAttribute('aria-labelledby', 'tab-local')
  ui.paneRegistry.setAttribute('aria-labelledby', 'tab-registry')
  applyAddTab(addTab)
  renderRegistryRows()
  renderLocalScan()
  keepSheetFocus(ui.registry)
}

// ------------------------------------------------ local agent directories
function setLocalStatus(text, kind) {
  ui.localStatus.textContent = String(text ?? '')
  ui.localStatus.dataset.kind = kind ?? ''
}
function localSummaryText(scan = localScan) {
  const available = (scan?.sources ?? []).filter((source) => source.available && source.count > 0)
  const skills = scan?.skills ?? []
  return t('localFound', {
    sources: available.length,
    skills: skills.length,
    importable: skills.filter((skill) => skill.existing === null || skill.existing === undefined).length,
  })
}
function importableLocalCount() {
  return (localScan?.skills ?? []).filter((skill) => skill.existing === null || skill.existing === undefined).length
}
async function refreshLocalScan(force = false, silent = false) {
  if (localBusy) return true
  if (!force && localScan !== null && Date.now() - localScanAt < 15000) { renderLocalScan(); return true }
  localBusy = true
  if (!silent) setLocalStatus(t('localScanning'), 'busy')
  renderLocalScan()
  let ok = true
  try {
    const data = await request('api/local/scan')
    localScan = data
    localScanAt = Date.now()
    const available = new Set((data.skills ?? [])
      .filter((skill) => skill.existing === null || skill.existing === undefined)
      .map((skill) => `${skill.sourceId}:${skill.slug}`))
    for (const key of [...localPicked]) if (!available.has(key)) localPicked.delete(key)
    if (!silent) {
      const problems = Array.isArray(data.problems) ? data.problems.length : 0
      const suffix = problems > 0 ? ` ${t('localProblems', { n: problems })}` : ''
      setLocalStatus(localSummaryText(data) + suffix, 'ok')
    }
  } catch (error) {
    ok = false
    setLocalStatus(messageOf(error), 'error')
  } finally {
    localBusy = false
    renderLocalScan()
    renderNotice()
  }
  return ok
}
function localSourceChips() {
  const available = (localScan?.sources ?? []).filter((source) => source.available && source.count > 0)
  if (available.length === 0) return []
  return [
    h('span', { class: 'local-source-title', text: t('localDetected') }),
    ...available.map((source) => h('span', {
      class: 'local-source-chip', attrs: { title: source.dir },
      text: `${source.label} · ${source.count}`,
    })),
  ]
}
const localPicked = new Set()
function localRescanButton() {
  return h('button', {
    class: 'btn btn-small', text: t('localRescan'), attrs: { type: 'button', disabled: localBusy ? '' : undefined },
    on: { click: () => { void refreshLocalScan(true) } },
  })
}
function selectedLocalPicks() {
  return (localScan?.skills ?? [])
    .filter((skill) => (skill.existing === null || skill.existing === undefined) && localPicked.has(`${skill.sourceId}:${skill.slug}`))
    .map((skill) => ({ source: skill.sourceId, slug: skill.slug }))
}
function updateLocalImportSelection() {
  const button = ui.localActions.querySelector('[data-import-selected]')
  if (button === null) return
  const count = selectedLocalPicks().length
  button.textContent = count > 0 ? `${t('localImportSelected')} (${count})` : t('localImportSelected')
  button.disabled = localBusy || count === 0
}
function renderLocalScan() {
  if (ui.localSources === null || ui.localResults === null) return
  ui.localSources.replaceChildren(...localSourceChips())
  ui.localResults.replaceChildren()
  ui.localActions.replaceChildren()
  ui.localNote.textContent = t('localNote', { path: state?.paths?.managed ?? '' })
  if (localScan === null) {
    ui.localActions.append(localRescanButton())
    keepSheetFocus(ui.registry)
    return
  }
  const skills = localScan.skills ?? []
  if (skills.length === 0) {
    ui.localResults.append(h('p', { class: 'empty-desc', text: t('localNone') }))
    ui.localActions.append(localRescanButton())
    keepSheetFocus(ui.registry)
    return
  }
  ui.localResults.append(h('div', { class: 'registry-row registry-row-head' },
    h('span', { class: 'registry-check' }),
    h('span', { class: 'registry-name', text: t('registryName') }),
    h('span', { class: 'registry-source', text: t('registrySource') }),
    h('span', { class: 'registry-desc', text: t('registryDescription') }),
    h('span', { class: 'registry-action' })))
  const isImportable = (skill) => skill.existing === null || skill.existing === undefined
  const sorted = [...skills].sort((left, right) => {
    const leftExisting = isImportable(left) ? 0 : 1
    const rightExisting = isImportable(right) ? 0 : 1
    return leftExisting - rightExisting || String(left.name).localeCompare(String(right.name))
  })
  const importable = sorted.filter(isImportable)
  const existingSkills = sorted.filter((skill) => !isImportable(skill))
  let importableHeader = false
  let existingHeader = false
  for (const skill of sorted) {
    const existing = !isImportable(skill)
    const key = `${skill.sourceId}:${skill.slug}`
    if (!existing && !importableHeader) {
      ui.localResults.append(h('div', { class: 'local-section', text: t('localSectionImportable', { n: importable.length }) }))
      importableHeader = true
    }
    if (existing && !existingHeader) {
      ui.localResults.append(h('div', { class: 'local-section', text: t('localSectionExisting', { n: existingSkills.length }) }))
      existingHeader = true
    }
    const checkbox = h('input', {
      attrs: { type: 'checkbox', 'aria-label': skill.name, disabled: existing || localBusy ? '' : undefined },
      dataset: { key },
      on: {
        change: (event) => {
          if (event.currentTarget.checked) localPicked.add(key)
          else localPicked.delete(key)
          updateLocalImportSelection()
        },
      },
    })
    checkbox.checked = !existing && localPicked.has(key)
    const sourceText = skill.alsoIn !== undefined && skill.alsoIn.length > 0
      ? `${skill.label} · ${t('localAlso', { names: skill.alsoIn.join(', ') })}`
      : skill.label
    const action = existing
      ? h('span', { class: 'status-chip is-muted', text: skill.existing === 'imported' ? t('localImportedBadge') : t('localExisting') })
      : h('button', {
        class: 'btn btn-small', text: t('localImport'), attrs: { type: 'button', disabled: localBusy ? '' : undefined },
        on: { click: () => { void importLocalPicks([{ source: skill.sourceId, slug: skill.slug }]) } },
      })
    ui.localResults.append(h('div', { class: 'registry-row' },
      h('span', { class: 'registry-check' }, checkbox),
      h('span', { class: 'registry-name mono', attrs: { title: skill.name }, text: skill.name }),
      h('span', { class: 'registry-source mono', attrs: { title: skill.path }, text: sourceText }),
      h('span', { class: 'registry-desc', attrs: { title: skill.description ?? '' }, text: skill.description ?? '' }),
      h('span', { class: 'registry-action' }, action)))
  }
  const selectedButton = h('button', {
    class: 'btn btn-small', attrs: { type: 'button' }, text: t('localImportSelected'),
    dataset: { importSelected: '1' },
    on: { click: () => { void importSelectedLocal() } },
  })
  const allButton = h('button', {
    class: 'btn btn-small btn-accent', text: t('localImportAll'),
    attrs: { type: 'button', disabled: localBusy || importable.length === 0 ? '' : undefined },
    on: { click: () => { void importLocalPicks(importable.map((skill) => ({ source: skill.sourceId, slug: skill.slug }))) } },
  })
  ui.localActions.append(localRescanButton(), selectedButton, allButton)
  updateLocalImportSelection()
  keepSheetFocus(ui.registry)
}
async function importSelectedLocal() {
  const picks = selectedLocalPicks()
  if (picks.length === 0) { setLocalStatus(t('localNothingSelected'), 'warn'); return }
  await importLocalPicks(picks)
}
async function importLocalPicks(picks) {
  if (localBusy || picks.length === 0) return
  localBusy = true
  setLocalStatus(t('localImporting'), 'busy')
  renderLocalScan()
  let message = ''
  let kind = 'ok'
  try {
    const data = await request('api/local/import', { picks })
    if (data.state) {
      // Open the import group so the new cards are visible right away.
      const group = (data.state.groups ?? []).find((entry) => entry.name === '本机导入')
      if (group !== undefined) openGroups.add(group.id)
      applyState(data.state)
    }
    const imported = Array.isArray(data.imported) ? data.imported.length : 0
    const skipped = Array.isArray(data.skipped) ? data.skipped : []
    message = t('localImported', { n: imported })
    if (skipped.length > 0) {
      kind = 'warn'
      const why = skipped.slice(0, 2).map((entry) => `${entry.name ?? entry.slug}: ${entry.error ?? ''}`.trim()).join('; ')
      message += ` ${t('localSkipped', { n: skipped.length, why })}`
    }
    for (const pick of picks) localPicked.delete(`${pick.source}:${pick.slug}`)
    showToast(message)
    localScan = null
    localScanAt = 0
  } catch (error) {
    kind = 'error'
    message = messageOf(error)
  } finally {
    localBusy = false
  }
  const rescanned = await refreshLocalScan(true, true)
  setLocalStatus(rescanned ? message : `${message} ${t('localScanFailed')}`, rescanned ? kind : 'warn')
  renderLocalScan()
  renderNotice()
}
function renderNotice() {
  if (ui.notice === null || ui.notice === undefined) return
  const count = importableLocalCount()
  if (count === 0 || localNoticeHidden(count)) { ui.notice.replaceChildren(); return }
  ui.notice.replaceChildren(h('div', { class: 'notice' },
    h('span', { class: 'notice-text', text: t('noticeLocal', { n: count }) }),
    h('button', {
      class: 'btn btn-small btn-accent', attrs: { type: 'button' }, text: t('noticeReview'),
      on: { click: () => openAddSheet('local') },
    }),
    h('button', {
      class: 'banner-x', attrs: { type: 'button', 'aria-label': t('dismiss'), title: t('dismiss') }, text: '×',
      on: { click: () => { rememberLocalNotice(count); renderNotice() } },
    })))
}

// ------------------------------------------------ skills.sh / GitHub
function setRegistryStatus(text, kind) {
  ui.registryStatus.textContent = String(text ?? '')
  ui.registryStatus.dataset.kind = kind ?? ''
}
function registryEntryRow(options) {
  const box = options.checkbox === true
    ? h('input', { attrs: { type: 'checkbox', 'aria-label': options.slug }, dataset: { slug: options.slug } })
    : h('span', { attrs: { 'aria-hidden': 'true' } })
  if (box.tagName === 'INPUT') box.checked = true
  return h('div', { class: 'registry-row' },
    h('span', { class: 'registry-check' }, box),
    h('span', { class: 'registry-name mono', attrs: { title: options.name }, text: options.name }),
    h('span', { class: 'registry-source mono', attrs: { title: options.source }, text: options.source }),
    h('span', { class: 'registry-desc', attrs: { title: options.description ?? '' }, text: options.description ?? '' }),
    h('span', { class: 'registry-action' }, options.button))
}
function renderRegistryRows() {
  ui.registryResults.replaceChildren()
  ui.registryActions.replaceChildren()
  if (registryCandidates === null) return
  const { skills } = registryCandidates
  if (skills.length === 0) { ui.registryResults.append(h('p', { class: 'empty-desc', text: t('registryEmpty') })); return }
  ui.registryResults.append(h('div', { class: 'registry-row registry-row-head' },
    h('span', { class: 'registry-check' }),
    h('span', { class: 'registry-name', text: t('registryName') }),
    h('span', { class: 'registry-source', text: t('registrySource') }),
    h('span', { class: 'registry-desc', text: t('registryDescription') }),
    h('span', { class: 'registry-action' })))
  for (const skill of skills) {
    ui.registryResults.append(registryEntryRow({
      checkbox: true, slug: skill.slug, name: skill.name ?? skill.slug, source: skill.ref ?? skill.source ?? '', description: skill.description ?? '',
      button: h('button', { class: 'btn btn-small', attrs: { type: 'button' }, text: t('registryInstall'), on: { click: () => { void installRegistrySkills([{ ref: skill.ref ?? skill.source, slug: skill.slug }]) } } }),
    }))
  }
  ui.registryActions.append(
    h('button', { class: 'btn btn-small', attrs: { type: 'button' }, text: t('registryInstallSelected'), on: { click: () => { void installSelectedRegistrySkills() } } }),
    h('button', { class: 'btn btn-small', attrs: { type: 'button' }, text: t('registryInstallAll'), on: { click: () => { void installRegistrySkills(skills.map((skill) => ({ ref: skill.ref ?? skill.source, slug: skill.slug }))) } } }))
}
function selectedRegistryRows() {
  if (registryCandidates === null) return []
  const slugs = new Set([...ui.registryResults.querySelectorAll('input[type=checkbox]')].filter((box) => box.checked).map((box) => box.dataset.slug))
  return registryCandidates.skills.filter((skill) => slugs.has(skill.slug)).map((skill) => ({ ref: skill.ref ?? skill.source, slug: skill.slug }))
}
async function installSelectedRegistrySkills() {
  const picks = selectedRegistryRows()
  if (picks.length === 0) { setRegistryStatus(t('registryNothingSelected'), 'warn'); return }
  await installRegistrySkills(picks)
}
async function installRegistrySkills(picks) {
  if (registryBusy || picks.length === 0) return
  registryBusy = true
  setRegistryStatus(t('registryInstalling'), 'busy')
  try {
    const groups = new Map()
    for (const pick of picks) { const list = groups.get(pick.ref) ?? []; list.push(pick.slug); groups.set(pick.ref, list) }
    let installed = 0
    const skipped = []
    let lastState = null
    for (const [ref, slugs] of groups) {
      const data = await request('api/registry/install', { ref, slugs })
      installed += Array.isArray(data.installed) ? data.installed.length : 0
      if (Array.isArray(data.skipped)) skipped.push(...data.skipped)
      if (data.state) lastState = data.state
    }
    if (lastState) applyState(lastState)
    let message = t('registryInstalledDone', { n: installed })
    if (skipped.length > 0) {
      message += ` ${t('localSkipped', { n: skipped.length, why: skipped.slice(0, 3).map((entry) => entry.name ?? entry.slug).join(', ') })}`
    }
    setRegistryStatus(message, skipped.length > 0 ? 'warn' : 'ok')
    // The new skills are now "already present" in a local scan.
    localScan = null
    localScanAt = 0
    renderAddSheet()
  } catch (error) {
    setRegistryStatus(messageOf(error), 'error')
  } finally {
    registryBusy = false
  }
}
async function registryScan() {
  const ref = ui.registryRef.value.trim()
  if (ref === '') { setRegistryStatus(t('registryRefPlaceholder'), 'warn'); return }
  if (registryBusy) return
  registryBusy = true
  setRegistryStatus(t('registryScanning'), 'busy')
  try {
    const data = await request(`api/registry/scan?ref=${encodeURIComponent(ref)}`)
    registryCandidates = { source: data.source, skills: (data.skills ?? []).map((skill) => ({ ...skill, ref: data.source })) }
    const skipped = data.skipped ?? []
    setRegistryStatus(t('registryFound', {
      source: data.source, n: registryCandidates.skills.length,
      skipped: skipped.length === 0 ? '' : t('registrySkippedSuffix', { n: skipped.length, why: skipped.map((item) => item.slug).join(', ') }),
    }), 'ok')
    renderRegistryRows()
  } catch (error) {
    registryCandidates = null
    renderRegistryRows()
    setRegistryStatus(messageOf(error), 'error')
  } finally { registryBusy = false }
}
async function registryPopular() {
  if (registryBusy) return
  registryBusy = true
  setRegistryStatus(t('registryScanning'), 'busy')
  try {
    const data = await request('api/registry/popular')
    registryCandidates = { source: 'skills.sh', skills: (data.skills ?? []).map((item) => ({ slug: item.slug, name: item.slug, description: '', ref: item.source })) }
    setRegistryStatus(data.warning ? data.warning : t('registryFound', { source: 'skills.sh', n: registryCandidates.skills.length, skipped: '' }), data.warning ? 'error' : 'ok')
    renderRegistryRows()
  } catch (error) { setRegistryStatus(messageOf(error), 'error') } finally { registryBusy = false }
}

// ---------------------------------------------------------------- updates sheet
let updatesOpen = false
let updatesBusy = false
let updateRemovePending = null

const UPDATE_LABEL = {
  current: 'updatesCurrent',
  update: 'updatesUpdate',
  missing: 'updatesMissing',
  gone: 'updatesGone',
  error: 'updatesError',
  unknown: 'updatesIdle',
}
function updatableCount() {
  const counts = state?.updates?.counts
  return Number.isFinite(counts?.updatable) ? counts.updatable : 0
}
function importedEntries() {
  return Array.isArray(state?.registry?.skills) ? state.registry.skills : []
}
function updateStatusOf(entry) {
  return entry?.update?.status ?? 'unknown'
}
function sourceLabelOf(entry) {
  if (entry?.origin?.kind === 'local') {
    const agent = typeof entry.origin.agent === 'string' && entry.origin.agent !== '' ? entry.origin.agent : (entry.origin.sourceId ?? '')
    return `${t('localOrigin')} · ${agent}`
  }
  return entry?.source ?? ''
}
function openUpdates() {
  updatesOpen = true
  updateRemovePending = null
  ui.updates.hidden = false
  renderUpdatesSheet()
  focusSheet(ui.updates)
  if (!REDUCED) {
    motion(ui.updates.querySelector('.sheet-backdrop'), { opacity: [0, 1], duration: 200 })
    motion(ui.updates.querySelector('.sheet'), { opacity: [0, 1], scale: [0.97, 1], y: [14, 0], duration: 280, ease: 'outCubic' })
  }
  if ((state?.updates?.checkedAt ?? null) === null && importedEntries().length > 0 && !updatesBusy) void checkForUpdates()
}
function closeUpdates() {
  if (!updatesOpen) return
  updatesOpen = false
  updateRemovePending = null
  const finish = () => { ui.updates.hidden = true; releaseSheetFocus() }
  if (REDUCED) { finish(); return }
  motion(ui.updates.querySelector('.sheet'), { opacity: 0, scale: 0.98, y: 10, duration: 160, ease: 'inQuad' })
  motion(ui.updates.querySelector('.sheet-backdrop'), { opacity: 0, duration: 160, onComplete: finish })
}
function setUpdatesStatus(text, kind) {
  ui.updatesStatus.textContent = String(text ?? '')
  ui.updatesStatus.dataset.kind = kind ?? ''
}
function lastCheckedText() {
  const checkedAt = state?.updates?.checkedAt
  if (typeof checkedAt !== 'string' || checkedAt === '') return t('updatesNever')
  return t('updatesLastChecked', { time: new Date(checkedAt).toLocaleString() })
}
function updateActionButton(entry, label) {
  return h('button', {
    class: 'btn btn-small', attrs: { type: 'button', disabled: updatesBusy ? '' : undefined }, text: label,
    on: { click: () => { void applyUpdatePicks([entry.slug]) } },
  })
}
function renderUpdatesSheet() {
  ui.updatesHeading.textContent = t('updatesHeading')
  ui.updatesHint.textContent = t('updatesHint')
  ui.updatesStatus.textContent = updatesBusy ? t('updatesChecking') : lastCheckedText()
  ui.updatesStatus.dataset.kind = updatesBusy ? 'busy' : ''
  ui.updatesActions.replaceChildren()
  ui.updatesResults.replaceChildren()
  ui.updatesNote.textContent = t('updatesNote', { path: state?.paths?.backups ?? '' })
  const entries = importedEntries()
  const count = updatableCount()
  const entriesWithUpdates = entries.filter((entry) => updateStatusOf(entry) === 'update')
  ui.updatesActions.append(
    h('button', {
      class: 'btn btn-small', attrs: { type: 'button', disabled: updatesBusy ? '' : undefined }, text: t('checkUpdates'),
      on: { click: () => { void checkForUpdates() } },
    }),
    h('button', {
      class: 'btn btn-small btn-accent', text: t('updateAll', { n: count }),
      attrs: { type: 'button', disabled: updatesBusy || count === 0 ? '' : undefined },
      on: { click: () => { void applyUpdatePicks(entriesWithUpdates.map((entry) => entry.slug)) } },
    }))
  if (entries.length === 0) {
    ui.updatesResults.append(h('p', { class: 'empty-desc', text: t('updatesNone') }))
    keepSheetFocus(ui.updates)
    return
  }
  ui.updatesResults.append(h('div', { class: 'registry-row registry-row-head update-row' },
    h('span', { class: 'registry-check' }),
    h('span', { class: 'registry-name', text: t('registryName') }),
    h('span', { class: 'registry-source', text: t('registrySource') }),
    h('span', { class: 'update-status', text: t('updatesColumnStatus') }),
    h('span', { class: 'registry-desc', text: t('registryDescription') }),
    h('span', { class: 'update-actions' })))
  for (const entry of entries) {
    const status = updateStatusOf(entry)
    const pending = updateRemovePending === entry.slug
    const chip = h('span', {
      class: `status-chip is-${status}`,
      attrs: { title: entry.update?.error ?? '' },
      text: t(UPDATE_LABEL[status] ?? UPDATE_LABEL.unknown),
    })
    ui.updatesResults.append(h('div', { class: 'registry-row update-row' },
      h('span', { class: 'registry-check' }),
      h('span', { class: 'registry-name mono', attrs: { title: entry.name }, text: entry.name }),
      h('span', {
        class: 'registry-source mono',
        attrs: { title: entry.origin?.kind === 'local' ? entry.origin.path : (entry.source ?? '') },
        text: sourceLabelOf(entry),
      }),
      h('span', { class: 'update-status' }, chip),
      h('span', { class: 'registry-desc', attrs: { title: entry.description ?? '' }, text: entry.description ?? '' }),
      h('span', { class: 'update-actions' },
        status === 'update' ? updateActionButton(entry, t('updateOne')) : null,
        h('button', {
          class: 'btn btn-small' + (pending ? ' btn-danger' : ''), attrs: { type: 'button', disabled: updatesBusy ? '' : undefined },
          text: pending ? t('registryRemoveConfirm') : t('registryRemove'),
          on: { click: () => { void removeImportedSkill(entry.slug, pending) } },
        }))))
  }
  keepSheetFocus(ui.updates)
}
async function checkForUpdates() {
  if (updatesBusy) return
  updatesBusy = true
  renderCheckUpdates()
  if (updatesOpen) renderUpdatesSheet()
  let message = ''
  let kind = 'ok'
  try {
    const data = await request('api/updates/check', {})
    if (data.state) applyState(data.state)
    message = t('updatesChecked', { n: data.counts?.updatable ?? 0 })
    if ((data.counts?.error ?? 0) > 0) {
      kind = 'warn'
      message += ` ${t('updatesFailedCount', { n: data.counts.error })}`
    }
  } catch (error) {
    kind = 'error'
    message = messageOf(error)
  } finally {
    updatesBusy = false
  }
  renderCheckUpdates()
  if (updatesOpen) {
    renderUpdatesSheet()
    setUpdatesStatus(message, kind)
  }
}
async function applyUpdatePicks(slugs) {
  if (updatesBusy || slugs.length === 0) return
  updatesBusy = true
  renderCheckUpdates()
  if (updatesOpen) renderUpdatesSheet()
  if (updatesOpen) setUpdatesStatus(t('updating'), 'busy')
  let message = ''
  let kind = 'ok'
  try {
    const data = await request('api/updates/apply', { slugs })
    if (data.state) applyState(data.state)
    const updated = Array.isArray(data.updated) ? data.updated.length : 0
    const failed = Array.isArray(data.failed) ? data.failed : []
    message = t('updated', { n: updated })
    if (failed.length > 0) {
      kind = 'warn'
      const why = failed.slice(0, 2).map((entry) => `${entry.slug}: ${entry.error ?? ''}`.trim()).join('; ')
      message += ` ${t('updateFailed', { n: failed.length, why })}`
    }
    showToast(message)
    localScan = null
    localScanAt = 0
  } catch (error) {
    kind = 'error'
    message = messageOf(error)
  } finally {
    updatesBusy = false
  }
  renderCheckUpdates()
  if (updatesOpen) {
    renderUpdatesSheet()
    setUpdatesStatus(message, kind)
  }
  await refreshLocalScan(true, true)
}
async function removeImportedSkill(slug, confirmed) {
  if (!confirmed) { updateRemovePending = slug; if (updatesOpen) renderUpdatesSheet(); return }
  if (updatesBusy) return
  updatesBusy = true
  if (updatesOpen) {
    renderUpdatesSheet()
    setUpdatesStatus(t('removing'), 'busy')
  }
  try {
    const data = await request('api/registry/remove', { slug })
    if (data.state) applyState(data.state)
    updateRemovePending = null
    showToast(t('updatesRemoved', { name: slug }))
    localScan = null
    localScanAt = 0
  } catch (error) {
    if (updatesOpen) setUpdatesStatus(messageOf(error), 'error')
  } finally {
    updatesBusy = false
  }
  renderCheckUpdates()
  if (updatesOpen) renderUpdatesSheet()
  await refreshLocalScan(true, true)
}

// ---------------------------------------------------------------- boot
async function load() {
  if (busy) return
  busy = true
  ui.board.replaceChildren(h('div', { class: 'empty-card' }, h('p', { class: 'empty-desc', text: t('loading') })))
  try {
    const data = await request(apiPath('api/state'))
    applyState(data.state ?? data)
    // The local scan is a hint, not part of the manager state: a slow or broken
    // other-agent directory must never delay the board itself.
    void (async () => {
      try {
        const scanned = await request('api/local/scan')
        if (scanned !== null && scanned.ok === true) {
          localScan = scanned
          localScanAt = Date.now()
          const problems = Array.isArray(scanned.problems) ? scanned.problems.length : 0
          const suffix = problems > 0 ? ` ${t('localProblems', { n: problems })}` : ''
          setLocalStatus(localSummaryText(scanned) + suffix, 'ok')
          renderLocalScan()
          renderNotice()
        }
      } catch {
        // The add sheet reports the failure when the user opens it.
      }
    })()
  } catch (error) {
    loadError = true
    ui.board.replaceChildren(h('div', { class: 'empty-card' },
      h('h3', { class: 'empty-title', text: t('loadFailed') }),
      h('p', { class: 'empty-desc', text: t('loadFailedDesc') }),
      h('button', { class: 'btn btn-accent', attrs: { type: 'button' }, text: t('retry'), on: { click: () => { void load() } } })))
    showError(messageOf(error))
  } finally { busy = false }
}

// ── 卡片悬停的轻微跟随（独立 rotate/translate 属性，不与动画的 transform 冲突）──
let tiltedCard = null
function clearCardTilt() {
  if (tiltedCard === null) return
  tiltedCard.style.rotate = ''
  tiltedCard.style.translate = ''
  tiltedCard = null
}
ui.board.addEventListener('pointermove', (event) => {
  if (REDUCED) return
  if (!(event.target instanceof Element)) { clearCardTilt(); return }
  const card = event.target.closest('.cell, .card')
  // 指针不在任何卡片上（例如落在展开区域的空白/标题行）时收回上一张的倾斜
  if (card === null || !ui.board.contains(card)) { clearCardTilt(); return }
  // 展开的容器不是"可悬浮卡片"：它包含子级，倾斜会带着整块区域一起动
  if (card.classList.contains('is-open') || card.dataset.animating === '1') { clearCardTilt(); return }
  if (tiltedCard !== null && tiltedCard !== card) clearCardTilt()
  const rect = card.getBoundingClientRect()
  if (rect.width === 0 || rect.height === 0) return
  const dx = (event.clientX - rect.left) / rect.width - 0.5
  const dy = (event.clientY - rect.top) / rect.height - 0.5
  card.style.rotate = `${(dx * 2.4).toFixed(2)}deg`
  card.style.translate = `${(dx * 3).toFixed(2)}px ${(dy * 2).toFixed(2)}px`
  tiltedCard = card
})
ui.board.addEventListener('pointerleave', clearCardTilt)

// Dropping on empty board space means top level (groups) / ungrouped (skills).
ui.board.addEventListener('dragover', (event) => {
  if (dragging === null) return
  if (event.target instanceof Element && event.target.closest('.cell') !== null) return
  event.preventDefault()
  if (event.dataTransfer !== null && event.dataTransfer !== undefined) event.dataTransfer.dropEffect = 'move'
  ui.board.classList.add('is-drop-root')
})
ui.board.addEventListener('dragleave', (event) => {
  if (event.target === ui.board) ui.board.classList.remove('is-drop-root')
})
ui.board.addEventListener('drop', (event) => {
  if (dragging === null) return
  if (event.target instanceof Element && event.target.closest('.cell') !== null) return
  event.preventDefault()
  const item = dragging
  endDrag()
  ui.board.classList.remove('is-drop-root')
  if (item !== null) void applyMove(item, null)
})
ui.addSkill.addEventListener('click', () => openAddSheet('local'))
ui.createRoot.addEventListener('click', () => openNameModal({ title: t('newGroup') }))
ui.collapseAll.addEventListener('click', collapseEverything)
// One click: download the plugin zip the recipient can unzip and add locally.
ui.exportPlugin.addEventListener('click', () => {
  showToast(t('exportStarted'))
  const target = document.createElement('a')
  target.href = apiPath('api/export')
  target.download = ''
  document.body.append(target)
  target.click()
  target.remove()
})
ui.checkUpdates.addEventListener('click', openUpdates)
ui.registryClose.addEventListener('click', closeRegistry)
ui.tabLocal.addEventListener('click', () => setAddTab('local'))
ui.tabRegistry.addEventListener('click', () => setAddTab('registry'))
ui.addTabs.addEventListener('keydown', (event) => {
  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
  event.preventDefault()
  const next = addTab === 'local' ? 'registry' : 'local'
  setAddTab(next)
  ;(next === 'local' ? ui.tabLocal : ui.tabRegistry).focus()
})
ui.registryForm.addEventListener('submit', (event) => { event.preventDefault(); void registryScan() })
ui.registryPopular.addEventListener('click', () => { void registryPopular() })
// Close only on the backdrop itself. A row action re-renders the sheet and the
// clicked control is detached before the click bubbles to this layer.
ui.registry.querySelector('.sheet-backdrop').addEventListener('click', closeRegistry)
ui.updatesClose.addEventListener('click', closeUpdates)
ui.updates.querySelector('.sheet-backdrop').addEventListener('click', closeUpdates)
document.addEventListener('keydown', (event) => {
  if (event.key === 'Tab') {
    const layer = updatesOpen ? ui.updates : registryOpen ? ui.registry : null
    if (layer !== null) trapTab(event, layer)
    return
  }
  if (event.key !== 'Escape') return
  if (modalState !== null) { closeModal(); return }
  if (selectMode) { setSelectMode(false); return }
  if (fanState !== null) {
    if (typeof fanState.closeSub === 'function' && fanState.closeSub()) return
    closeFan()
    return
  }
  if (updatesOpen) { closeUpdates(); return }
  if (registryOpen) closeRegistry()
})
window.addEventListener('message', (event) => {
  const data = event.data
  if (!data || data.type !== 'dsh-theme') return
  const root = document.documentElement
  if (data.scheme === 'light' || data.scheme === 'dark') root.dataset.theme = data.scheme
  const tokens = data.tokens
  if (!tokens || typeof tokens !== 'object') return
  for (const [key, value] of Object.entries(tokens)) {
    if (typeof value === 'string' && value.trim() !== '') root.style.setProperty(key.startsWith('--') ? key : `--${key}`, value.trim())
  }
})

void load()
