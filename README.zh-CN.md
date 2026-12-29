# Setup Agore

<p align="center">
  <a href="https://github.com/agore-dev/setup-agore/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/agore-dev/setup-agore/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://github.com/agore-dev/setup-agore/releases"><img alt="Release" src="https://img.shields.io/github/v/release/agore-dev/setup-agore"></a>
  <a href="https://github.com/agore-dev/setup-agore/blob/main/LICENSE"><img alt="License" src="https://img.shields.io/github/license/agore-dev/setup-agore"></a>
  <a href="https://github.com/agore-dev/setup-agore/actions/workflows/codeql.yml"><img alt="CodeQL" src="https://github.com/agore-dev/setup-agore/actions/workflows/codeql.yml/badge.svg"></a>
</p>

<p align="center"><a href="./README.md">English</a> · <a href="./README.zh-CN.md">简体中文</a></p>

用于安装 [Agore](https://github.com/agore-dev/agore) CLI 及其插件的 GitHub Action，提供 SHA-256 校验、确定性缓存，以及 `agore skill lint` 注解用的 problem matcher。

```yaml
- uses: actions/checkout@v4
- uses: agore-dev/setup-agore@v0
  with:
    version: latest
    plugins: |
      skill
      eval
- run: agore skill lint --strict
```

`@v0` 跟踪最新的 `0.x` 版本，由发布工作流自动更新。如果采用 OpenSSF Scorecard 等更严格的供应链策略，请将 Action 固定到完整的 commit SHA（例如 `agore-dev/setup-agore@<full-sha> # v0.1.0`），并由 Dependabot 保持更新。

该 Action 是独立的 TypeScript 打包产物（`dist/index.js` + `dist/post.js`），因此使用方仓库无需构建步骤，也无需安装运行时 `node_modules`。

> **运行时：** `action.yml` 使用 `using: node24`。GitHub 托管运行器已内置 Node 24；自托管运行器需要使用支持 Node 24 的 Actions runner 版本。

## 输入

| 输入 | 默认值 | 说明 |
| --- | --- | --- |
| `version` | `latest` | 要安装的 `agore` CLI 版本。支持 `latest`、`1`、`0.4`、`0.4.2`，并兼容前导 `v`（`v0.4.2`）。 |
| `plugins` | `""` | 要安装的插件列表，可使用逗号分隔或多行写法。支持 `name`、`name@version`、`- ` 列表前缀、`#` 注释，以及特殊值 `none`（跳过所有插件）。留空时安装 `config` 中 `plugins:` 声明的插件。 |
| `config` | `agore.yaml` | `agore.yaml` 的路径。当 `plugins` 为空时作为插件来源回退；当 `plugins` 中的某个插件未指定版本时，用于继承版本约束。`skill:`、`eval:` 等未知字段会被忽略。 |
| `github-token` | `${{ github.token }}` | 用于 GitHub Releases API 请求的令牌，可避免限流并读取私有仓库。公开仓库可留空，此时使用未认证客户端。公开 Release 资产始终不携带 `Authorization` 请求头下载。 |
| `cache` | `true` | 使用 `@actions/cache` 缓存已下载的 `agore` 和插件二进制文件。 |
| `problem-matcher` | `true` | 注册内置的 problem matcher，用于 `agore skill lint` 诊断。Action 的 post 步骤会在作业结束时将其移除。 |

## 输出

| 输出 | 说明 |
| --- | --- |
| `version` | 解析并安装的 `agore` 精确版本，不带前导 `v`（例如 `0.2.0`）。 |
| `plugins` | 已解析插件版本的 JSON 对象，例如 `{"eval":"0.2.1","skill":"0.4.2"}`。 |
| `cache-hit` | 还原了插件缓存时为 `true`，否则为 `false`。 |

所有输出、日志和缓存键都使用不带 `v` 的规范版本号。

## 插件输入语法

GitHub Actions 的输入都是字符串，因此 `plugins` 支持逗号分隔和/或多行写法：

```yaml
# 逗号分隔
- uses: agore-dev/setup-agore@v0
  with:
    plugins: skill, eval
```

```yaml
# 多行并固定版本
- uses: agore-dev/setup-agore@v0
  with:
    plugins: |
      skill
      eval@0.2
```

```yaml
# 为方便起见，会去掉列表前缀和注释
- uses: agore-dev/setup-agore@v0
  with:
    plugins: |
      # 一次安装多个插件
      - skill        # 检查并打包 skill
      - eval@0.2.1   # 评测 Agent、模型、skill 与 MCP
```

- 重复的插件只安装一次；以最后一个版本约束为准。
- 使用 `plugins: none` 时只安装 `agore`，即使 `agore.yaml` 中声明了插件。
- 省略 `plugins`（或留空）时，安装 `agore.yaml` 中 `plugins:` 列出的插件。
- `plugins` 中未指定版本的插件会继承 `agore.yaml` 中已有的版本固定：
  `plugins: skill` 搭配 `agore.yaml` 中的 `- skill@0.4` 会安装 `agore-skill@0.4`；否则解析为 `latest`。
- 官方短名称：
  - `skill` -> `agore-dev/agore-skill`（二进制 `agore-skill`）
  - `eval` -> `agore-dev/agore-eval`（二进制 `agore-eval`）
- 第三方插件使用 `<owner>/<repo>` 规范，例如 `acme/agore-foo@1`。

### `agore.yaml`

`agore` CLI 的规范格式将 `plugins:` 声明为有序的插件规范列表。这是 `agore plugin add` 写入、`agore plugin sync` 读取的主要格式：

```yaml
version: 1

project:
  name: my-skills

workspace:
  base: main

plugins:
  - skill@0.4
  - eval@0.2
  # - acme/agore-foo@1

# 由 agore-skill 管理，本 Action 会忽略。
skill:
  lint:
    strict: true

# 由 agore-eval 管理，本 Action 会忽略。
eval:
  model: mock
```

流式列表写法 `plugins: [skill, eval]`（或 `plugins: [skill@0.4, eval@0.2]`）是等价的 YAML，同样可用。每个条目可以是 `name` 或 `name@version`，未指定版本时默认约束为 `latest`。

为保持向后兼容，本 Action 也接受 `plugins:` 的映射写法：

```yaml
plugins:
  skill: "0.4"
  eval: "0.2"
  # acme/agore-foo: "1"
```

请优先使用列表写法：`agore` CLI 只读写列表语法，映射写法仅作为本 Action 兼容接受的替代格式。

如果 `agore.yaml` 不存在或没有 `plugins:` 字段，Action 会输出一条提示信息并只安装 `agore`。缺少 `config` 不会报错。

## 版本解析

请求的版本会针对仓库的 GitHub Releases 解析，标签可带或不带前导 `v`（`v0.4.2` 或 `0.4.2`）：

| 约束 | 解析结果 |
| --- | --- |
| 空 / `latest` | 最高的稳定版本 |
| `1` | 最高的 `1.x.x` 稳定版本 |
| `0.4` | 最高的 `0.4.x` 稳定版本 |
| `0.4.2` | 精确的 `0.4.2` 版本 |
| `0.4.0-rc.1` | 精确的预发布版本 |

草稿版本始终被忽略。除非显式请求精确的预发布版本，否则预发布版本会被忽略。

## Release 资产与 SHA-256 校验

Action 会按以下命名动态匹配 Linux、macOS 和 Windows 上 `x64`/`amd64`/`x86_64` 与 `arm64`/`aarch64` 的 Release 资产：

- `agore-skill_0.4.2_linux_amd64.tar.gz`
- `agore-eval_0.2.1_Linux_x86_64.tar.gz`（GoReleaser 默认命名）
- `agore-skill_0.4.2_Darwin_arm64.tar.gz`
- `agore-skill_0.4.2_Windows_x86_64.zip`

支持 `.tar.gz`/`.tgz` 和 `.zip` 归档。每次 Release 下载都会在解压前用发布包的 `checksums.txt` 校验。如果缺少 `checksums.txt`、归档条目缺失，或 SHA-256 不一致，Action 会失败关闭，绝不进行解压。

资产下载采用公开优先策略：Action 先尝试不带 `Authorization` 请求头访问 `browser_download_url`，因此公开 Release 可直接下载，不消耗 GitHub REST API 速率限制。如果 `browser_download_url` 不存在，或返回 HTTP 401、403、404，且存在令牌和 API 资产 URL，则回退到 API 资产 URL，并携带 `Accept: application/octet-stream` 与 `Authorization: Bearer <token>`。重定向由 Action 手动跟随，不会将 `Authorization` 请求头转发给重定向后的主机。

## 安装布局与 `PATH`

`agore` 通过 `@actions/tool-cache` 安装到运行器工具缓存中，其目录会被加入 `PATH`。

插件安装到 Agore 托管布局中，并且每个版本目录也会加入 `PATH`，因此两种插件调用方式都可用：

| 平台 | 布局 |
| --- | --- |
| Unix | `${XDG_DATA_HOME:-~/.local/share}/agore/plugins/<name>/<version>/agore-<name>` |
| Windows | `%LOCALAPPDATA%\agore\plugins\<name>\<version>\agore-<name>.exe` |

因此在后续 `run:` 步骤中，以下两种形式均可使用：

```yaml
- run: agore skill lint --strict
- run: agore-skill lint --strict
- run: agore eval eval eval.yaml
- run: agore-eval eval eval.yaml
```

Action 不定义自定义的 `AGORE_*` 环境变量，只使用标准的 `GITHUB_TOKEN` 输入、通过 `core.addPath` 设置的 `PATH`，以及标准 XDG / 操作系统数据目录。

## 缓存

当 `cache: true` 时：

- 首先通过快速的 Releases API 调用解析所有插件版本。
- 确定性的插件缓存键为 `setup-agore-v1-${platform}-${arch}-${sorted name@exactVersion pairs}`，例如 `setup-agore-v1-linux-x64-eval@0.2.1_skill@0.4.2`。
- `@actions/cache` 会还原托管插件目录。未命中时，所有插件通过 `Promise.all` 并行下载、校验并解压，然后保存到缓存。
- `cache-hit` 反映插件缓存是否被还原（`true`）还是重新下载（`false`）。
- 解析出的 `agore` CLI 版本也会以自己的版本化键缓存，并在运行器工具缓存中不存在时跨作业复用。

## Problem matcher

当 `problem-matcher: true`（默认值）时，Action 会注册 `matchers/agore-skill.json`，将 `agore skill lint` 的诊断转换为工作流注解。它同时支持行式诊断，以及 `agore-skill lint` 在非 TTY 的 CI 日志中输出的真实圆角 Unicode 表格。

行式诊断：

```text
<file>:<line>:<col>: <severity> <CODE>: <message>
<file>:<line>: <severity> <CODE>: <message>
```

例如 `SKILL.md:12:5: error SPEC-001: bad frontmatter` 会在 `SKILL.md` 的第 12 行第 5 列生成错误注解，规则代码为 `SPEC-001`。

表格行包含 `Skill`、`Rule`、`Severity`、`File` 和 `Message` 五列。例如包含 `demo-skill`、`SPEC-001`、`Error`、`skills/demo-skill/SKILL.md` 和 `missing description` 的一行，会在 `skills/demo-skill/SKILL.md` 上生成规则代码为 `SPEC-001`、消息为 `missing description` 的错误注解。表格行不包含行号，因此生成文件级注解。

匹配器定义使用互不重复的 owner（`agore-skill-coded`、`agore-skill-plain` 和 `agore-skill-table`）。Action 的 `post` 脚本会逐一输出 `::remove-matcher owner=<name>::`，在作业结束时清理全部匹配器。

## 示例：`agore skill` CI

```yaml
name: Skill CI

on:
  pull_request:
  push:
    branches: [main]

permissions:
  contents: read

jobs:
  lint:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0

      - uses: agore-dev/setup-agore@v0
        with:
          version: "0.2"
          plugins: skill

      - name: Inspect changed skills
        if: github.event_name == 'pull_request'
        run: agore skill inspect --changed

      - name: Lint changed skills
        if: github.event_name == 'pull_request'
        run: agore skill lint --changed --strict

      - name: Lint all skills
        if: github.event_name == 'push'
        run: agore skill lint --strict
```

内置的 problem matcher 会直接在拉取请求差异上标注 lint 错误和警告。

## 示例：`agore eval` 安全 PR 报告（两个工作流）

评测拉取请求时经常需要运行不受信任的 PR 代码。请让该工作流保持只读且不携带密钥，将结果作为 artifact 上传，再由另一个从默认分支运行、拥有写权限的 `workflow_run` 工作流发布检查结果和 PR 评论。

### 1. 拉取请求工作流（不受信任，只读）

```yaml
# .github/workflows/agore-eval.yml
name: agore-eval

on: pull_request

permissions:
  contents: read
  security-events: write

jobs:
  eval:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4

      - uses: agore-dev/setup-agore@v0
        with:
          version: latest
          plugins: eval@0.2

      - name: Inspect
        continue-on-error: true
        run: agore eval inspect eval.yaml --format sarif -o agore-eval.sarif

      - name: Upload SARIF
        if: always()
        continue-on-error: true
        uses: github/codeql-action/upload-sarif@v4
        with:
          sarif_file: agore-eval.sarif

      - name: Evaluate
        run: agore eval eval eval.yaml --out runs --quiet

      - name: Upload run artifacts
        if: always()
        uses: actions/upload-artifact@v4
        with:
          name: agore-eval-report
          path: runs/
          retention-days: 7
```

### 2. 报告工作流（受信任，默认分支，写权限）

```yaml
# .github/workflows/agore-eval-report.yml
name: agore-eval report

on:
  workflow_run:
    workflows: ["agore-eval"]
    types: [completed]

permissions:
  contents: read
  checks: write
  pull-requests: write

concurrency:
  group: agore-eval-report-${{ github.event.workflow_run.head_branch }}
  cancel-in-progress: true

jobs:
  report:
    if: github.event.workflow_run.event == 'pull_request'
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with:
          ref: ${{ github.event.repository.default_branch }}

      - uses: actions/download-artifact@v4
        with:
          name: agore-eval-report
          run-id: ${{ github.event.workflow_run.id }}
          github-token: ${{ secrets.GITHUB_TOKEN }}
          path: artifact/runs

      - uses: agore-dev/setup-agore@v0
        with:
          version: latest
          plugins: eval@0.2

      - name: Gate
        env:
          GITHUB_TOKEN: ${{ secrets.GITHUB_TOKEN }}
        run: agore eval ci gate --runs-dir artifact/runs --policy .agore/gate.yaml

      - name: Comment
        env:
          GITHUB_TOKEN: ${{ secrets.GITHUB_TOKEN }}
        run: agore eval ci comment --runs-dir artifact/runs
```

PR 工作流永远不会获得写权限或密钥。`workflow_run` 工作流检出受信任的默认分支，下载 PR 运行产生的 artifact，并仅将 `GITHUB_TOKEN` 用于 Agore gate 检查和 PR 评论。请保持评测工作流中的 `--out`（`runs`）与报告工作流中的 `--runs-dir`（`artifact/runs`）和上传的 artifact 路径一致。

## 开发

需要 Node.js 24 和 npm。

```bash
npm ci
npm run lint        # ESLint
npm run typecheck   # tsc --noEmit
npm test            # Vitest 单元测试
npm run build       # 使用 esbuild 打包 dist/index.js 与 dist/post.js
npm run check       # 校验已提交的 dist/ 与全新构建一致
npm run all         # lint + typecheck + test + check
```

`dist/index.js` 和 `dist/post.js` 会被提交，因为 GitHub Actions 直接执行这些打包文件。如果 `npm run build` 使 `dist/` 产生差异，CI 会失败。本地工具链、提交规范和拉取请求检查清单参见 [CONTRIBUTING.md](CONTRIBUTING.md)。

## 发布

推送匹配 `v*.*.*` 的语义化版本标签会运行 [`.github/workflows/release.yml`](.github/workflows/release.yml)：

1. 使用 `npm ci && npm run check` 校验已提交的打包产物。
2. 创建 GitHub Release 并自动生成发布说明。
3. 将对应的主版本标签（例如 `v0.1.0` 对应 `v0`，`v1.2.3` 对应 `v1`）移动到本次发布的提交。

## 贡献

欢迎贡献。请先阅读 [CONTRIBUTING.md](CONTRIBUTING.md)；所有拉取请求都必须通过 `npm run all`，并保持已提交的 `dist/` 打包产物同步。

## 安全

请通过 GitHub 私有安全公告报告漏洞，不要创建公开 Issue：参见 [SECURITY.md](SECURITY.md)。

## 变更日志

所有显著变更记录在 [CHANGELOG.md](CHANGELOG.md)（Keep a Changelog 格式）。

## 许可证

Apache-2.0。参见 [LICENSE](LICENSE)。
