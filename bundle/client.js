// Skills 管理 · DeepSeek Harness 插件：浏览器半边
//
// 1. 侧栏「Skills 管理」入口 → 主区域是管理页面（/skills-manager/，iframe）
// 2. 管理页面拿不到设计变量，这里把当前配色和 token 通过 postMessage 送进去
// 3. 输入框左下角（权限条右边）的「技能」选择器，菜单挂在 composer 的浮动层
//    锚点上——和 `/` 命令菜单同一个锚点，因此宽度就是输入卡片的宽度。
window.__ModuleLoader__.load({
  id: '@hatsunemiku030/dsh-skills-manager',
  factory: (require) => {
    var module = { exports: {} }
    var exports = module.exports
    Object.defineProperty(exports, Symbol.toStringTag, { value: 'Module' })

    const React = require('react')
    const h = React.createElement

    // Bump on every picker change: a stale cached client bundle is otherwise
    // indistinguishable from a code bug.
    const PICKER_BUILD = '2026-12-15.1'
    const PANEL = 'skills-manager'
    const BASE = '/skills-manager'
    const SRC = '/skills-manager/'
    const TOKENS = [
      '--dsw-alias-bg-base', '--dsw-alias-bg-layer-1', '--dsw-alias-bg-layer-2', '--dsw-alias-bg-overlay',
      '--dsw-alias-border-l1', '--dsw-alias-border-l2', '--dsw-alias-brand-primary',
      '--dsw-alias-label-primary', '--dsw-alias-label-secondary', '--dsw-alias-label-tertiary',
      '--dsw-alias-state-success-primary', '--dsw-alias-state-warn-primary',
      '--dsw-alias-state-error-primary', '--dsw-alias-state-idle-primary',
      '--dsw-specific-sidebar-fill',
    ]

    const TEXT = {
      zh: {
        nav: 'Skills 管理', picker: '技能', title: '本对话生效的技能',
        auto: '默认选择', custom: '自定义', reset: '恢复默认',
        loading: '正在读取…', failed: '读取失败', retry: '重试', empty: '还没有可管理的技能。',
        search: '搜索技能…', noMatch: '没有匹配的技能', picked: '已选 {n} / 共 {m}',
        collapse: '收起分组', expand: '展开分组',
        offChip: '停用',
        blocked: '这个技能所在的分组被设为停用，先在「Skills 管理」里重新启用它',
        blockedGroup: '这个分组在「Skills 管理」里被设为停用；重新启用后它才会重新出现在这里',
    selectGroup: '选择整组',
        usageLabel: '本对话使用的技能',
      },
      en: {
        nav: 'Skills', picker: 'Skills', title: 'Skills active in this conversation',
        auto: 'default', custom: 'custom', reset: 'Reset to default',
        loading: 'Loading…', failed: 'Could not load', retry: 'Retry', empty: 'No manageable skills yet.',
        search: 'Search skills…', noMatch: 'No matching skill', picked: '{n} of {m} selected',
        collapse: 'Collapse group', expand: 'Expand group',
        offChip: 'Off',
        blocked: 'This skill sits in a disabled group; enable it in Skills 管理 first',
        blockedGroup: 'This group is switched off in Skills 管理; turn it back on for it to appear here again',
    selectGroup: 'Select group',
        usageLabel: 'Skills used',
      },
    }
    const LANG = typeof navigator !== 'undefined' && /^zh/i.test(navigator.language) ? 'zh' : 'en'

    function t(key, vars) {
      let value = TEXT[LANG][key] ?? TEXT.zh[key] ?? key
      if (vars) for (const [name, replacement] of Object.entries(vars)) value = value.split(`{${name}}`).join(String(replacement))
      return value
    }

    // 侧栏图标：三节点小层级树
    function TreeIcon(props) {
      const size = (props && props.size) || 18
      return h('svg', { width: size, height: size, viewBox: '0 0 24 24', 'aria-hidden': 'true' },
        h('path', { d: 'M12 5.4v5.2M6.4 15.2v-2.3h11.2v2.3', stroke: 'currentColor', strokeWidth: 1.6, fill: 'none', strokeLinecap: 'round', strokeLinejoin: 'round' }),
        h('circle', { cx: 12, cy: 3.9, r: 1.9, fill: 'currentColor' }),
        h('circle', { cx: 6.4, cy: 17.2, r: 1.9, fill: 'currentColor', opacity: 0.75 }),
        h('circle', { cx: 17.6, cy: 17.2, r: 1.9, fill: 'currentColor', opacity: 0.75 }))
    }

    // ── 主题取值 ───────────────────────────────────────────────────────────
    // 直接从 document 上读 DSH 当前的 alias token；读不到就退回输入卡片的
    // 计算样式。菜单表面永远是"和输入卡片同一块玻璃"，切亮/暗立刻跟随，也
    // 不依赖某个 token 名是否恰好注入到当前作用域。
    const uiTheme = { scheme: 'dark', bg: null, fg: null, fg2: null, fg3: null, border: null, hover: null, brand: null }

    /**
     * 每次都实测一次主题：优先读输入卡片的计算样式（DSH 一定给它上过色），
     * 再退回根节点。不能缓存——用户随时可能切亮/暗，缓存会把第一次的值冻住。
     */
    function readTheme() {
      if (typeof document === 'undefined') return uiTheme
      const card = document.querySelector('[data-composer-card]')
      const cardStyle = card === null ? null : getComputedStyle(card)
      const bodyStyle = document.body === null ? null : getComputedStyle(document.body)
      const rootStyle = getComputedStyle(document.documentElement)
      // DSH 0.3 declares the --dsw-alias-* tokens on <body>, so a card's computed
      // style inherits them while <html> does not. Read the card first, then the
      // body that actually carries the palette, then the root as a fallback.
      const sources = [cardStyle, bodyStyle, rootStyle].filter((source) => source !== null)
      const readFrom = (name) => {
        for (const source of sources) {
          const value = source.getPropertyValue(name).trim()
          if (value !== '') return value
        }
        return null
      }
      const rawCardBg = cardStyle === null ? null : cardStyle.backgroundColor
      const transparent = rawCardBg === null || rawCardBg === 'transparent' || /rgba\(0,\s*0,\s*0,\s*0\)/.test(rawCardBg)
      const explicit = document.documentElement.dataset.theme ?? document.body?.dataset?.theme
      let scheme = explicit === 'light' || explicit === 'dark' ? explicit : null
      if (scheme === null) {
        // DSH 0.3 writes the resolved scheme to <html>'s inline color-scheme and
        // marks dark palettes with data-ds-dark-theme on <body>.
        const declared = document.documentElement.style.colorScheme
        if (declared === 'light' || declared === 'dark') scheme = declared
        else if (document.body?.hasAttribute('data-ds-dark-theme')) scheme = 'dark'
      }
      if (scheme === null) {
        const probe = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(bodyStyle === null ? '' : bodyStyle.backgroundColor)
        if (probe !== null) {
          const luma = Number(probe[1]) * 0.299 + Number(probe[2]) * 0.587 + Number(probe[3]) * 0.114
          scheme = luma > 140 ? 'light' : 'dark'
        } else {
          scheme = 'dark'
        }
      }
      uiTheme.scheme = scheme
      uiTheme.bg = transparent
        ? (readFrom('--dsw-alias-bg-layer-1') ?? readFrom('--dsw-alias-bg-base'))
        : rawCardBg
      uiTheme.fg = readFrom('--dsw-alias-label-primary') ?? (cardStyle === null ? null : cardStyle.color)
      uiTheme.fg2 = readFrom('--dsw-alias-label-secondary')
      uiTheme.fg3 = readFrom('--dsw-alias-label-tertiary')
      uiTheme.border = readFrom('--dsw-alias-border-l1')
      uiTheme.hover = readFrom('--dsw-alias-interactive-bg-hover')
      uiTheme.brand = readFrom('--dsw-alias-brand-primary')
      return uiTheme
    }

    /** 把实测主题值作为内联自定义属性交给 CSS；缺哪个用同色系的兜底。 */
    function themeStyle() {
      const theme = readTheme()
      const dark = theme.scheme !== 'light'
      return {
        '--smk-bg': theme.bg ?? (dark ? '#1b1c20' : '#ffffff'),
        '--smk-fg': theme.fg ?? (dark ? '#e9e9ee' : '#111111'),
        '--smk-fg2': theme.fg2 ?? (dark ? '#9a9aa4' : '#5c5c66'),
        '--smk-fg3': theme.fg3 ?? (dark ? '#8a8a94' : '#8a8a94'),
        '--smk-border': theme.border ?? (dark ? 'rgba(255,255,255,.10)' : 'rgba(0,0,0,.08)'),
        '--smk-hover': theme.hover ?? (dark ? 'rgba(255,255,255,.10)' : 'rgba(0,0,0,.06)'),
        '--smk-brand': theme.brand ?? (dark ? '#6c7ce4' : '#4051ce'),
      }
    }

    // ── 选择器状态 ─────────────────────────────────────────────────────────
    const picker = {
      version: 0, open: false, sessionId: null, loadedSessionId: null, state: null, status: 'idle',
      error: null, busy: false, query: '', highlight: 0,
      collapsed: new Set(), initialized: false, listeners: new Set(),
    }
    const emit = () => {
      picker.version += 1
      for (const listener of picker.listeners) listener()
    }
    const subscribePicker = (listener) => {
      picker.listeners.add(listener)
      return () => { picker.listeners.delete(listener) }
    }
    const usePicker = () => {
      React.useSyncExternalStore(subscribePicker, () => picker.version)
      return picker
    }

    async function pickerFetch(path, init) {
      const response = await fetch(`${BASE}${path}`, init)
      return await response.json()
    }

    async function pickerLoad() {
      if (typeof picker.sessionId !== 'string' || picker.sessionId === '') return
      const requested = picker.sessionId
      if (picker.status !== 'done' || picker.loadedSessionId !== requested) { picker.status = 'loading'; emit() }
      try {
        const value = await pickerFetch(`/api/state?sessionId=${encodeURIComponent(requested)}`)
        if (picker.sessionId !== requested) return
        if (value.ok === true) {
          picker.state = value
          picker.loadedSessionId = requested
          picker.error = null
          picker.status = 'done'
          // 打开选择器时一律从"全部折叠"开始：先看到顶层分组，需要哪组再展开。
          if (picker.collapseOnOpen === true) {
            picker.collapseOnOpen = false
            picker.collapsed = new Set((value.groups ?? []).map((group) => group.id))
          }
        } else {
          picker.error = value.error ?? 'failed'
          picker.status = 'failed'
        }
      } catch (error) {
        picker.error = String(error)
        picker.status = 'failed'
      }
      emit()
    }

    async function pickerMutate(body) {
      if (picker.busy) return
      const requested = picker.sessionId
      picker.busy = true
      emit()
      try {
        const value = await pickerFetch('/api/session', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ sessionId: requested, ...body }),
        })
        if (picker.sessionId !== requested) return
        if (value.ok === true) { picker.state = value.state; picker.loadedSessionId = requested; picker.error = null }
        else picker.error = value.error ?? 'failed'
      } catch (error) {
        picker.error = String(error)
      } finally {
        picker.busy = false
        emit()
      }
    }

    /** Fold every group again, keeping the current state's group ids. */
    function pickerCollapseAll() {
      picker.collapsed = new Set((picker.state?.groups ?? []).map((group) => group.id))
    }

    function pickerSetOpen(open, sessionId) {
      if (typeof sessionId === 'string' && sessionId !== '') picker.sessionId = sessionId
      picker.open = open
      if (open) {
        picker.highlight = 0
        picker.query = ''
        // 每次打开都从全部折叠开始；上面的状态已加载时立刻折叠，避免闪一下展开态。
        picker.collapseOnOpen = true
        pickerCollapseAll()
        if (picker.loadedBuild !== PICKER_BUILD) {
          picker.loadedBuild = PICKER_BUILD
          try { console.info('[skills-manager] picker build ' + PICKER_BUILD) } catch {}
        }
        if (picker.state === null) picker.status = 'idle'
        void pickerLoad()
      }
      emit()
    }

    const pickerSelected = () => new Set(picker.state?.session?.effective ?? [])

    function pickerPick(names, next) {
      const set = pickerSelected()
      for (const name of names) { if (next) set.add(name); else set.delete(name) }
      void pickerMutate({ mode: 'custom', skills: [...set] })
    }

    /** Every skill this picker can switch, including workspace-scoped ones. */
    function pickerManagedSkills() {
      return picker.state?.skills ?? []
    }

    function pickerSubtreeSkills(groupId) {
      const groups = picker.state?.groups ?? []
      const skills = pickerManagedSkills()
      const out = skills.filter((skill) => skill.groupId === groupId)
      const seen = new Set([groupId])
      let grew = true
      while (grew) {
        grew = false
        for (const group of groups) {
          if (group.parentId !== null && seen.has(group.parentId) && !seen.has(group.id)) {
            seen.add(group.id)
            out.push(...skills.filter((skill) => skill.groupId === group.id))
            grew = true
          }
        }
      }
      return out
    }

    /** 扁平的可操作行，键盘移动与渲染共用一份。 */
    function pickerRows() {
      const state = picker.state
      if (state === null) return []
      const groups = state.groups ?? []
      const skills = pickerManagedSkills()
      const selected = pickerSelected()
      const query = picker.query.trim().toLowerCase()
      const hit = (text) => query === '' || String(text ?? '').toLowerCase().includes(query)
      const rows = []
      const walk = (parentId, depth) => {
        for (const group of groups.filter((item) => item.parentId === parentId)) {
          const all = pickerSubtreeSkills(group.id)
          // A group with nothing selectable (empty, or only file-controlled
          // workspace skills) must not become a dead row in the menu.
          if (all.length === 0) continue
          if (query !== '' && !hit(group.name) && !all.some((skill) => hit(skill.name))) continue
          const enabled = all.filter((skill) => skill.enabled)
          const checked = enabled.length > 0 && enabled.every((skill) => selected.has(skill.name))
          const partial = !checked && enabled.some((skill) => selected.has(skill.name))
          const folded = picker.collapsed.has(group.id) && query === ''
          rows.push({
            kind: 'group', id: group.id, label: group.name, count: all.length,
            description: group.description ?? '', checked, partial, open: !folded, depth,
            // 在「Skills 管理」里被关闭的分组：仍然列出来，但明确标成不可用
            disabled: group.enabled === false,
          })
          if (folded) continue
          const own = skills.filter((skill) => skill.groupId === group.id)
          for (const skill of query === '' ? own : own.filter((item) => hit(item.name))) {
            rows.push({ kind: 'skill', name: skill.name, label: skill.name, description: skill.description ?? '', checked: selected.has(skill.name), disabled: !skill.enabled, depth: depth + 1 })
          }
          walk(group.id, depth + 1)
        }
      }
      walk(null, 0)
      for (const skill of skills.filter((item) => item.groupId === null || !groups.some((group) => group.id === item.groupId))) {
        if (!hit(skill.name)) continue
        rows.push({ kind: 'skill', name: skill.name, label: skill.name, description: skill.description ?? '', checked: selected.has(skill.name), disabled: !skill.enabled, depth: 0 })
      }
      return rows
    }

    /** Pick or clear every enabled skill inside one group row. */
    function pickerActivate(row) {
      if (row === undefined || row.disabled === true) return
      if (row.kind === 'group') {
        const names = pickerSubtreeSkills(row.id).filter((skill) => skill.enabled).map((skill) => skill.name)
        if (names.length === 0) return
        pickerPick(names, !row.checked)
      } else {
        pickerPick([row.name], !row.checked)
      }
    }

    /** Expand or collapse one group row (clicking the row itself). */
    function pickerToggleGroup(row) {
      if (row === undefined || row.kind !== 'group') return
      if (row.open) picker.collapsed.add(row.id)
      else picker.collapsed.delete(row.id)
      emit()
    }

    // 菜单样式：行高/内距/圆角/对齐照 DSH 的 MenuView.module.css；颜色全部走
    // themeStyle() 实测出来的 --smk-*，因此永远和当前主题一致。
    const MENU_CSS = `
      .smk-menu{position:absolute;bottom:calc(100% + 4px);left:0;right:0;z-index:100;box-sizing:border-box;
        max-height:min(400px,60vh);overflow:hidden;padding:4px;display:flex;flex-direction:column;
        background:var(--smk-bg,#ffffff);color:var(--smk-fg,#111111);
        border:0.5px solid var(--smk-border,rgba(0,0,0,.08));border-radius:var(--dsw-radius-lg,12px);
        box-shadow:var(--dsw-elevation-prominent,0 12px 32px rgba(0,0,0,.28));
        --dsh-scrollbar-thumb:var(--dsw-alias-scrollbar-bg-l2);
        --dsh-scrollbar-thumb-hover:var(--dsw-alias-scrollbar-hover-l2);
        --dsh-scrollbar-width:6px;--dsh-scrollbar-thumb-border:2px;--dsh-scrollbar-track-margin:12px;
        font:inherit}
      .smk-input{flex:none;margin:0 0 2px;padding:6px 8px;border:0;border-radius:var(--dsw-radius-md,8px);
        background:transparent;color:inherit;font:inherit;font-size:13px;line-height:20px;outline:none}
      .smk-input::placeholder{color:var(--smk-fg3,#8a8a94)}
      .smk-view{display:flex;flex-direction:column;min-height:0;overflow-y:auto}
      .smk-item{display:flex;align-items:center;gap:6px;width:100%;min-height:34px;padding:6px 8px;
        border:none;border-radius:var(--dsw-radius-md,8px);background:transparent;cursor:pointer;
        font:inherit;font-size:13px;line-height:20px;color:inherit;text-align:left}
      .smk-item.smk-active{background:var(--smk-hover,rgba(127,127,127,.14))}
      .smk-item.smk-off{opacity:.45;cursor:not-allowed}
      .smk-item.smk-disabled{opacity:.72;cursor:not-allowed}
      .smk-item.smk-disabled:hover{background:transparent}
      .smk-struck{text-decoration:line-through;text-decoration-thickness:1px;text-underline-offset:2px}
      .smk-off-chip{flex:none;height:16px;padding:0 5px;border:1px solid var(--smk-border,rgba(0,0,0,.08));
        border-radius:4px;color:var(--smk-fg3,#8a8a94);font-size:10px;line-height:15px;white-space:nowrap}
      .smk-icon{display:inline-flex;flex:none;width:14px;height:14px;align-items:center;justify-content:center;
        color:var(--smk-fg3,#8a8a94)}
      .smk-icon.smk-on{color:var(--smk-brand,#4051ce)}
      .smk-icon svg{width:14px;height:14px}
      .smk-checkbtn{cursor:pointer;border-radius:4px}
      .smk-checkbtn:hover{background:var(--smk-hover,rgba(127,127,127,.14))}
      .smk-caret{display:inline-grid;place-items:center;flex:none;width:16px;height:16px;padding:0;
        border:0;border-radius:var(--dsw-radius-xs,4px);background:transparent;cursor:pointer;
        color:var(--smk-fg3,#8a8a94)}
      .smk-caret:hover{background:var(--smk-hover,rgba(127,127,127,.14));color:var(--smk-fg,#111111)}
      .smk-caret svg{width:14px;height:14px}
      .smk-caret-spacer{flex:none;width:16px}
      .smk-name{flex:0 1 auto;max-width:44%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
      .smk-name.smk-group{font-weight:500}
      .smk-alias{flex:none;max-width:20%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;
        color:var(--smk-fg3,#8a8a94);font-size:12px;line-height:18px}
      .smk-desc{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;text-align:right;
        color:var(--smk-fg3,#8a8a94);font-size:12px;line-height:18px}
      .smk-title{padding:6px 8px;font-size:11px;line-height:15px;color:var(--smk-fg3,#8a8a94)}
      .smk-crumbs{flex:none;display:flex;align-items:center;gap:6px;padding:3px 3px 5px;margin-bottom:2px;
        border-bottom:0.5px solid var(--smk-border,rgba(0,0,0,.08));
        color:var(--smk-fg3,#8a8a94);font-size:11px;line-height:16px}
      .smk-crumb{flex:none;padding:2px 5px;border:none;border-radius:var(--dsw-radius-sm,6px);
        background:transparent;color:inherit;cursor:pointer;font:inherit;font-size:11px;line-height:16px}
      .smk-crumb:hover:not(:disabled){background:var(--smk-hover,rgba(127,127,127,.14));color:var(--smk-fg,#111111)}
      .smk-crumb:disabled{opacity:.5;cursor:default}
      .smk-spacer{flex:1}
      .smk-pill{display:inline-flex;align-items:center;gap:6px;height:28px;padding:0 6px;margin-left:2px;
        border:0;border-radius:var(--dsw-radius-sm,6px);background:transparent;
        color:var(--smk-fg2,#6b6b75);font:inherit;font-size:13px;line-height:20px;white-space:nowrap;cursor:pointer}
      .smk-pill:hover,.smk-pill[aria-expanded=true]{background:var(--smk-hover,rgba(127,127,127,.14));
        color:var(--smk-fg,#111111)}
      .smk-pill:disabled{opacity:.5;cursor:not-allowed}
      .smk-dot{flex:none;width:6px;height:6px;border-radius:3px;background:var(--smk-fg3,#8a8a94)}
      .smk-pill.smk-on .smk-dot{background:var(--smk-brand,#4051ce)}
      .smk-count{min-width:12px;text-align:center;color:var(--smk-fg3,#8a8a94);
        font-size:12px;line-height:18px;font-variant-numeric:tabular-nums}
    `

    function pickerStyle() {
      if (document.getElementById('smk-menu-style') !== null) return
      const style = document.createElement('style')
      style.id = 'smk-menu-style'
      style.textContent = MENU_CSS
      document.head.append(style)
    }

    function CheckIcon({ checked, partial }) {
      if (checked) {
        return h('svg', { viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': 'true' },
          h('path', { d: 'M3.2 8.4l3.1 3.1 6.5-6.9', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round' }))
      }
      if (partial) {
        return h('svg', { viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': 'true' },
          h('rect', { x: 2.2, y: 2.2, width: 11.6, height: 11.6, rx: 3.4, stroke: 'currentColor', strokeWidth: 1.4 }),
          h('rect', { x: 5.4, y: 7.2, width: 5.2, height: 1.6, rx: 0.8, fill: 'currentColor' }))
      }
      return h('svg', { viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': 'true' },
        h('rect', { x: 2.2, y: 2.2, width: 11.6, height: 11.6, rx: 3.4, stroke: 'currentColor', strokeWidth: 1.4, opacity: 0.55 }))
    }

    function BanIcon() {
      return h('svg', { viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': 'true' },
        h('circle', { cx: 8, cy: 8, r: 5.6, stroke: 'currentColor', strokeWidth: 1.4, opacity: 0.75 }),
        h('path', { d: 'M4.3 11.7L11.7 4.3', stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round' }))
    }

    /** 关闭标记：横线名称 + 禁用图标 + 「已关闭」小标签。 */
    function offChip() {
      return h('span', { className: 'smk-off-chip' }, t('offChip'))
    }

    function CaretIcon({ open }) {
      return h('svg', {
        viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': 'true',
        style: { transform: open ? 'rotate(90deg)' : 'none', transition: 'transform .12s' },
      }, h('path', { d: 'M6 4l4 4-4 4', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round', strokeLinejoin: 'round' }))
    }

    /** 菜单本体：注册进 conversation.input.overlay，继承输入卡片的宽度锚点。 */
    function SkillsMenu() {
      pickerStyle()
      const store = usePicker()
      const inputRef = React.useRef(null)
      const menuRef = React.useRef(null)
      const lastTheme = React.useRef({ bg: null, fg: null })

      // 菜单开着时盯着主题：DSH 切亮/暗可能只改根节点样式、不发事件，
      // 这里每 400ms 实测一次，变色就重绘。
      React.useEffect(() => {
        if (!store.open) return undefined
        const timer = setInterval(() => {
          const current = readTheme()
          const previous = lastTheme.current
          if (previous.bg !== current.bg || previous.fg !== current.fg) emit()
        }, 400)
        return () => clearInterval(timer)
      }, [store.open])

      React.useEffect(() => {
        if (!store.open) return undefined
        const timer = setTimeout(() => { if (inputRef.current !== null) inputRef.current.focus({ preventScroll: true }) }, 0)
        return () => clearTimeout(timer)
      }, [store.open])

      React.useEffect(() => {
        if (!store.open) return undefined
        const onDown = (event) => {
          const menu = menuRef.current
          if (menu !== null && menu.contains(event.target)) return
          if (event.target instanceof Element && event.target.closest('[data-skills-pill]') !== null) return
          pickerSetOpen(false)
        }
        document.addEventListener('pointerdown', onDown, true)
        return () => document.removeEventListener('pointerdown', onDown, true)
      }, [store.open])

      React.useEffect(() => {
        if (!store.open) return undefined
        const onKey = (event) => {
          if (event.key === 'Escape') { event.preventDefault(); pickerSetOpen(false); return }
          const rows = pickerRows().filter((row) => !row.disabled)
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault()
            if (rows.length === 0) return
            const step = event.key === 'ArrowDown' ? 1 : -1
            picker.highlight = (picker.highlight + step + rows.length) % rows.length
            emit()
            document.getElementById(`smk-option-${picker.highlight}`)?.scrollIntoView({ block: 'nearest' })
            return
          }
          if (event.key === 'Enter') {
            const row = rows[picker.highlight]
            if (row === undefined) return
            event.preventDefault()
            if (row.kind === 'group') pickerToggleGroup(row)
            else pickerActivate(row)
          }
        }
        document.addEventListener('keydown', onKey)
        return () => document.removeEventListener('keydown', onKey)
      }, [store.open, store.version])

      const themed = themeStyle()
      // 记下这次真正画出来的颜色：主题在菜单开着时被切换，也要跟着变。
      lastTheme.current = { bg: themed['--smk-bg'], fg: themed['--smk-fg'] }
      if (!store.open) return null
      const rows = pickerRows()
      const active = rows.filter((row) => !row.disabled)
      const highlightRow = active[picker.highlight]
      const selectedCount = store.state?.session?.effective?.length ?? 0
      const custom = store.state?.session?.mode === 'custom'
      const enabledTotal = store.state?.skills?.filter((skill) => skill.enabled).length ?? 0

      const body = []
      if (store.error !== null) {
        body.push(h('div', { className: 'smk-title', key: 'err', style: { color: 'var(--dsw-alias-state-error-primary)' } }, store.error))
      }
      if (store.state === null) {
        body.push(h('div', { className: 'smk-title', key: 'loading' }, store.status === 'failed' ? t('failed') : t('loading')))
      } else if (rows.length === 0) {
        body.push(h('div', { className: 'smk-title', key: 'empty' }, store.query.trim() === '' ? t('empty') : t('noMatch')))
      } else {
        rows.forEach((row) => {
          const isActive = highlightRow === row
          const actionId = active.indexOf(row)
          const common = {
            id: `smk-option-${actionId}`,
            type: 'button',
            role: 'option',
            'aria-selected': isActive ? 'true' : 'false',
            onMouseMove: () => { if (!isActive && actionId >= 0) { picker.highlight = actionId; emit() } },
            onMouseDown: (event) => {
              event.preventDefault()
              // 组行点击 = 展开/折叠；勾选框单独负责选择整组
              if (row.kind === 'group') pickerToggleGroup(row)
              else pickerActivate(row)
            },
          }
          if (row.kind === 'group') {
            body.push(h('button', {
              ...common,
              key: `g:${row.id}`,
              // 不能真的设 disabled：那会让里面的折叠箭头也收不到鼠标事件
              'aria-disabled': row.disabled ? 'true' : undefined,
              title: row.disabled ? t('blockedGroup') : undefined,
              className: `smk-item${isActive ? ' smk-active' : ''}${row.disabled ? ' smk-disabled' : ''}`,
              style: { paddingLeft: 8 + row.depth * 12 },
            },
              h('span', {
                className: 'smk-caret',
                role: 'button',
                'aria-label': row.open ? t('collapse') : t('expand'),
                'aria-expanded': row.open ? 'true' : 'false',
                onMouseDown: (event) => {
                  event.preventDefault()
                  event.stopPropagation()
                  if (row.open) picker.collapsed.add(row.id)
                  else picker.collapsed.delete(row.id)
                  emit()
                },
              }, h(CaretIcon, { open: row.open })),
              h('span', {
                className: `smk-icon smk-checkbtn${row.checked ? ' smk-on' : ''}`,
                role: 'checkbox',
                'aria-checked': row.checked ? 'true' : 'false',
                'aria-label': t('selectGroup'),
                title: t('selectGroup'),
                onMouseDown: (event) => {
                  event.preventDefault()
                  event.stopPropagation()
                  pickerActivate(row)
                },
              },
                row.disabled ? h(BanIcon) : h(CheckIcon, { checked: row.checked, partial: row.partial })),
              h('span', { className: `smk-name smk-group${row.disabled ? ' smk-struck' : ''}` }, row.label),
              h('span', { className: 'smk-alias' }, String(row.count)),
              row.disabled ? offChip() : null,
              h('span', { className: 'smk-desc' }, row.description)))
            return
          }
          body.push(h('button', {
            ...common,
            key: `s:${row.name}`,
            disabled: row.disabled,
            title: row.disabled ? t('blocked') : row.description,
            className: `smk-item${isActive ? ' smk-active' : ''}${row.disabled ? ' smk-disabled' : ''}`,
            style: { paddingLeft: 8 + row.depth * 12 },
          },
            h('span', { className: 'smk-caret-spacer' }),
            h('span', { className: `smk-icon${row.checked ? ' smk-on' : ''}` },
              row.disabled ? h(BanIcon) : h(CheckIcon, { checked: row.checked })),
            h('span', { className: `smk-name${row.disabled ? ' smk-struck' : ''}` }, row.label),
            row.disabled ? offChip() : null,
            h('span', { className: 'smk-desc' }, row.description)))
        })
      }

      return h('div', { ref: menuRef, className: 'smk-menu', role: 'presentation', 'data-skills-menu': '', 'data-picker-build': PICKER_BUILD, style: themed },
        h('input', {
          ref: inputRef,
          className: 'smk-input',
          type: 'text',
          value: store.query,
          placeholder: t('search'),
          'aria-label': t('search'),
          onChange: (event) => { picker.query = event.target.value; picker.highlight = 0; emit() },
          onKeyDown: (event) => { if (event.key === 'Escape') { event.preventDefault(); pickerSetOpen(false) } },
        }),
        h('div', { className: 'smk-crumbs' },
          h('span', null, `${custom ? t('custom') : t('auto')} · ${t('picked', { n: selectedCount, m: enabledTotal })}`),
          h('span', { className: 'smk-spacer' }),
          h('button', {
            type: 'button',
            className: 'smk-crumb',
            disabled: !custom || store.busy,
            onMouseDown: (event) => { event.preventDefault(); void pickerMutate({ mode: 'auto' }) },
          }, t('reset'))),
        h('div', { className: 'smk-view', role: 'listbox', 'aria-label': t('title') }, ...body))
    }

    /** 输入框左下角的触发胶囊，只负责开关菜单。 */
    function SkillsPicker(props) {
      const sessionId = props && props.sessionId
      const usable = typeof sessionId === 'string' && sessionId !== ''
      const store = usePicker()
      pickerStyle()
      // 胶囊一直在输入框里：盯着根节点与 body 的主题属性，切换时重绘。
      React.useEffect(() => {
        const observer = new MutationObserver(() => emit())
        for (const target of [document.documentElement, document.body]) {
          if (target !== null) {
            observer.observe(target, {
              attributes: true,
              attributeFilter: ['class', 'style', 'data-theme', 'data-ds-dark-theme', 'data-ds-theme-source'],
            })
          }
        }
        const query = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : null
        const onChange = () => emit()
        if (query !== null && typeof query.addEventListener === 'function') query.addEventListener('change', onChange)
        return () => {
          observer.disconnect()
          if (query !== null && typeof query.removeEventListener === 'function') query.removeEventListener('change', onChange)
        }
      }, [])
      React.useEffect(() => {
        if (!usable) return
        currentSessionId = sessionId
        // Load as soon as the composer binds a conversation: the pill count must
        // reflect the active skills before the menu is first opened, and a switch
        // to another conversation must not keep showing the previous selection.
        if (picker.loadedSessionId !== sessionId) {
          picker.sessionId = sessionId
          picker.state = null
          picker.status = 'idle'
          void pickerLoad()
        }
      }, [sessionId, usable])
      if (usable && picker.sessionId !== sessionId) picker.sessionId = sessionId
      const count = picker.loadedSessionId === sessionId ? (store.state?.session?.effective?.length ?? 0) : 0
      const on = count > 0
      return h('button', {
        type: 'button',
        'data-skills-pill': '',
        className: `smk-pill${on ? ' smk-on' : ''}`,
        disabled: !usable,
        'aria-haspopup': 'dialog',
        'aria-expanded': store.open ? 'true' : 'false',
        title: t('title'),
        onClick: () => pickerSetOpen(!picker.open, sessionId),
        style: themeStyle(),
      },
        h('span', { className: 'smk-dot' }),
        h('span', null, t('picker')),
        h('span', { className: 'smk-count' }, String(count)),
        h('svg', {
          viewBox: '0 0 16 16', width: 12, height: 12, fill: 'none', 'aria-hidden': 'true',
          style: {
            flex: 'none', color: 'var(--smk-fg3, var(--dsw-alias-label-tertiary))',
            transform: store.open ? 'rotate(180deg)' : 'none', transition: 'transform .12s',
          },
        }, h('path', { d: 'M4 6.5l4 4 4-4', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round', strokeLinejoin: 'round' })))
    }

    // ── 每轮对话之后：本对话用到的（非官方）技能 ──────────────────────────
    const USAGE_CSS = `
      .smk-usage{display:flex;align-items:center;gap:6px;flex-wrap:wrap;padding:2px 0 6px;
        font-size:11px;line-height:16px;color:var(--smk-fg3,#8a8a94)}
      .smk-usage-label{flex:none;user-select:none}
      .smk-usage-chip{flex:none;max-width:240px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;
        padding:0 6px;border:1px solid var(--smk-border,rgba(255,255,255,.1));border-radius:999px;
        font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:10.5px;line-height:17px;
        color:var(--smk-fg2,#9a9aa4)}
    `

    function usageStyle() {
      if (document.getElementById('smk-usage-style') !== null) return
      const style = document.createElement('style')
      style.id = 'smk-usage-style'
      style.textContent = USAGE_CSS
      document.head.append(style)
    }

    /**
     * 一轮结束后的技能使用记录：只显示这个对话真正调用过、且由本插件托管的
     * 技能（官方内置技能不算）。没有用到就什么都不渲染。
     */
    function SkillUsageTail(props) {
      const sessionId = props && props.sessionId
      const turn = props && props.turn && typeof props.turn.turn === 'number' ? props.turn.turn : undefined
      const [names, setNames] = React.useState(null)
      React.useEffect(() => {
        if (typeof sessionId !== 'string' || sessionId === '' || turn === undefined) return undefined
        let alive = true
        fetch(`${BASE}/api/usage?sessionId=${encodeURIComponent(sessionId)}&turn=${turn}`, { headers: { accept: 'application/json' } })
          .then((response) => response.json())
          .then((value) => {
            if (alive && value.ok === true && Array.isArray(value.names)) setNames(value.names)
          })
          .catch(() => {
            // 读不到就不显示，别拿提示打扰对话
          })
        return () => { alive = false }
      }, [sessionId, turn])
      if (names === null || names.length === 0) return null
      usageStyle()
      return h('div', { className: 'smk-usage', style: themeStyle() },
        h('span', { className: 'smk-usage-label' }, t('usageLabel')),
        ...names.map((name) => h('span', { key: name, className: 'smk-usage-chip', title: name }, name)))
    }

    // ── 插件入口 ───────────────────────────────────────────────────────────
    let currentSessionId = null

    function apply(ctx) {
      const frames = new Set()
      let theme = { scheme: 'dark' }

      const readTokens = () => {
        const tokens = {}
        try {
          // DSH 0.3 declares the design tokens on <body>; earlier builds used
          // <html>. Read the body first so the live palette wins, then the root.
          const styles = [document.body, document.documentElement]
            .filter((element) => element !== null && element !== undefined)
            .map((element) => getComputedStyle(element))
          for (const name of TOKENS) {
            for (const style of styles) {
              const value = style.getPropertyValue(name).trim()
              if (value !== '') {
                tokens[name] = value
                break
              }
            }
          }
        } catch (error) {
          console.error('[skills-manager] reading theme tokens failed', error)
        }
        return tokens
      }
      const post = (frame) => {
        const target = frame && frame.contentWindow
        if (!target) return
        try {
          // Read the tokens at send time too: when this plugin's theme callback runs
          // the shell may not have written the palette onto <body> yet, but a frame
          // loaded later must still receive the live palette.
          target.postMessage({ type: 'dsh-theme', scheme: theme.scheme, tokens: readTokens() }, location.origin)
        } catch (error) {
          console.error('[skills-manager] theme sync failed', error)
        }
      }
      ctx.inject(['theme'], (c) => {
        const push = (snapshot) => {
          const scheme = snapshot && snapshot.active && snapshot.active.colorScheme
          theme = { scheme: scheme === 'light' ? 'light' : 'dark' }
          frames.forEach(post)
          // 主题变了：重绘一次；下一次渲染会重新实测颜色
          emit()
        }
        push(c.theme.getTheme())
        c.on('theme/change', push)
      })

      function ManagerPanel() {
        const ref = React.useRef(null)
        React.useEffect(() => {
          const frame = ref.current
          if (frame) frames.add(frame)
          return () => { if (frame) frames.delete(frame) }
        }, [])
        return h('iframe', {
          ref,
          src: currentSessionId === null ? SRC : `${SRC}?sessionId=${encodeURIComponent(currentSessionId)}`,
          title: t('nav'),
          onLoad: (event) => post(event.currentTarget),
          style: { width: '100%', height: '100%', border: 0, display: 'block', background: 'transparent' },
        })
      }

      ctx.slots.inject('sidebar.panellist', () =>
        ctx.slots.register({ name: 'sidebar.panellist', id: PANEL, order: 8, label: () => t('nav') }, TreeIcon))
      ctx.slots.inject('main', () => ctx.slots.register({ name: 'main', key: PANEL }, ManagerPanel))
      // 菜单挂在 composer 的浮动层锚点上——和 `/` 命令菜单同一个锚点，
      // 因此宽度天然等于输入卡片。
      ctx.slots.inject('conversation.input.overlay', () =>
        ctx.slots.register({ name: 'conversation.input.overlay', id: 'skills-picker', order: 3 }, SkillsMenu))
      // 每轮结束后展示本对话真正用到的（受管）技能；没用就不出现
      ctx.slots.inject('conversation.chat.turnTail', () =>
        ctx.slots.register({ name: 'conversation.chat.turnTail', id: 'skills-usage', order: 10 }, SkillUsageTail))
      ctx.slots.inject('conversation.input.left', () =>
        ctx.slots.register({ name: 'conversation.input.left', id: PANEL, order: 0, label: () => t('picker') }, SkillsPicker))
    }

    exports.isPlugin = true
    exports.inject = ['slots']
    exports.apply = apply
    return module.exports
  },
})
