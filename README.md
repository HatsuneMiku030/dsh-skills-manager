# Skills 管理 · dsh-skills-manager

统一管理所有非官方技能：自动扫描本机其他 agent 的技能目录（CC Switch、Claude Code、Codex、Gemini CLI 等）一键导入，按内容哈希检查并更新，树形分组、全局/工作区范围、按对话生效、批量操作、从 skills.sh / GitHub 导入，并带一个卡片式管理页和输入框里的「技能」选择器。

One place to manage every non-official skill in DeepSeek Harness: scan the skill folders other agents already use (CC Switch, Claude Code, Codex, Gemini CLI and more), import them in the standard folder layout, keep them updated by content hash, group them in an unlimited-depth tree, scope them globally or per workspace, switch them per conversation, batch-move them, and import from skills.sh / GitHub — plus a card-board manager page and a composer skill picker.

## 截图

![管理页：分组卡片、批量选择、扇形操作菜单](docs/manager-page.png)

![对话框里的「技能」选择器（默认全部折叠）](docs/picker-dark.png)

![分组/技能的扇形操作菜单](docs/fan-redesign.png)

## 功能

- 本机扫描：读取 `~/.cc-switch/skills`（CC Switch 的主副本；切换成通用目录时读 `~/.agents/skills`）、`~/.claude/skills`、`~/.codex/skills`（含 `.system`）、`~/.gemini/skills`、`~/.grok/skills`、`~/.config/opencode/skills`、`~/.hermes/skills`、`~/.pi/agent/skills`、`~/.minimax/skills`、`~/.dsh/skills` 等；支持目录技能和单文件 `<name>.md`。只读扫描，导入时复制到托管目录，原目录不动
- 更新：按 SHA-256 内容哈希比对来源（GitHub 仓库或本机来源目录），有变化才标记「可更新」；支持单个/全部更新，更新前自动备份到 `~/.dsh/skills-manager/backups`
- 无限层级分组树：启用 / 默认带入 / 范围（全局或某个工作区），逐层继承
- 对话级选择：输入框里的「技能」选择器默认全部折叠，点分组展开、点勾选框选整组
- 批量操作：批量移动、全部启用/停用；卡片拖拽调整分组
- 导入：从 skills.sh / GitHub 仓库扫描安装第三方技能
- 工作区技能：`.agents/skills`、`.dsh/skills` 自动发现，可按对话勾选或用文件开关整体停用
- 导出：页面「导出插件」一键打包分发给别人

## 安装

### 从 npm（推荐，支持一键更新）

在 DeepSeek Harness 的 **插件 → 添加插件** 中输入包名：

```text
@hatsunemiku030/dsh-skills-manager
```

或者命令行：

```sh
dsh plugin --profile desktop add @hatsunemiku030/dsh-skills-manager
```

安装后在插件列表打开对应开关；之后每次发版，插件页的 **刷新** 会显示 **Update available**，点 **Update** 即可升级。

### 从源码 / 本地目录

```sh
git clone https://github.com/HatsuneMiku030/dsh-skills-manager.git
dsh plugin --profile desktop add ./dsh-skills-manager/bundle
```

也可以解压发行包后，在 **插件 → 添加插件** 选择解压出来的 `bundle` 文件夹（本地安装是链接安装，之后不要移动或删除它）。

要求 DeepSeek Harness **0.3.0-rc.2** 起的 0.3.x 同系列版本（`engines.dsh` 会在安装时检查；已在 0.3.0-rc.2 实测）。仍在用 DSH 0.2.x 的话请先留在 1.1.0。

## 开发

没有构建步骤，纯 JavaScript。

```sh
npm install      # 安装测试用的 devDependencies
npm test         # 运行测试
npm run pack:check
```

## 发布

见 [RELEASING.md](RELEASING.md)。核心流程：改版本号 → `git tag v<version>` → 推送 tag → GitHub Actions 自动发布到 npm。

## 许可证

MIT。第三方组件与上游材料见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。

---

[![](https://img.shields.io/badge/powered_by-dsh-4D6BFE?style=flat-square&logo=deepseek&logoColor=white)](https://github.com/deepseek-ai/deepseek-harness)
