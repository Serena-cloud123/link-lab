# 国赛 Day 14 · 模拟评审访问与提交

## 当天目标

以评委视角检查公开仓库、README 与附件，确认评审可以一键复现；确认最终提交版本在各材料之间一致，并记录提交凭证的位置。

## 开工核对

- 主仓库 `D:\ago\link` 在 Day 13 收工后工作区干净，main 与 origin/main 一致，最新提交 `76a3ab8`（国赛两份 PDF 重导）。
- 远程仓库 `https://github.com/Serena-cloud123/link-lab` 为 Public，默认分支 main。国赛 20 个提交已全部推送。
- 赛制要求：仓库公开或提供访问权限；演示视频 MP4 1080p 5—8 分钟且含至少 2 分钟 AI 协同过程；技术文档 PDF ≤30 页；Prompt 链至少 3 条核心迭代的完整原始对话与整理稿。
- Day 10 已在 `bb4847f` 的独立副本实测过引导实验路线（1 分 02 秒，浏览器操作段）。本次需在最终提交 `76a3ab8` 上重新做一遍模拟评审。

## 模拟评审：从公开仓库复现（12-26）

环境：Windows，Node v24.21.0（`C:\Program Files\nodejs`，本机默认 PATH 的 node 为 22.23.4，低于 README 要求的 >=24，复现时需确保 PATH 用 Node 24），npm 11.19.0，Git 2.55.0。

| 步骤 | 命令/操作 | 实测结果 |
| --- | --- | --- |
| 克隆 | `git clone --depth 1 https://github.com/Serena-cloud123/link-lab.git` 到 `D:\ago\link-repro-day14` | 退出码 0，10.0 秒；HEAD 为 `76a3ab8` |
| 仓库检查 | `git ls-files` 检索 `node_modules`、`dist`、`*.db`、`.env` | 0 处命中，克隆干净；共 148 个文件；`.git` 约 6.9 MB |
| 安装 | `npm.cmd ci` | 退出码 0，29.8 秒；新增 215 个依赖包，审计提示 4 项 vulnerabilities（见下方说明） |
| 数据隔离 | 启动前 `apps/api/data/link-lab.db` 不存在 | 首次启动后自动生成 36,864 字节独立数据库 |
| API | `npm.cmd run dev:api`，`curl http://127.0.0.1:3001/health` | 返回 `{"status":"ok","service":"@link-lab/api"}` |
| Web | `npm.cmd run dev:web`，`curl http://127.0.0.1:5173/` | HTTP 200，页面标题「链路实验室」 |
| 代理 | 通过 5173 代理读取 `/api/runs` | 返回空列表 `{"runs":[]}` |
| 引擎即时推演 | `POST /api/evaluations`（O 开、T 有、D1+D3） | 返回 pathResults A/B、alertCount 2、8 条事件，与固定期望一致 |
| 引导实验保存 | `POST /api/guided-learning`：首次预测 no、证据 B5（eventIndex 7）、迁移问答 yes/no | 返回 201；同一 submissionId 重复提交返回 200 且记录 id 相同，未重复落库 |
| 引导记录回看 | `GET /api/guided-learning/{id}` | 首次预测 `no`、有效证据 `B5`（stepId B5、outcome data-arrived）、迁移两问反馈均为 correct |
| 列表 | `GET /api/guided-learning` | 返回 1 条记录 |

说明：`npm ci` 输出里的 4 项 vulnerabilities 为 npm 对 devDependencies 工具的例行提示；Day 11 全仓回归时的 `npm audit` 为 0 项漏洞（冻结提交 `30c5509` 当时口径），本次未复跑 `npm audit --json` 逐项核对。评审看到该提示时可按 README 的测试与审计命令自行复验。

复现结束后已关闭本次启动的 API（PID 2688）与 Web（PID 22908）进程。`D:\ago\link-repro-day14` 作为复现产物保留，未删除。

## 提交材料一致性核对

| 材料 | 位置 | 核对结果 |
| --- | --- | --- |
| 公开仓库 | `https://github.com/Serena-cloud123/link-lab`，main = `76a3ab8` | 匿名访问 200，公开；77 个提交、20 个国赛提交 |
| 1080p 演示视频 | `D:\ago\国赛录屏素材\_1080p\演示视频(国赛)_1080p.mp4` | 1920×1080、30 fps、467 秒、14,010 帧、H.264、无音轨、296 MB；正在提交 |
| 字幕 | `docs/国赛录像/国赛演示字幕.srt`（仓库内） | 82 条，00:00:06—00:07:31，无重叠，无短于 1 秒条目 |
| 技术文档 PDF | `deliverables/国赛_技术文档.pdf` | 19 页（≤30），含八条 Prompt 链口径、`30c5509`、182 项测试 |
| 作品介绍 PDF | `deliverables/国赛_作品介绍.pdf` | 11 页，含 4 张国赛界面截图与链 08 行 |
| Prompt 链 | `evidence/iterations/` | 省赛 01—04、国赛 05—08 原始导出与整理稿齐全；国赛 3 条以上完整链满足 |
| README 复现指南 | `README.md` | 环境要求 Node 24+、双终端启动、独立数据库、验收路线均与 `76a3ab8` 一致 |

## 评审入口文案（提交时使用）

- 作品题：链路实验室（AI 驱动的高交互教育与可视化｜从预测到验证）
- 仓库：`https://github.com/Serena-cloud123/link-lab`
- 复现命令：`git clone https://github.com/Serena-cloud123/link-lab.git` → `npm.cmd ci` → `npm.cmd run dev:api` → 第二个终端 `npm.cmd run dev:web` → 打开 `http://127.0.0.1:5173`
- 视频：1080p 成片（7 分 47 秒），AI 协同段约 2 分 33 秒
- 附件：国赛技术文档 PDF（19 页）、国赛作品介绍 PDF（11 页）

## 提交记录（12-26）

- 已于 2026-12-26 中午在赛事页面完成提交，页面显示提交成功。
- 作品编号：**#1179**；收集表：AI创新应用挑战赛 · 国赛作品收集；赛道：AI创新应用挑战赛。
- 提交内容三项：
  - 完整作品文件链接（网盘）：`https://pan.baidu.com/s/11SZutEDg0GUrZYLU4BAs_w?pwd=p3gf`，提取码 `p3gf`（对应 `链路实验室_国赛提交材料.zip`，20.4 MB）；
  - 作品介绍文档在线链接：`https://github.com/Serena-cloud123/link-lab/blob/main/deliverables/国赛_作品介绍.pdf`（11 页）；
  - 演示视频地址：`https://www.bilibili.com/video/BV12rSVzxEiZ`（7 分 47 秒，1080p）。
- 提交方式：首次提交；剩余待交：全部已提交。页面提示截止前可再次进入修改，以最后一次提交为准；截止时间为 **12-27 15:00**。
- 提交成功页截图由参赛者保存于仓库外：`D:\ago\提交成功记录.png`，不写入 Git。

## 收尾与状态

- 本日只做模拟评审、材料核对与提交，未改动代码、规则引擎与冻结文件。
- 提交前三项链接复测：网盘分享页可打开（需提取码），GitHub 作品介绍 PDF 匿名访问 200，B 站视频公开可见。
- 仓库 `main` = `75cc748`（本地与远程一致）；提交材料包 `D:\ago\链路实验室_国赛提交材料.zip` 已上传网盘。
- 如官网接受外挂字幕，可附 `docs/国赛录像/国赛演示字幕.srt`；最终提交以画面内嵌字幕为准。
- 公开仓库仍为 `https://github.com/Serena-cloud123/link-lab`；提交后未再改动仓库内容，如后续有修改会作为新提交保留。
