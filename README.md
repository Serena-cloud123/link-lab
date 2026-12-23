# 链路实验室

面向网安初学者的攻防因果教学沙盘：通过改变初始条件和防御措施，理解校园报名数据泄露路径为何成立或被阻断。

## 国赛版 · 从预测到验证

学生从首页进入「开始三分钟引导实验」，先回答「开启告警后，是否仍有请求到达模拟数据？」，再看同条件对照、选择事件证据，最后换一组配置验证自己的理解。一次保存后可在学习记录中回看首次预测、有效证据和迁移反馈。自由实验可从顶部「沙盘工作台」进入。

国赛功能冻结提交：`30c5509`。全仓测试共 15 个测试文件、182 项通过（web 94 / api 65 / engine 23），详见 [国赛 Day 11 日志](docs/国赛_Day11_全仓回归与版本冻结.md)。

### 首次启动（Windows PowerShell）

准备 Node.js 24 或以上版本、npm 和 Git。以下命令从一个新的父目录开始，依赖由锁文件安装，无需配置密钥。

```powershell
git clone https://github.com/Serena-cloud123/link-lab.git
cd link-lab
npm.cmd ci
npm.cmd run dev:api
```

等 API 在 3001 端口监听后，保持终端打开。在**第二个终端**进入同一个克隆目录的根目录，运行：

```powershell
npm.cmd run dev:web
```

打开 http://127.0.0.1:5173 。Vite 将请求转发到本机 3001 端口。两个端口均需可用。新克隆默认在自身的 `apps/api/data/link-lab.db` 创建独立数据库。结束时分别在两个终端按 Ctrl+C。

### 引导实验验收路线

1. 首页点「开始三分钟引导实验」，选「不会」并提交预测。
2. 查看同条件对照。关闭告警为 0 条，开启告警为 2 条，两组的 A、B 都到达模拟数据。
3. 在开启告警组的证据列表选 B5「数据到达」，再点 A2 浏览告警。观察画布和当前事件随选择更新。
4. 在迁移题用预设 B、D1 和 D3，告警选「会」、到达选「不会」，提交后核对两项反馈。
5. 点「保存本次学习记录」，看到保存成功后进入「学习记录」，打开刚保存的引导记录。核对首次预测为「不会」、有效证据仍为 B5、迁移两问均正确。

### 开发与验证材料

- [Prompt 链索引](evidence/README.md) 收录省赛 01–04、国赛引导实验 05–07 的原始对话及整理稿；链 06、07 已入库，国赛 Day 9、Day 11 的 Trae 原始对话尚待导出，现有每日日志保留；Day 10 由 Codex 更新 README 并实测，证据见当日日志。
- [国赛 Day 9 试玩与修后复验](docs/国赛_Day09_交互检查与轻量试玩.md)；[国赛 Day 10 干净目录复现](docs/国赛_Day10_干净目录复现.md)；[国赛 Day 11 全仓回归与版本冻结](docs/国赛_Day11_全仓回归与版本冻结.md)。
- 省赛技术 PDF、作品介绍及原复现数据分别见 `deliverables/` 与 [省赛 Day 18 记录](docs/Day18_最终版复现.md)，省赛 PDF 原件保留。国赛版已导出为 [国赛技术文档 PDF](deliverables/国赛_技术文档.pdf)（19 页）和 [国赛作品介绍 PDF](deliverables/国赛_作品介绍.pdf)（11 页）。

## 学习目标

1. 判断一条攻击路径继续推进需要哪些条件。
2. 区分“检测到请求”和“阻断了请求”。
3. 解释阻断一条路径后，为什么仍可能存在另一条路径。

## 自由工作台体验路线

1. 场景介绍页 → 进入沙盘工作台 → 选预设 A
2. 防御全关，点击「运行当前配置」或「运行不加防御的对照」
3. 画布上方查看整轮摘要，例如 `推演完成｜路径 A 已到达 · 路径 B 已到达 · 告警 0 条`，再播放下标 0—7，逐步读每一步的条件检查理由
4. 开 D1 自动重跑，看路径 A 在哪一步被拒、残余路径引用哪些条件
5. 对照基线与干预的差异；切换预设会清空已开启的防御，需要点击「运行当前配置」重新运行
6. **先保存本次运行，再答三题并提交学习记录**——答题区需要一条已保存的运行才能提交
7. 学习记录页打开该记录回放，再点「核对当前版本」

回放只读库中旧快照，不重新推演；核对是在版本一致时主动重算，两者不是同一个动作。

## 模型边界

只建模一个虚构校园报名场景、两条预设路径、三种防御和两个初始条件。推演结果只适用于这些已建模路径，不代表真实系统的安全结论。不执行真实攻击。本工具是入门引路，不替代动手实操。

## 核对局限

历史记录只保存场景版本号，未保存场景内容摘要。因此「核对当前版本」只能比较版本号并用当前场景重算，不能证明当时的场景内容与现在逐字相同。版本不一致时不做重算，旧记录仍可只读回放。


## 阅读顺序

1. docs/需求边界.md
2. docs/动画白名单.md
3. docs/工作台草图.md
4. docs/访谈笔记.md

## 环境与依赖清单

| 项 | 版本 |
| --- | --- |
| 操作系统 | Windows 11（开发与复现均在此环境实测） |
| Node.js | v24.21.0（package.json 要求 >=24.0.0） |
| npm | 11.19.0 |
| Git | 2.53.0.windows.2 |

依赖按 npm workspaces 分为四个包，业务依赖只按 contracts → engine → API → web 单向传递。完整锁定版本见 package-lock.json，复现时用 npm ci 安装，不用 npm install。

| 包 | 运行时依赖 | 开发依赖 |
| --- | --- | --- |
| packages/contracts | 无 | 无 |
| packages/engine | @link-lab/contracts | vitest |
| apps/api | @link-lab/contracts、@link-lab/engine、fastify | @types/node、vitest |
| apps/web | @link-lab/contracts、@xyflow/react、react、react-dom | @testing-library/*、@types/react*、@vitejs/plugin-react、jsdom、vite、vitest |
| 根 | 无 | typescript |

apps/web 不声明 @link-lab/engine 依赖，源码中也没有对它的导入，因此前端在工程上无法调用规则引擎，「前端不重算成败」由依赖结构保证，不是纪律要求。

## 环境变量模板

后端不需要任何密钥即可完整运行。环境变量模板为 apps/api/.env.example：

    Copy-Item apps\api\.env.example apps\api\.env

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| PORT | 3001 | 后端监听端口 |
| DATABASE_PATH | apps/api/data/link-lab.db | SQLite 文件位置；相对路径以仓库根为基准，目录自动创建 |

.env 不进入版本库。不创建 .env 也能运行，此时使用上表默认值。
## 运行方法

环境：Node.js v24.21.0，npm 11.19.0，Git 2.53.0.windows.2。使用 Node 内置 `node:sqlite`，无 ORM。数据库默认落在 `apps/api/data/link-lab.db`，目录自动创建，`src` 启动与 `dist` 启动指向同一文件；可用 `DATABASE_PATH` 覆盖（相对路径以仓库根为基准）。

开发启动使用本文开头的两个终端。以下是额外的工程校验命令，在仓库根目录执行：

```powershell
npm.cmd run build
npm.cmd run typecheck
npm.cmd test
```

### 省赛历史复现（Day 18 实测）

- 验收提交：fb87729
- 环境：Node v24.21.0、npm 11.19.0；本次 npm 缓存为热（Day 14 那次为冷缓存，两者仅构建与运行段可比）
- 克隆（含下载）：1 分 38.7 秒
- npm ci：13.3 秒；npm run build：27.7 秒
- 克隆到构建完成合计（T1）：2 分 20.1 秒
- 启动 API 与 Web 到页面可交互（T2a）：1 分 2.4 秒
- 按省赛自由沙盘体验路线走完七步，含逐事件阅读与三题作答（T2b）：3 分 21.4 秒
- 完整流程总计（含下载）：8 分 25.9 秒；不含下载：6 分 47.2 秒
- 纯机器段（npm ci + build + test + 起服务 + 重启收尾，不含克隆与七步人工阅读）：约 3 分 16 秒
- 克隆后 apps/api/data/link-lab.db 不存在，首次启动自动创建空库
- 干净目录测试结果与主仓库一致：web 66、api 48、engine 23，合计 137 项通过
- 上述 8 分 25.9 秒是该次成功流程的实测值，含当次克隆下载；首次克隆曾连接重置后重试，另一遍较慢的数据（14 分 26.7 秒）仍保留在 docs/Day18_最终版复现.md。**不能据此承诺任何机器任何网络都在 10 分钟内完成**；机器段稳定在 3 分半左右，人工阅读与克隆下载是主要波动来源

构建产物模式（运行 `dist` 里的入口）：

```powershell
npm run build
npm start --workspace @link-lab/api
```

后端健康检查：

```powershell
Invoke-RestMethod http://127.0.0.1:3001/health
```

预期：`{"status":"ok","service":"@link-lab/api"}`。

读取固定场景：

```powershell
Invoke-RestMethod http://127.0.0.1:3001/api/scenarios/campus-registration
```

运行一次推演（A-101：O 开、T 有、D1+D3）：

```powershell
Invoke-RestMethod -Method Post http://127.0.0.1:3001/api/evaluations -ContentType 'application/json' -Body '{"scenarioId":"campus-registration","conditions":{"O":"open","T":"granted"},"defenses":["D1","D3"]}'
```
保存一次推演（A-101：O 开、T 有、D1+D3）：

```powershell
$body = @{
  scenarioId = "campus-registration"
  conditions = @{ O = "open"; T = "granted" }
  defenses = @("D1", "D3")
} | ConvertTo-Json -Depth 8

$saved = Invoke-RestMethod -Method Post `
  -Uri http://127.0.0.1:3001/api/runs `
  -ContentType 'application/json' `
  -Body $body

$saved.id
$saved.explanation
```

预期：`pathResults` 为 A `blocked`、B `reached`，`alertCount` 为 2，`events` 共 8 条。

非法输入（缺字段、非法值、重复防御、多余字段）返回 400，不进入引擎。

可选环境变量：复制 `apps/api/.env.example` 为 `apps/api/.env`。`.env` 不进入版本库。

## 目录结构

| 路径 | 职责 |
| --- | --- |
| `scenarios` | 场景静态定义（JSON） |
| `apps/web` | React + TypeScript + Vite 前端：场景介绍、沙盘工作台、学习记录三页；含首页引导实验、七节点画布与事件下标驱动的流线、工作台整轮摘要、O/T 两档滑块与三防御、同条件基线与干预对比、三题与学习记录、引导实验只读回看、版本核对 |
| `apps/api` | Node.js + TypeScript + Fastify 后端：健康检查、固定场景、即时推演、运行保存与读取、工作台学习记录、引导实验保存/列表/详情、显式核对；SQLite 无 ORM |
| `packages/contracts` | 前后端共享契约类型 |
| `packages/engine` | 确定性规则引擎（路径 A/B、`evaluateRun` 与 32 组验收已实现） |

已实现：国赛三分钟引导实验（首次预测、同条件对照、证据选择与定位、迁移两问、保存与只读回看）；工作台整轮摘要与自由实验；场景介绍、工作台、学习记录三页；七步学习闭环；运行保存；历史列表、只读回放与同版本显式核对；三题含迁移题。未实现：P2 最少新增措施分析、外部模型 API 的一句话解释、账号体系与多场景。构建产物写入各自 `dist/`，数据库与 `dist/` 均不进入版本库。