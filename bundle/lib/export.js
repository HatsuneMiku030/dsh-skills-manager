/**
 * One-click export of this bundle as a distributable zip.
 *
 * The archive contains only the files a recipient needs (no docs, tests, or
 * personal data), plus an `INSTALL.zh.md` explaining the two installation ways.
 * Zip entries are stored (method 0) so no compression dependency is needed; the
 * bundle is text plus one vendored minified library, so the size is fine.
 *
 * @module dsh-skills-manager/export
 */

import { readFile, readdir, stat } from 'node:fs/promises'
import { join, sep } from 'node:path'
import { buildZip } from './zip.js'

const TOP = 'dsh-skills-manager'

/** Files and directories the exported archive keeps. */
const INCLUDE = [
  'package.json',
  'index.js',
  'client.js',
  'cordis.patch.yml',
  'icon.svg',
  'README.md',
  'lib',
  'ui',
  'locale',
]

/** Every file under one include entry, as archive-relative paths. */
async function collect(root, entry, out) {
  const full = join(root, entry)
  let info
  try {
    info = await stat(full)
  } catch {
    return
  }
  if (info.isDirectory()) {
    for (const child of await readdir(full)) await collect(root, join(entry, child), out)
    return
  }
  if (!info.isFile()) return
  out.push({ path: `${TOP}/${entry.split(sep).join('/')}`, file: full })
}

/** Installation notes placed inside the archive. */
export function installNote(version, at = new Date()) {
  const date = `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')}`
  return `# 安装说明 · Skills 管理（dsh-skills-manager ${version}）

这是一个 DeepSeek Harness 插件（bundle），导出于 ${date}。

## 装之前

- 需要 DeepSeek Harness **0.3.0-rc.2** 起的 0.3.x 同系列版本（已在 0.3.0-rc.2 实测）；版本差异较大时插件可能加载失败。
- 插件自带技能管理功能，但**技能本身**需要你自己准备：
  - 工作区里的 \`.agents/skills\`、\`.dsh/skills\` 会被自动发现；
  - 「添加技能 → 本机扫描」会读取 CC Switch、Claude Code、Codex、Gemini CLI 等 agent 的目录，勾选后复制到托管目录（原目录不动）；
  - 也可以在「添加技能 → skills.sh / GitHub」里从仓库安装；
  - 导入后点页面顶部「检查更新」，按内容哈希比对来源；更新前自动备份到 \`~/.dsh/skills-manager/backups\`；
  - \`dotnet\` 分组来自 dotnet-skills 插件，没装它时该分组为空。
- 分组树、每个对话的选择、使用记录都存在各人自己的 \`~/.dsh/skills-manager/\`，不会随包带过来。

## 安装（桌面版，推荐）

1. 解压本压缩包，得到一个 \`dsh-skills-manager\` 文件夹（**放一个长期不动的目录**，本地安装是链接安装，删掉文件夹插件就失效）。
2. 打开 DeepSeek Harness → **插件** → **添加插件** → 选择这个文件夹。
3. 在插件列表里找到「Skills 管理」，打开开关。
4. **刷新一次页面**（客户端部分要重新加载）。
5. 左侧栏出现「Skills 管理」入口；输入框左侧出现「技能」选择器。

如果界面里找不到「添加插件」，可以在 DSH 对话里让它执行：把本文件夹的绝对路径传给 \`plugin_manager\` 的 \`install_bundle\`。

## 安装（命令行）

\`\`\`sh
dsh plugin --profile desktop add /绝对路径/dsh-skills-manager
\`\`\`

## 卸载

插件页里关掉开关或移除即可；技能文件与分组数据保留在 \`~/.dsh/\` 下，不会删除。

## 说明

- 「工作区技能」由 DSH 自带发现发布，本插件通过 preset 作用域接管：可以按对话勾选，也可以用文件开关（\`SKILL.md\` → \`SKILL.md.disabled\`）整体停用。
- 若 DSH 版本不匹配导致插件不启用，先升级到对应版本再试。
`
}

/**
 * Build the downloadable archive for the running bundle.
 * @param root - the bundle directory.
 * @param version - package version for the install note.
 * @returns The zip bytes.
 */
export async function exportPluginZip(root, version) {
  const list = []
  for (const entry of INCLUDE) await collect(root, entry, list)
  const entries = []
  for (const item of list) {
    entries.push({ path: item.path, data: await readFile(item.file) })
  }
  const note = installNote(version)
  entries.push({ path: `${TOP}/INSTALL.zh.md`, data: Buffer.from(note, 'utf8') })
  return buildZip(entries)
}

/** Read the bundle version for a stable file name. */
export async function bundleVersion(root) {
  try {
    const manifest = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'))
    return typeof manifest.version === 'string' ? manifest.version : '0.0.0'
  } catch {
    return '0.0.0'
  }
}
