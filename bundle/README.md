# Skills 管理 (dsh-skills-manager)

One place to manage every **non-official** skill: import the skills other agents
already installed, keep them current by content hash, group them in a tree with
no depth limit, and give every conversation its own picker in the composer.

## Screenshots

![管理页：分组卡片、批量选择、扇形操作菜单](https://raw.githubusercontent.com/HatsuneMiku030/dsh-skills-manager/main/docs/manager-page.png)

![对话框里的「技能」选择器（默认全部折叠）](https://raw.githubusercontent.com/HatsuneMiku030/dsh-skills-manager/main/docs/picker-dark.png)

![分组/技能的扇形操作菜单](https://raw.githubusercontent.com/HatsuneMiku030/dsh-skills-manager/main/docs/fan-redesign.png)

## Installing

- **npm package (recommended)**: **Plugins → Add plugin** and enter `@hatsunemiku030/dsh-skills-manager`, or run
  `dsh plugin --profile desktop add @hatsunemiku030/dsh-skills-manager`. Enable the row and
  refresh the page.
- **from a checkout or a release zip**: **Plugins → Add plugin → the `bundle` folder**. A local
  install links the checkout, so keep the folder where it is.
- Requirements: a DeepSeek Harness build that satisfies `engines.dsh`
  (`>=0.3.0-rc.2 <0.4.0-0`; verified against `0.3.0-rc.2`).

### Compatibility

Version 1.2.0 adds DeepSeek Harness 0.3.0-rc.2 support: `engines.dsh` now accepts
`0.3.0-rc.2` and later 0.3.x releases, and the client reads the 0.3 theme tokens
from `<body>` so the composer picker and manager page follow the live palette.
It was exercised end to end on 0.3.0-rc.2 (plugin activation, skill publication,
per-conversation selection, picker, and manager page). Version 1.1.0 remains the
last release for DSH 0.2.x.

## Why this plugin has to own the skills

DSH mounts `skill-filesystem` **inside each agent preset**, not once for the
host, and a preset's layer wins over the global layer. A skill sitting in a
standard root (`<workspace>/.agents/skills`, `<dsh home>/skills`) is therefore
published to every conversation by that preset, and no plugin can withhold it:
providers can only add candidates, never subtract them.

So this manager publishes its own skills. They live under
`<dsh home>/skills-manager/skills` (imported copies). The .NET set installed by
`dsh-dotnet-skills` is still read and published by this manager, but that
directory belongs to the installer and is not listed on the page as one of this
manager's install roots. Turning a skill off really removes it from the model's
context; the files stay on disk.

Consequence to keep in mind: a skill that must also be visible to other tools
reading `.agents/skills` cannot be switched off by this manager. Importing copies
it into the managed store (the original stays where it is), so both tools can use
it; the copy here is the one whose switches this plugin controls.

## Two storage documents

`<dsh home>/skills-manager/tree.json`

```jsonc
{
  "version": 1,
  "groups": {
    "g-oj6fp237": { "id": "g-oj6fp237", "name": "dotnet", "parentId": null,
                    "order": 0, "enabled": null, "auto": false, "scope": null },
    "g-x1y2z3w4": { "id": "g-x1y2z3w4", "name": "测试", "parentId": "g-oj6fp237",
                    "order": 0, "enabled": null, "auto": null, "scope": null }
  },
  "skills": {
    "csharp-expert": { "name": "csharp-expert", "groupId": "g-oj6fp237",
                       "enabled": null, "auto": null, "scope": null }
  }
}
```

`null` means "inherit". `<dsh home>/skills-manager/sessions.json` holds the
per-conversation selections: `{ "sessions": { "<session id>": { "mode": "auto" } } }`
or `{ "mode": "custom", "skills": [...] }`.

`<dsh home>/skills-manager/registry.json` records every imported skill: slug,
display name, description, source string, origin (`{ kind: "repo", owner, repo,
directory }` or `{ kind: "local", path, agent, sourceId }`), file count, content
hash, and timestamps. `<dsh home>/skills-manager/updates.json` stores the last
check (`{ checkedAt, entries: { <slug>: { status, checkedAt, error } } }`).
`<dsh home>/skills-manager/backups/<slug>/<timestamp>/` keeps the five newest
copies of a skill before it is replaced or removed.

## Inheritance rules

- **enabled** is strict: one disabled ancestor disables the whole subtree, and a
  child cannot re-enable itself below it. "Turn this group off" therefore means
  all of it — the batch gesture the page and the API expose.
- **auto** and **scope** take the nearest explicit value, so a child can opt in
  or out of a default without redefining its branch.
- **scope** is `global` or `workspace:<absolute path>` and is matched against the
  conversation's working directory. It is metadata, not file placement: moving a
  skill between scopes is instant and moves no files.

## What one conversation sees

1. every skill whose resolved `enabled` is true and whose resolved `scope` covers
   the conversation's `cwd`;
2. if the conversation has `mode: auto` (the default), only those that are also
   `auto`; if it has `mode: custom`, exactly the listed names.

The provider receives the viewing agent as `scope` and the working directory as
`cwd`, so the gate is evaluated per catalog read, and a mutation invalidates the
catalog so the next step of a conversation observes it.

## The page and the picker

- Sidebar → **Skills 管理** → the tree page at `/skills-manager/`: create, rename,
  move, delete groups; toggle 启用 / 自动 / 范围 per node; batch 全部启用,
  全部关闭, 只启用这一个.
- Composer (bottom-left, right of the permission and plan controls) → **技能**:
  a tree of checkboxes for this one conversation, plus 恢复默认. Every open starts
  fully folded, so only the top-level groups are listed; click a group row to
  expand or fold it, and click its checkbox to take the whole subtree at once.
  Typing in the search box expands the matching paths automatically.

## HTTP API

| Route | Purpose |
| --- | --- |
| `GET /skills-manager/` | The management page. |
| `GET /skills-manager/api/state?sessionId=&cwd=` | Tree, discovered skills, resolved flags, imported skills with update status, and this conversation's effective set. |
| `POST /skills-manager/api/group` | `create` / `rename` / `move` / `delete` a group. |
| `POST /skills-manager/api/set` | Per-node `enabled` / `auto` / `scope`; `null` clears the override. |
| `POST /skills-manager/api/bulk` | `{ groupId, enabled }` for a subtree, or `{ groupId, only: "<name>" }`. |
| `POST /skills-manager/api/session` | This conversation's `{ mode: "auto" }` or `{ mode: "custom", skills: [...] }`. |
| `GET /skills-manager/api/local/scan` | Read-only scan of the other agents' skill folders, with `existing` per row. |
| `POST /skills-manager/api/local/import` | `{ picks: [{ source, slug }] }` copies those skills into the managed store. |
| `POST /skills-manager/api/updates/check` | Re-read every origin and write `{ status, checkedAt, error }` per imported skill. |
| `POST /skills-manager/api/updates/apply` | `{ slugs: [...] }` backs up and replaces those skills; an empty array means every skill marked updatable. |
| `GET /skills-manager/api/registry/scan?ref=` | Scan a GitHub repository for installable skills. |
| `POST /skills-manager/api/registry/install` | `{ ref, slugs }` installs from the repository archive. |
| `POST /skills-manager/api/registry/remove` | `{ slug }` backs up and removes one imported skill. |

Every answer is `{ ok, state }` on success, `{ ok: false, error }` with a 4xx on
bad input. Writes are same-origin guarded. Imports and updates share one
exclusive lock, so two backups can never race for the same folder.

## Importing skills from other agents

The page shows a first-run notice when another agent already has skills.
**添加技能 → 本机扫描** lists every detected directory and one row per skill:

| Agent | Directory |
| --- | --- |
| CC Switch | `~/.cc-switch/skills` (or `~/.agents/skills` when its storage setting is `common`) |
| Claude Code | `~/.claude/skills` |
| Codex | `~/.codex/skills`, including `.system` |
| Gemini CLI | `~/.gemini/skills` |
| Grok Build | `~/.grok/skills` |
| OpenCode | `~/.config/opencode/skills` |
| Hermes | `~/.hermes/skills` |
| Pi | `~/.pi/agent/skills` |
| MiniMax Code | `~/.minimax/skills` |
| Copilot / CodeBuddy / WorkBuddy / Cursor | their own `skills/` folder |
| DSH user root | `~/.dsh/skills` (`.system` skipped) |
| Shared agents root | `~/.agents/skills` |

Config-directory overrides are respected (`CLAUDE_CONFIG_DIR`, `CODEX_HOME`,
`GEMINI_CLI_HOME`, `XDG_CONFIG_HOME`, `PI_CODING_AGENT_DIR`,
`MINIMAX_DATA_DIR`, `DSH_AGENTS_HOME`, `DSH_HOME`).

The scan is read-only. Import copies the whole skill folder into
`<dsh home>/skills-manager/skills/<name>/` in the standard layout (`SKILL.md` plus
support files); a flat `<name>.md` becomes `<name>/SKILL.md`. The source stays
untouched. A name that is already managed is skipped, never overwritten. Limits:
500 files, 2 MB per file, 20 MB per skill; symbolic-link loops and `..` paths are
refused.

## Updates

**检查更新** in the page header compares every imported skill with its origin by
SHA-256 over sorted relative paths and bytes:

- repository imports (`skills.sh` / GitHub) re-read the repository archive;
- local imports re-read the original folder or flat file — CC Switch's copy,
  Claude Code's copy, and so on.

A changed origin is marked **可更新**. **全部更新** replaces the managed folder
after backing it up to `<dsh home>/skills-manager/backups` (the newest five per
skill are kept). A deleted origin is reported as unavailable; a renamed skill is
refused and must be removed then re-imported. The .NET skills installed by
`dsh-dotnet-skills` are published through this manager but are not listed as an
install root and are updated by that plugin, not by this hash check.

> Upgrading from 1.0.x: the content hash format became more precise (path
> canonicalisation and skip rules). The first check after upgrading may mark
> previously imported skills **可更新** once; applying it re-copies the origin
> and keeps a backup.

## Third-party skills (skills.sh / GitHub)

The page can pull skills from the web. A skill on
[skills.sh](https://www.skills.sh/) is a folder with `SKILL.md` inside a public
GitHub repository, so the manager installs straight from the repository archive
(`codeload.github.com`) — no git, no npm, and nothing is executed: only files are
written into the managed store.

- **打开方式**：工具栏「添加技能」。输入 skills.sh 技能链接
  (`https://www.skills.sh/owner/repo/skill`)、GitHub 仓库链接，或 `owner/repo`；
  「扫描仓库」列出可安装的技能，「热门推荐」拉取 skills.sh 首页榜单。
- **分组**：安装后自动建 `skills.sh` → `<owner/repo>` 两级分组，技能默认
  `自动=关`，仍然按「分组开关 / 范围 / 每个会话的选择器」生效。
- **移除**：面板里的「移除」会删目录与登记，并在分组空了时把
  `skills.sh` 分组一起清掉。
- **防护**：技能名与 owner/repo 限定字符集；文件路径不允许 `..`、绝对路径、
  `node_modules`；单文件 ≤ 512 KB、单个技能 ≤ 4 MB / 200 个文件；不执行任何内容。
- **限制**：skills.sh 的 JSON API 需要 Vercel OIDC 令牌（本地桌面端无法签发），
  因此没有站内关键词搜索；浏览请在 skills.sh 上找好技能，再复制链接过来。
  「热门推荐」解析的是首页已经服务端渲染好的榜单链接，站点改版时可能失效。

## Skill usage after each turn

Every completed turn gets a small line under it listing the skills **that turn**
actually loaded — but only skills this plugin publishes (official DSH skills are
never listed), and nothing is rendered when the turn used none.

- The Host records it from Session events: a `tool/call` named `skill` is paired
  with its `tool/result`; only a **successful** load counts, so "unknown or no
  longer available" calls never show up.
- Records are per conversation and per turn, capped at 400 events, and kept in
  `<dsh home>/skills-manager/usage.json`.
- The row is a `conversation.chat.turnTail` entry, so it sits right above each
  turn's action row and follows the conversation theme.
- `GET /skills-manager/api/usage?sessionId=&turn=` answers
  `{ ok, names, counts, turns }`; `turn` is optional.

## Exporting the plugin

Two one-click routes produce the same archive:

- the manager page header has an **导出插件** button that downloads
  `dsh-skills-manager-<version>.zip` from `GET /api/export`;
- from the workspace: `node scripts/export.mjs [outDir]` writes the zip to
  `dist/` by default.

The zip contains only what a recipient needs — `package.json`, the patch, both
halves, `lib/`, `ui/` (with the vendored Anime.js), locales, the icon and the
README — plus a generated `INSTALL.zh.md` explaining installation. Tests,
screenshots and local scripts are left out. Entries are stored (no compression),
so the archive needs no build step and any unzip tool can open it.

Recipient flow: unzip, then **插件 → 添加插件 → choose the
`dsh-skills-manager` folder**, enable the row, refresh the page. Local installs
link the folder, so it has to stay where it was unzipped.

## Workspace skills

DSH's own filesystem provider discovers `<projectRoot>/.dsh/skills` and
`<projectRoot>/.agents/skills` from the per-agent preset layer, so a candidate in
this bundle's global layer can never win those names. The manager therefore mounts
a second provider **inside every preset's scope**: it is registered through a
scope built with the scope library from the running DSH installation
(`@deepseek-ai/dsh-scope`, resolved from `DSH_INSTALL_DIR`), so its candidates
outrank the shipped project roots by rank inside that layer.

That makes workspace skills first-class in the manager:

- they appear under their group (for example **飞书**) in the manager page and in
  the composer skill picker;
- **默认带入** and the per-conversation selection work exactly like other skills:
  a deselected or default-off workspace skill is published with both invocation
  flags off, which wins the name and removes it from that conversation's catalog
  while the shipped provider keeps its file;
- **启用/停用 remains a global file switch** (rename `SKILL.md` to
  `SKILL.md.disabled`), useful as the hard kill switch independent of any
  conversation;
- a file-disabled workspace skill is still published as a hidden candidate, so it
  never leaks back through the shipped provider.

Presets are mounted at plugin start; if the scope library is unavailable the
manager logs a warning and workspace skills fall back to file-switch-only control
(no per-chat selection).

## Naming used on the page

The page speaks about three independent switches (they used to be called
Enabled / Auto / Scope; the rename makes the picker interaction explicit):

- **启用 / 停用 (Enabled / Disabled)** — can the skill be used at all. Disabled
  means it never appears in any conversation and cannot be picked.
- **默认带入 (Default)** — whether a *new* chat ticks it by default. Existing chats
  keep their own selection.
- **工作区 (Workspace)** — where it applies: every workspace, one chosen
  workspace, or inherited from the group.

Each chip carries a tooltip with that sentence, and the page subtitle repeats the
legend, so the meaning does not depend on knowing the plumbing.

## Card board UI (Anime.js)

One page, no drill-down, no secondary menus:

- **In-place expansion**: every group is a card. Clicking anywhere on a collapsed
  card (name row, note, empty padding) grows it into a
  full-width region and pushes its neighbours aside (FLIP position animation plus
  an animated region height); its subgroups and skills appear inside that same
  card. Subgroup cards expand the same way, so the hierarchy nests in place.
- **Width and height move together**: the card tweens its width from the collapsed
  column width to the full row (and back) with the same duration and ease as the
  region height, so it grows and shrinks as one rectangle instead of dropping the
  height first and snapping the width at the end. The region keeps its final
  width during the tween and is clipped by the card, so the inner grid never
  re-columns mid-flight.
- **The hovered card floats, nothing around it**: group cards and skill cards share
  the same lifted state as the fan's floating card — translate up, slight scale,
  brand border, brand halo ring and a soft radial sheen — but the response is
  scoped to the card the pointer is over, within its own level. Expanded cards
  never respond (no border, no sheen, no tilt), so hovering a child cannot light
  up its parent, and pointing at an expanded region's blank space or header row
  moves nothing at all. Hovering also tilts that card a couple of degrees toward
  the pointer via the standalone `rotate`/`translate` CSS properties, which never
  fight the layout animation's `transform`; the tilt is dropped when the pointer
  leaves the cards, and reduced-motion skips it entirely.
- **One reflow per toggle**: an expanded card gives up its grid span at the start
  of a collapse (keeping its visual width inline), so the grid is measured once
  and a single FLIP pass compensates positions immediately. The previous version
  released the span when the height tween ended, which reflowed the grid a second
  time and made the cards below jitter. Region width stays frozen in both
  directions, so inner grids never re-column mid-animation.
- **The box moves first, the content follows**: expanding tweens width and height
  to their final size with everything inside still hidden (a growing empty shell);
  only when the height tween completes does the content render — action row, note
  and inner cards fade in from the first card to the last. Collapsing is the exact
  mirror: inner cards disappear in reverse order (last first, staggered), then the
  note and action row, and only after the final child has faded out (the region's
  opacity reaches 0) does width and height tween back to the collapsed size. Frame
  sampling: expand shows content first appearing at ~610 ms when the box already
  sits at its full 1110 × 130, collapse shows the last child gone at ~220 ms while
  the first width change only starts at ~300 ms.
- **One open card per level**: opening B starts collapsing the open sibling A at
  the same time, so the swap reads as one motion. Different levels stay
  independent — opening a subgroup keeps its parent open. “全部折叠” closes
  everything; there is no expand-all because it would contradict this rule.
- **120 fps engine**: `engine.fps = 120` on Anime.js v4. Actual smoothness is
  still bounded by the display refresh rate: a 60 Hz panel paints 60 frames, a
  120 Hz panel gets the full 120.
- **Controls on the name row**: a group's own controls (enable, auto, scope, all
  on/off, new subgroup, rename, move, delete) sit at the right end of the name
  row and only appear once the card is open, staggered in with Anime.js.
- **Drag to move**: every card shows a ⠿ grip on hover. Drag a skill or a
  group onto another group card to move it there; dropping on empty board space
  means the top level for groups and ungrouped for skills. Dropping a card on a
  skill card moves into that skill's group. Illegal targets (a group onto itself
  or one of its descendants) never highlight and never accept the drop. The drop
  calls the same `POST /api/move` endpoint as the batch bar and reports a toast.
- **Batch move starts from the group card**: a group's action row carries
  `批量移动…` and opens selection mode with that whole subtree already selected.
  Skill fans deliberately do not carry the entry. Selection mode turns every card
  into a checkbox row, and the card is its own select-all control: clicking a
  group card selects (or clears) that entire subtree — the group, its descendants
  and their skills — while clicking a skill card toggles just that skill. The
  chevron still expands a group without changing the selection. The bottom bar
  then moves everything selected into one target group; a group cannot enter its
  own subtree, and Escape leaves selection mode.
- **Skill cards open a narrow sector menu**: the circle centre is the card's own
  centre and the ring keeps a gap from the card, so it reads as a separate menu
  rather than a wing. Direction is chosen automatically: the eight directions are
  scored by how much room the whole sector (centre plus both edges) has before
  hitting the viewport edge, and the roomiest wins, with right preferred on a tie.
  Visually it follows the card language — brand-tinted translucent surface, soft
  inner-to-outer gradient, top-down sheen, hairline separators and a brighter outer
  rim. The menu has three actions (enable/disable, default, workspace) and slices
  are assigned top-to-bottom by screen position, so the order is identical no
  matter which direction the sector opens. The **whole slice is the hit area**:
  hovering anywhere inside highlights it, clicking anywhere inside runs it, and
  labels draw no background of their own (labels ignore pointer events; one
  geometric hit-test drives hover, cursor and clicks).
- **Submenus are a second ring, not a panel**: picking “Workspace” opens another
  annulus outside the first one. The outer ring is centred on the **clicked
  button's own centerline** (not on the first ring's axis), so the middle outer
  option lines up with the button that spawned it. The inner ring dims, its labels
  stop responding, and the trigger stays highlighted.
  The reveal is drawn rather than popped: a single brand line grows outward along
  the button's centerline until it reaches the outer edge of the second ring; then
  the part between the first ring's outer edge and the second ring's inner edge
  retracts, leaving a line across the new annulus only; then that line splits into
  two and sweeps left and right along the arc, painting the surface (gradient,
  slice separators, outline and rim appear inside the swept area because the ring
  is clipped by the moving wedge) until both ends stop exactly on the second
  ring's final edges; the guide lines fade and only then do the three labels
  render in, ordered by distance from the centerline.
  The whole draw runs in about 0.25s (extend 75ms, retract 53ms, sweep
  119ms) and the labels render right after it. While the outer ring is open,
  clicking anywhere outside it — including the dimmed inner ring or empty page —
  closes the whole fan in one click; Escape still steps back one ring at a time.
  Choosing “chosen workspace” floats a compact path field beside the sector
  instead of opening a dialog. Clicking back inside the inner ring, clicking empty
  space or pressing Escape collapses only the outer ring; Escape again closes the
  fan. Every applied change ends with a small toast, so a no-visible-change case
  (e.g. “follow parent” resolving to the same workspace) still confirms it saved.
- **The card floats with the fan**: a clone of the source card lifts at the circle
  centre (original hidden) and, together with the whole sector, follows the
  pointer — the sector translates and rotates a few degrees around the circle
  centre, the card tilts on its own centre. A single rAF loop damps towards the
  pointer target, so the motion is a soft sway rather than a jitter.
- **Motion** comes from [Anime.js](https://animejs.com/documentation) v4, vendored
  as `ui/vendor/anime.esm.min.js` (116 KB, taken from the npm tarball's
  `dist/bundles/anime.esm.min.js`). No CDN, no bundler, no runtime download; the
  plugin serves the file through its own static route, so it works offline.
- `prefers-reduced-motion` collapses every animation to its final state.
- Editing (create/rename/move/delete/scope) uses small modals; the skills.sh
  importer is a sheet so the board stays visible behind it.

## Tests

```powershell
$env:ELECTRON_RUN_AS_NODE = "1"
& $env:DSH_NODE_EXECUTABLE test\tree.mjs     # inheritance, scope matching, effective sets
& $env:DSH_NODE_EXECUTABLE test\apply.mjs    # discovery, API, bulk, per-conversation selection
& $env:DSH_NODE_EXECUTABLE test\registry.mjs # third-party intake + hostile-input guards
& $env:DSH_NODE_EXECUTABLE test\usage.mjs    # per-turn skill usage, successful loads only
```

`registry.mjs` is offline by default; `DSH_REGISTRY_LIVE=1` adds one real
repository scan.
