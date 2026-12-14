import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within
} from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PathEvent, RunInput, RunResult, Scenario } from "@link-lab/contracts";
import App from "../src/App";

vi.mock("../src/api", () => ({
  fetchScenario: vi.fn(),
  postEvaluation: vi.fn(),
  saveGuidedLearning: vi.fn(),
  saveRun: vi.fn(),
  listRuns: vi.fn(),
  getRun: vi.fn(),
  getLearningQuestions: vi.fn(),
  saveLearning: vi.fn(),
  getRunLearning: vi.fn(),
  verifyRun: vi.fn(),
  listGuidedLearning: vi.fn(),
  getGuidedLearning: vi.fn()
}));

import {
  fetchScenario,
  getLearningQuestions,
  getRunLearning,
  listGuidedLearning,
  listRuns,
  postEvaluation,
  saveGuidedLearning
} from "../src/api";

type MockFn = ReturnType<typeof vi.fn>;
const fetchScenarioMock = fetchScenario as unknown as MockFn;
const postEvaluationMock = postEvaluation as unknown as MockFn;
const saveGuidedLearningMock = saveGuidedLearning as unknown as MockFn;
const listRunsMock = listRuns as unknown as MockFn;
const getLearningQuestionsMock = getLearningQuestions as unknown as MockFn;
const getRunLearningMock = getRunLearning as unknown as MockFn;
const listGuidedLearningMock = listGuidedLearning as unknown as MockFn;

/** 受控的 pending Promise，用于模拟迟到响应。 */
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const scenarioFixture: Scenario = {
  id: "campus-registration",
  version: 1,
  title: "校园活动报名数据泄露（虚构）",
  boundary: "边界说明",
  nodes: [],
  paths: [
    { id: "A", label: "路径 A", steps: [] },
    { id: "B", label: "路径 B", steps: [] }
  ],
  initialConditions: {
    O: { label: "诊断页面对普通账号开放", options: ["open", "closed"] },
    T: { label: "服务令牌持有报名明细读取权限", options: ["granted", "revoked"] }
  },
  defenses: {
    D1: { label: "修复管理导出接口权限检查", blocksPath: "A" },
    D2: { label: "收紧服务令牌权限", blocksPath: "B" },
    D3: { label: "记录到达敏感接口的请求", alerts: true }
  },
  presets: [
    {
      id: "A",
      label: "预设 A：O 开 T 有",
      conditions: { O: "open", T: "granted" }
    },
    {
      id: "B",
      label: "预设 B：O 关 T 有",
      conditions: { O: "closed", T: "granted" }
    }
  ]
};

const reachedPaths = [
  { pathId: "A" as const, outcome: "reached" as const },
  { pathId: "B" as const, outcome: "reached" as const }
];
const baselineResult: RunResult = {
  events: [],
  pathResults: reachedPaths,
  alertCount: 0
};
/**
 * 预设 A + D3 的真实事件顺序：A1/A2(告警)/A3(到达)/B1/B2/B3/B4(告警)/B5(到达)。
 * 证据题只读取这份开启告警组的结果。
 */
const alertEvents: PathEvent[] = [
  {
    eventIndex: 0,
    pathId: "A",
    stepId: "A1",
    fromNodeId: "N1",
    toNodeId: "N2",
    outcome: "passed",
    conditionChecks: []
  },
  {
    eventIndex: 1,
    pathId: "A",
    stepId: "A2",
    fromNodeId: "N2",
    toNodeId: "N3",
    outcome: "passed",
    conditionChecks: [],
    alert: {
      defenseId: "D3",
      interfaceNodeId: "N3",
      reason: "请求到达敏感接口 N3，D3 已记录告警"
    }
  },
  {
    eventIndex: 2,
    pathId: "A",
    stepId: "A3",
    fromNodeId: "N3",
    toNodeId: "N7",
    outcome: "data-arrived",
    conditionChecks: [
      {
        id: "D1",
        actualValue: false,
        satisfied: true,
        reason: "D1 未开启，请求继续前往报名明细"
      }
    ]
  },
  {
    eventIndex: 3,
    pathId: "B",
    stepId: "B1",
    fromNodeId: "N1",
    toNodeId: "N2",
    outcome: "passed",
    conditionChecks: []
  },
  {
    eventIndex: 4,
    pathId: "B",
    stepId: "B2",
    fromNodeId: "N2",
    toNodeId: "N4",
    outcome: "passed",
    conditionChecks: [
      {
        id: "O",
        actualValue: "open",
        satisfied: true,
        reason: "诊断页面对普通账号开放，可继续访问"
      }
    ]
  },
  {
    eventIndex: 5,
    pathId: "B",
    stepId: "B3",
    fromNodeId: "N4",
    toNodeId: "N5",
    outcome: "passed",
    conditionChecks: []
  },
  {
    eventIndex: 6,
    pathId: "B",
    stepId: "B4",
    fromNodeId: "N5",
    toNodeId: "N6",
    outcome: "passed",
    conditionChecks: [],
    alert: {
      defenseId: "D3",
      interfaceNodeId: "N6",
      reason: "请求到达敏感接口 N6，D3 已记录告警"
    }
  },
  {
    eventIndex: 7,
    pathId: "B",
    stepId: "B5",
    fromNodeId: "N6",
    toNodeId: "N7",
    outcome: "data-arrived",
    conditionChecks: [
      {
        id: "T",
        actualValue: "granted",
        satisfied: true,
        reason: "服务令牌持有报名明细读取权限"
      },
      {
        id: "D2",
        actualValue: false,
        satisfied: true,
        reason: "D2 未开启，服务令牌权限未收紧"
      }
    ]
  }
];
const alertResult: RunResult = {
  events: alertEvents,
  pathResults: reachedPaths,
  alertCount: 2
};
/** 预设 B + D1/D3 的固定验收响应：A2 告警，A3/B2 拒绝，两路均阻断。 */
const migrationResult: RunResult = {
  alertCount: 1,
  pathResults: [
    {
      pathId: "A",
      outcome: "blocked",
      firstBlockedStepId: "A3",
      blockedReason: "D1 已开启，管理导出接口拒绝请求"
    },
    {
      pathId: "B",
      outcome: "blocked",
      firstBlockedStepId: "B2",
      blockedReason: "诊断页面对普通账号关闭，访问被拒绝"
    }
  ],
  events: [
    {
      eventIndex: 0,
      pathId: "A",
      stepId: "A1",
      fromNodeId: "N1",
      toNodeId: "N2",
      outcome: "passed",
      conditionChecks: []
    },
    {
      eventIndex: 1,
      pathId: "A",
      stepId: "A2",
      fromNodeId: "N2",
      toNodeId: "N3",
      outcome: "passed",
      conditionChecks: [],
      alert: {
        defenseId: "D3",
        interfaceNodeId: "N3",
        reason: "请求到达敏感接口 N3，D3 已记录告警"
      }
    },
    {
      eventIndex: 2,
      pathId: "A",
      stepId: "A3",
      fromNodeId: "N3",
      toNodeId: "N7",
      outcome: "rejected",
      conditionChecks: [
        {
          id: "D1",
          actualValue: true,
          satisfied: false,
          reason: "D1 已开启，管理导出接口拒绝请求"
        }
      ]
    },
    {
      eventIndex: 3,
      pathId: "B",
      stepId: "B1",
      fromNodeId: "N1",
      toNodeId: "N2",
      outcome: "passed",
      conditionChecks: []
    },
    {
      eventIndex: 4,
      pathId: "B",
      stepId: "B2",
      fromNodeId: "N2",
      toNodeId: "N4",
      outcome: "rejected",
      conditionChecks: [
        {
          id: "O",
          actualValue: "closed",
          satisfied: false,
          reason: "诊断页面对普通账号关闭，访问被拒绝"
        }
      ]
    },
    {
      eventIndex: 5,
      pathId: "B",
      stepId: "B3",
      fromNodeId: "N4",
      toNodeId: "N5",
      outcome: "skipped",
      conditionChecks: []
    },
    {
      eventIndex: 6,
      pathId: "B",
      stepId: "B4",
      fromNodeId: "N5",
      toNodeId: "N6",
      outcome: "skipped",
      conditionChecks: []
    },
    {
      eventIndex: 7,
      pathId: "B",
      stepId: "B5",
      fromNodeId: "N6",
      toNodeId: "N7",
      outcome: "skipped",
      conditionChecks: []
    }
  ]
};
/** 另一份模拟响应：两项实际结论与事件依据都必须随之改变。 */
const alternateMigrationResult: RunResult = {
  alertCount: 0,
  pathResults: reachedPaths,
  events: [
    {
      eventIndex: 2,
      pathId: "A",
      stepId: "A3",
      fromNodeId: "N3",
      toNodeId: "N7",
      outcome: "data-arrived",
      conditionChecks: []
    },
    {
      eventIndex: 7,
      pathId: "B",
      stepId: "B5",
      fromNodeId: "N6",
      toNodeId: "N7",
      outcome: "data-arrived",
      conditionChecks: []
    }
  ]
};
const SUMMARY_TEXT = "告警从 0 条变为 2 条，A、B 都仍到达模拟数据。";
const EVIDENCE_PROMPT = "请选择一条能证明仍有请求到达模拟数据的事件。";
const MIGRATION_ALERT_QUESTION = "是否会出现告警？";
const MIGRATION_ARRIVAL_QUESTION = "是否仍有请求到达模拟数据？";

function fixtureResult(input: RunInput): RunResult {
  if (input.presetId === "B") return migrationResult;
  return input.defenses.length === 0 ? baselineResult : alertResult;
}

async function openGuided() {
  render(<App />);
  await screen.findByText("进入沙盘工作台");
  fireEvent.click(
    screen.getByRole("button", { name: "开始三分钟引导实验" })
  );
  await screen.findByRole("heading", { name: "三分钟引导实验" });
}

function selectAndSubmit() {
  fireEvent.click(screen.getByRole("radio", { name: "会" }));
  fireEvent.click(screen.getByRole("button", { name: "提交预测" }));
}

/** 完成预测与对照，停在证据题。 */
async function reachEvidence() {
  await openGuided();
  selectAndSubmit();
  await screen.findByText(SUMMARY_TEXT);
}

/** 证据反馈区（aria-label="证据反馈"，role="status"）。 */
function evidenceFeedback() {
  return screen.getByLabelText("证据反馈");
}

function migrationRegion() {
  return screen.getByRole("region", { name: "迁移题" });
}

function migrationRadio(
  question: "alert" | "arrival",
  answer: "会" | "不会"
) {
  const questionText =
    question === "alert" ? MIGRATION_ALERT_QUESTION : MIGRATION_ARRIVAL_QUESTION;
  return within(screen.getByRole("group", { name: questionText })).getByRole(
    "radio",
    { name: answer }
  );
}

function answerMigration(alert: "会" | "不会", arrival: "会" | "不会") {
  fireEvent.click(migrationRadio("alert", alert));
  fireEvent.click(migrationRadio("arrival", arrival));
}

/** 首次选出有效证据 A3，解锁迁移题。 */
async function unlockMigration() {
  await reachEvidence();
  fireEvent.click(screen.getByRole("button", { name: /#2 · 路径 A · A3/ }));
  await screen.findByRole("region", { name: "迁移题" });
}

async function reachMigrationFeedback(
  alert: "会" | "不会" = "不会",
  arrival: "会" | "不会" = "不会"
) {
  await unlockMigration();
  answerMigration(alert, arrival);
  fireEvent.click(
    within(migrationRegion()).getByRole("button", {
      name: "提交迁移判断"
    })
  );
  await screen.findByLabelText("迁移反馈");
}

describe("引导实验 · 入口与预测", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    fetchScenarioMock.mockResolvedValue(scenarioFixture);
    postEvaluationMock.mockImplementation((input: RunInput) =>
      Promise.resolve(fixtureResult(input))
    );
    listRunsMock.mockResolvedValue([]);
    listGuidedLearningMock.mockResolvedValue([]);
    getLearningQuestionsMock.mockResolvedValue([]);
    getRunLearningMock.mockResolvedValue(null);
  });

  it("从首页进入实验，顶部导航保持三项", async () => {
    await openGuided();

    expect(
      screen.getByRole("button", { name: "场景介绍" })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "沙盘工作台" })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "学习记录" })
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "引导实验" })
    ).not.toBeInTheDocument();

    expect(
      screen.getByRole("button", { name: "返回首页" })
    ).toBeInTheDocument();
    expect(
      screen.getByText("开启告警后，是否仍有请求到达模拟数据？")
    ).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "会" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "不会" })).toBeInTheDocument();
  });

  it("提交预测前不发起推演请求", async () => {
    await openGuided();

    fireEvent.click(screen.getByRole("radio", { name: "会" }));

    expect(postEvaluationMock).not.toHaveBeenCalled();
    expect(screen.queryByText(SUMMARY_TEXT)).not.toBeInTheDocument();
    expect(screen.queryByText(EVIDENCE_PROMPT)).not.toBeInTheDocument();
  });

  it("提交后锁定首次预测", async () => {
    await openGuided();

    expect(
      screen.getByRole("button", { name: "提交预测" })
    ).toBeDisabled();

    selectAndSubmit();

    expect(screen.getByText("你的预测：会")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "预测已提交" })
    ).toBeDisabled();
    expect(screen.getByRole("radio", { name: "会" })).toBeDisabled();

    fireEvent.click(screen.getByRole("radio", { name: "不会" }));
    expect(screen.getByText("你的预测：会")).toBeInTheDocument();

    // 等待同条件推演落定，避免测试结束后仍有挂起的状态更新。
    await screen.findByText(SUMMARY_TEXT);
  });

  it("成功对照：两次同条件请求与教学总结", async () => {
    await openGuided();
    selectAndSubmit();

    await screen.findByText(SUMMARY_TEXT);

    expect(postEvaluationMock).toHaveBeenCalledTimes(2);
    const calls = postEvaluationMock.mock.calls as Array<[RunInput]>;
    for (const [input] of calls) {
      expect(input).toMatchObject({
        scenarioId: "campus-registration",
        presetId: "A",
        conditions: { O: "open", T: "granted" }
      });
    }
    const defenseSets = calls.map(([input]) => input.defenses);
    expect(defenseSets).toEqual(expect.arrayContaining([[], ["D3"]]));

    expect(screen.getByText("基线：关闭告警 · 当前：开启告警")).toBeInTheDocument();
    expect(
      screen.getByText(/基线告警 0 条 → 当前告警 2 条/)
    ).toBeInTheDocument();
    const summary = screen.getByText(SUMMARY_TEXT);
    const comparison = screen.getByLabelText("同条件对比");
    expect(
      summary.compareDocumentPosition(comparison) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
  });

  it("快速连点只触发一轮", async () => {
    await openGuided();

    fireEvent.click(screen.getByRole("radio", { name: "会" }));
    const submit = screen.getByRole("button", { name: "提交预测" });
    fireEvent.click(submit);
    fireEvent.click(submit);

    await screen.findByText(SUMMARY_TEXT);
    expect(postEvaluationMock).toHaveBeenCalledTimes(2);
  });

  it("失败重试：保留预测、新增两次调用、旧轮次迟到响应不覆盖", async () => {
    // 第一组（无防御基线）先失败；第二组（D3）保持等待，模拟上一轮的迟到响应。
    const oldD3Pending = deferred<RunResult>();
    let baselineCount = 0;
    let d3Count = 0;
    postEvaluationMock.mockImplementation((input: RunInput) => {
      if (input.defenses.length === 0) {
        baselineCount += 1;
        if (baselineCount === 1) {
          return Promise.reject(new Error("基线请求失败"));
        }
        return Promise.resolve(baselineResult);
      }
      d3Count += 1;
      if (d3Count === 1) {
        return oldD3Pending.promise;
      }
      return Promise.resolve(alertResult);
    });

    await openGuided();
    selectAndSubmit();

    // 首轮：基线失败 → 错误提示，但预测仍然保留。
    await screen.findByText(/推演失败：基线请求失败/);
    expect(screen.getByText("你的预测：会")).toBeInTheDocument();
    expect(postEvaluationMock).toHaveBeenCalledTimes(2);

    // 重试：新增两次调用（共 4 次），并展示成功对照。
    fireEvent.click(screen.getByRole("button", { name: "重试" }));
    await screen.findByText(SUMMARY_TEXT);
    expect(postEvaluationMock).toHaveBeenCalledTimes(4);
    expect(screen.queryByText(/推演失败/)).not.toBeInTheDocument();

    // 让上一轮尚未完成的 D3 响应此时才返回，断言不覆盖重试结果。
    await act(async () => {
      oldD3Pending.resolve(alertResult);
    });
    await waitFor(() =>
      expect(screen.getByText(SUMMARY_TEXT)).toBeInTheDocument()
    );
    expect(screen.queryByText(/推演失败/)).not.toBeInTheDocument();
  });

  it("退出后旧响应不影响重新进入", async () => {
    // 本轮两个请求都保持 pending，退出后再让其返回。
    const pending = deferred<RunResult>();
    postEvaluationMock.mockReturnValue(pending.promise);

    await openGuided();
    selectAndSubmit();
    await screen.findByText("正在运行两组同条件推演…");

    fireEvent.click(screen.getByRole("button", { name: "返回首页" }));
    await screen.findByText("进入沙盘工作台");

    fireEvent.click(
      screen.getByRole("button", { name: "开始三分钟引导实验" })
    );
    await screen.findByRole("heading", { name: "三分钟引导实验" });

    // 此时才让上一轮的响应返回。
    await act(async () => {
      pending.resolve(alertResult);
    });

    // 重新进入后应是干净的初始状态：未选预测、提交按钮禁用、无对照、无错误。
    expect(screen.getByRole("radio", { name: "会" })).not.toBeChecked();
    expect(screen.getByRole("radio", { name: "不会" })).not.toBeChecked();
    expect(
      screen.getByRole("button", { name: "提交预测" })
    ).toBeDisabled();
    expect(screen.queryByText("你的预测：")).not.toBeInTheDocument();
    expect(screen.queryByText(/同条件对比/)).not.toBeInTheDocument();
    expect(screen.queryByText(EVIDENCE_PROMPT)).not.toBeInTheDocument();
    expect(screen.queryByText(/推演失败/)).not.toBeInTheDocument();
  });

  it("两条数据到达事件分别可作为有效证据", async () => {
    await reachEvidence();

    fireEvent.click(screen.getByRole("button", { name: /#2 · 路径 A · A3/ }));
    expect(screen.getByLabelText("证据反馈")).toHaveTextContent(
      "这是有效证据"
    );

    fireEvent.click(screen.getByRole("button", { name: /#7 · 路径 B · B5/ }));
    expect(screen.getByLabelText("证据反馈")).toHaveTextContent(
      "这是有效证据"
    );
  });

  it("错选告警或其他事件后可以改选正确证据", async () => {
    await reachEvidence();

    // 告警事件：只说明检测到请求，引导继续寻找数据到达事件。
    fireEvent.click(screen.getByRole("button", { name: /#1 · 路径 A · A2/ }));
    expect(evidenceFeedback()).toHaveTextContent(
      "这条事件说明检测到了请求。请再找一条显示数据已到达的事件。"
    );

    // 普通事件：提示结论有限。
    fireEvent.click(screen.getByRole("button", { name: /#3 · 路径 B · B1/ }));
    expect(evidenceFeedback()).toHaveTextContent(
      "这条事件支持的结论有限。请再找一条显示数据已到达的事件。"
    );

    // 改选正确证据后可恢复有效反馈。
    fireEvent.click(screen.getByRole("button", { name: /#2 · 路径 A · A3/ }));
    expect(evidenceFeedback()).toHaveTextContent("这是有效证据");
  });

  it("选择事件同步更新画布锚点与事件说明，且不新增推演请求", async () => {
    await reachEvidence();
    expect(postEvaluationMock).toHaveBeenCalledTimes(2);

    // 原生 button 可获得焦点，键盘可选中。
    const a2 = screen.getByRole("button", { name: /#1 · 路径 A · A2/ });
    a2.focus();
    expect(a2).toHaveFocus();
    fireEvent.click(a2);
    expect(
      screen.getByText("当前事件：路径 A · A2 · 请求进入下一步（模拟）")
    ).toBeInTheDocument();
    expect(screen.getByText("#1 · 路径 A · A2")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /#2 · 路径 A · A3/ }));
    expect(
      screen.getByText("当前事件：路径 A · A3 · 数据到达")
    ).toBeInTheDocument();
    expect(screen.getByText("#2 · 路径 A · A3")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /#7 · 路径 B · B5/ }));
    expect(
      screen.getByText("当前事件：路径 B · B5 · 数据到达")
    ).toBeInTheDocument();
    expect(screen.getByText("#7 · 路径 B · B5")).toBeInTheDocument();

    expect(postEvaluationMock).toHaveBeenCalledTimes(2);
  });

  it("首次有效证据前隐藏迁移题，解锁后切错证据仍保留答案", async () => {
    await reachEvidence();
    expect(
      screen.queryByRole("region", { name: "迁移题" })
    ).not.toBeInTheDocument();

    // 告警事件与普通事件都不能解锁。
    fireEvent.click(screen.getByRole("button", { name: /#1 · 路径 A · A2/ }));
    fireEvent.click(screen.getByRole("button", { name: /#3 · 路径 B · B1/ }));
    expect(
      screen.queryByRole("region", { name: "迁移题" })
    ).not.toBeInTheDocument();

    // B5 也是有效证据；首次选对后永久解锁到本轮结束。
    fireEvent.click(screen.getByRole("button", { name: /#7 · 路径 B · B5/ }));
    await screen.findByRole("region", { name: "迁移题" });
    answerMigration("不会", "不会");

    fireEvent.click(screen.getByRole("button", { name: /#2 · 路径 A · A3/ }));
    fireEvent.click(screen.getByRole("button", { name: /#1 · 路径 A · A2/ }));
    fireEvent.click(screen.getByRole("button", { name: /#3 · 路径 B · B1/ }));

    expect(migrationRegion()).toBeInTheDocument();
    expect(migrationRadio("alert", "不会")).toBeChecked();
    expect(migrationRadio("arrival", "不会")).toBeChecked();
    expect(migrationRadio("alert", "不会")).toBeEnabled();
    expect(postEvaluationMock).toHaveBeenCalledTimes(2);
  });

  it("两问都回答后才可提交，提交前零迁移请求且无解析", async () => {
    await unlockMigration();
    const submit = within(migrationRegion()).getByRole("button", {
      name: "提交迁移判断"
    });
    expect(submit).toBeDisabled();
    expect(
      migrationRegion().querySelector(".migration-config")
    ).toHaveTextContent(
      "本题配置：预设 B · O 关闭 · T 有权限 · 防御 D1、D3"
    );
    expect(migrationRegion()).not.toHaveTextContent("预设 B：O 关 T 有");
    expect(migrationRegion().textContent?.match(/O 关闭/g)).toHaveLength(1);
    expect(migrationRegion().textContent?.match(/T 有权限/g)).toHaveLength(1);
    expect(migrationRegion().textContent?.match(/防御 D1、D3/g)).toHaveLength(1);

    fireEvent.click(migrationRadio("alert", "不会"));
    expect(submit).toBeDisabled();
    expect(postEvaluationMock).toHaveBeenCalledTimes(2);

    fireEvent.click(migrationRadio("arrival", "不会"));
    expect(submit).toBeEnabled();
    expect(postEvaluationMock).toHaveBeenCalledTimes(2);
    expect(screen.queryByLabelText("迁移反馈")).not.toBeInTheDocument();
    expect(screen.queryByText(/告警总数：/)).not.toBeInTheDocument();
  });

  it("提交参数、连点和固定响应的一对一错逐项反馈", async () => {
    await unlockMigration();
    answerMigration("不会", "不会");
    const submit = within(migrationRegion()).getByRole("button", {
      name: "提交迁移判断"
    });
    fireEvent.click(submit);
    fireEvent.click(submit);

    await screen.findByLabelText("迁移反馈");
    expect(postEvaluationMock).toHaveBeenCalledTimes(3);
    const calls = postEvaluationMock.mock.calls as Array<[RunInput]>;
    expect(calls[2][0]).toEqual({
      scenarioId: "campus-registration",
      presetId: "B",
      conditions: { O: "closed", T: "granted" },
      defenses: ["D1", "D3"]
    });
    expect(migrationRadio("alert", "不会")).toBeChecked();
    expect(migrationRadio("alert", "不会")).toBeDisabled();
    expect(migrationRadio("arrival", "不会")).toBeChecked();
    expect(migrationRadio("arrival", "不会")).toBeDisabled();

    const alertFeedback = within(screen.getByLabelText("告警判定"));
    expect(alertFeedback.getByText("你的答案：不会")).toBeInTheDocument();
    expect(alertFeedback.getByText("推演结果：会")).toBeInTheDocument();
    expect(alertFeedback.getByText("判定：回答错误")).toBeInTheDocument();
    expect(alertFeedback.getByText("告警总数：1 条")).toBeInTheDocument();
    expect(
      alertFeedback.getByText(/#1 · 路径 A · A2 · 请求到达敏感接口 N3/)
    ).toBeInTheDocument();

    const arrivalFeedback = within(screen.getByLabelText("到达判定"));
    expect(arrivalFeedback.getByText("你的答案：不会")).toBeInTheDocument();
    expect(arrivalFeedback.getByText("推演结果：不会")).toBeInTheDocument();
    expect(arrivalFeedback.getByText("判定：回答正确")).toBeInTheDocument();
    expect(
      arrivalFeedback.getByText(/事件依据：#2 · A3 · 已拒绝/)
    ).toBeInTheDocument();
    expect(
      arrivalFeedback.getByText(/事件依据：#4 · B2 · 已拒绝/)
    ).toBeInTheDocument();
    expect(
      arrivalFeedback.getByText(/阻断原因：D1 已开启/)
    ).toBeInTheDocument();
    expect(
      arrivalFeedback.getByText(/阻断原因：诊断页面对普通账号关闭/)
    ).toBeInTheDocument();

    // 迁移反馈独立于前面的对照与证据，二者仍可回看。
    expect(screen.getByText(SUMMARY_TEXT)).toBeInTheDocument();
    expect(screen.getByText(EVIDENCE_PROMPT)).toBeInTheDocument();
  });

  it("另一份模拟响应会改变两项判定和事件依据", async () => {
    postEvaluationMock.mockImplementation((input: RunInput) =>
      Promise.resolve(
        input.presetId === "B"
          ? alternateMigrationResult
          : fixtureResult(input)
      )
    );
    await unlockMigration();
    answerMigration("不会", "会");
    fireEvent.click(
      within(migrationRegion()).getByRole("button", {
        name: "提交迁移判断"
      })
    );

    await screen.findByLabelText("迁移反馈");
    const alertFeedback = within(screen.getByLabelText("告警判定"));
    expect(alertFeedback.getByText("你的答案：不会")).toBeInTheDocument();
    expect(alertFeedback.getByText("推演结果：不会")).toBeInTheDocument();
    expect(alertFeedback.getByText("判定：回答正确")).toBeInTheDocument();
    expect(alertFeedback.getByText("告警总数：0 条")).toBeInTheDocument();
    expect(
      alertFeedback.getByText("本次响应没有带告警的事件。")
    ).toBeInTheDocument();
    expect(alertFeedback.queryByText(/A2/)).not.toBeInTheDocument();

    const arrivalFeedback = within(screen.getByLabelText("到达判定"));
    expect(arrivalFeedback.getByText("你的答案：会")).toBeInTheDocument();
    expect(arrivalFeedback.getByText("推演结果：会")).toBeInTheDocument();
    expect(arrivalFeedback.getByText("判定：回答正确")).toBeInTheDocument();
    expect(
      arrivalFeedback.getByText(/事件依据：#2 · A3 · 数据到达（模拟）/)
    ).toBeInTheDocument();
    expect(
      arrivalFeedback.getByText(/事件依据：#7 · B5 · 数据到达（模拟）/)
    ).toBeInTheDocument();
    expect(arrivalFeedback.queryByText(/已拒绝/)).not.toBeInTheDocument();
    expect(postEvaluationMock).toHaveBeenCalledTimes(3);
  });

  it("连续失败重试每次只新增一次迁移请求并锁定首次答案", async () => {
    let migrationAttempts = 0;
    postEvaluationMock.mockImplementation((input: RunInput) => {
      if (input.presetId !== "B") {
        return Promise.resolve(fixtureResult(input));
      }
      migrationAttempts += 1;
      if (migrationAttempts === 1) {
        return Promise.reject(new Error("第一次迁移失败"));
      }
      if (migrationAttempts === 2) {
        return Promise.reject(new Error("第二次迁移失败"));
      }
      return Promise.resolve(migrationResult);
    });

    await unlockMigration();
    answerMigration("不会", "不会");
    fireEvent.click(
      within(migrationRegion()).getByRole("button", {
        name: "提交迁移判断"
      })
    );

    await screen.findByText(/迁移推演失败：第一次迁移失败/);
    expect(migrationAttempts).toBe(1);
    expect(postEvaluationMock).toHaveBeenCalledTimes(3);
    expect(migrationRadio("alert", "不会")).toBeChecked();
    expect(migrationRadio("alert", "不会")).toBeDisabled();
    expect(migrationRadio("arrival", "不会")).toBeChecked();
    expect(migrationRadio("arrival", "不会")).toBeDisabled();
    expect(screen.queryByLabelText("迁移反馈")).not.toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: "重试迁移推演" })
    );
    await screen.findByText(/迁移推演失败：第二次迁移失败/);
    expect(migrationAttempts).toBe(2);
    expect(postEvaluationMock).toHaveBeenCalledTimes(4);
    expect(migrationRadio("alert", "不会")).toBeChecked();
    expect(migrationRadio("arrival", "不会")).toBeChecked();
    expect(screen.queryByLabelText("迁移反馈")).not.toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: "重试迁移推演" })
    );
    await screen.findByLabelText("迁移反馈");
    expect(migrationAttempts).toBe(3);
    expect(postEvaluationMock).toHaveBeenCalledTimes(5);
    expect(migrationRadio("alert", "不会")).toBeChecked();
    expect(migrationRadio("alert", "不会")).toBeDisabled();
    expect(migrationRadio("arrival", "不会")).toBeChecked();
    expect(migrationRadio("arrival", "不会")).toBeDisabled();
    expect(
      within(screen.getByLabelText("告警判定")).getByText("推演结果：会")
    ).toBeInTheDocument();
    expect(
      within(screen.getByLabelText("到达判定")).getByText("推演结果：不会")
    ).toBeInTheDocument();
  });

  it("请求中和出结果后切换证据均保留迁移状态", async () => {
    const pendingMigration = deferred<RunResult>();
    postEvaluationMock.mockImplementation((input: RunInput) =>
      input.presetId === "B"
        ? pendingMigration.promise
        : Promise.resolve(fixtureResult(input))
    );

    await unlockMigration();
    answerMigration("不会", "不会");
    fireEvent.click(
      within(migrationRegion()).getByRole("button", {
        name: "提交迁移判断"
      })
    );
    await screen.findByText("正在运行迁移推演…");

    // 请求中切到告警/普通事件：不取消、不重发，答案与加载状态保留。
    fireEvent.click(screen.getByRole("button", { name: /#1 · 路径 A · A2/ }));
    fireEvent.click(screen.getByRole("button", { name: /#3 · 路径 B · B1/ }));
    expect(screen.getByText("正在运行迁移推演…")).toBeInTheDocument();
    expect(migrationRadio("alert", "不会")).toBeChecked();
    expect(migrationRadio("arrival", "不会")).toBeChecked();
    expect(postEvaluationMock).toHaveBeenCalledTimes(3);

    await act(async () => {
      pendingMigration.resolve(migrationResult);
    });
    await screen.findByLabelText("迁移反馈");

    // 出结果后继续切换证据：反馈仍保留，也不追加请求。
    fireEvent.click(screen.getByRole("button", { name: /#7 · 路径 B · B5/ }));
    fireEvent.click(screen.getByRole("button", { name: /#1 · 路径 A · A2/ }));
    expect(screen.getByLabelText("迁移反馈")).toBeInTheDocument();
    expect(
      within(screen.getByLabelText("告警判定")).getByText("判定：回答错误")
    ).toBeInTheDocument();
    expect(
      within(screen.getByLabelText("到达判定")).getByText("判定：回答正确")
    ).toBeInTheDocument();
    expect(postEvaluationMock).toHaveBeenCalledTimes(3);
  });

  it("迁移请求中退出会重置，迟到响应不得写入新一轮", async () => {
    const pendingMigration = deferred<RunResult>();
    postEvaluationMock.mockImplementation((input: RunInput) =>
      input.presetId === "B"
        ? pendingMigration.promise
        : Promise.resolve(fixtureResult(input))
    );

    await unlockMigration();
    answerMigration("会", "不会");
    fireEvent.click(
      within(migrationRegion()).getByRole("button", {
        name: "提交迁移判断"
      })
    );
    await screen.findByText("正在运行迁移推演…");
    expect(postEvaluationMock).toHaveBeenCalledTimes(3);

    fireEvent.click(screen.getByRole("button", { name: "返回首页" }));
    await screen.findByText("进入沙盘工作台");
    fireEvent.click(
      screen.getByRole("button", { name: "开始三分钟引导实验" })
    );
    await screen.findByRole("heading", { name: "三分钟引导实验" });

    await act(async () => {
      pendingMigration.resolve(migrationResult);
    });

    expect(
      screen.queryByRole("region", { name: "迁移题" })
    ).not.toBeInTheDocument();
    expect(screen.queryByLabelText("迁移反馈")).not.toBeInTheDocument();
    expect(
      screen.queryByText("正在运行迁移推演…")
    ).not.toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "会" })).not.toBeChecked();
    expect(screen.getByRole("radio", { name: "不会" })).not.toBeChecked();
    expect(postEvaluationMock).toHaveBeenCalledTimes(3);
  });

  it("迁移反馈后保存完整请求，最近有效证据不被后续浏览替换", async () => {
    saveGuidedLearningMock.mockResolvedValue({
      id: "saved-record-1",
      savedAt: "2026-12-12T00:00:00.000Z"
    });
    await unlockMigration();
    // A3 首次解锁，B5 成为最近有效证据；再浏览告警事件不得替换 B5。
    fireEvent.click(screen.getByRole("button", { name: /#7 · 路径 B · B5/ }));
    fireEvent.click(screen.getByRole("button", { name: /#1 · 路径 A · A2/ }));
    expect(
      screen.queryByRole("button", { name: "保存本次学习记录" })
    ).not.toBeInTheDocument();

    answerMigration("不会", "不会");
    fireEvent.click(
      within(migrationRegion()).getByRole("button", {
        name: "提交迁移判断"
      })
    );
    await screen.findByLabelText("迁移反馈");
    fireEvent.click(
      screen.getByRole("button", { name: "保存本次学习记录" })
    );

    await screen.findByText("保存成功，本次实验快照已持久化。");
    expect(saveGuidedLearningMock).toHaveBeenCalledTimes(1);
    const request = saveGuidedLearningMock.mock.calls[0][0];
    expect(request).toEqual({
      submissionId: expect.any(String),
      scenarioId: "campus-registration",
      scenarioVersion: 1,
      prediction: "yes",
      evidenceEventIndex: 7,
      migrationAnswers: { alert: "no", arrival: "no" }
    });
    expect(postEvaluationMock).toHaveBeenCalledTimes(3);
    expect(screen.getByRole("button", { name: "已保存" })).toBeDisabled();
    expect(screen.getByLabelText("迁移反馈")).toBeInTheDocument();
  });

  it("保存连点只发送一次，成功后不能重复提交", async () => {
    const pendingSave = deferred<unknown>();
    saveGuidedLearningMock.mockReturnValue(pendingSave.promise);
    await reachMigrationFeedback();
    const saveButton = screen.getByRole("button", {
      name: "保存本次学习记录"
    });
    fireEvent.click(saveButton);
    fireEvent.click(saveButton);
    expect(saveGuidedLearningMock).toHaveBeenCalledTimes(1);
    expect(screen.getByText("正在保存本次实验快照…")).toBeInTheDocument();

    await act(async () => {
      pendingSave.resolve({ id: "saved-once" });
    });
    await screen.findByText("保存成功，本次实验快照已持久化。");
    fireEvent.click(screen.getByRole("button", { name: "已保存" }));
    expect(saveGuidedLearningMock).toHaveBeenCalledTimes(1);
    expect(postEvaluationMock).toHaveBeenCalledTimes(3);
  });

  it("保存失败后保留实验内容，重试复用首次冻结的同一份请求", async () => {
    saveGuidedLearningMock
      .mockRejectedValueOnce(new Error("响应丢失"))
      .mockResolvedValueOnce({ id: "saved-after-retry" });
    await reachMigrationFeedback();
    fireEvent.click(
      screen.getByRole("button", { name: "保存本次学习记录" })
    );
    await screen.findByLabelText("保存错误");
    expect(screen.getByText(/保存失败：响应丢失/)).toBeInTheDocument();
    expect(screen.getByLabelText("迁移反馈")).toBeInTheDocument();
    expect(screen.getByText(SUMMARY_TEXT)).toBeInTheDocument();
    const firstRequest = saveGuidedLearningMock.mock.calls[0][0];
    expect(firstRequest.evidenceEventIndex).toBe(2);

    // 即使失败后另选有效证据，重试也必须使用首次冻结的请求。
    fireEvent.click(screen.getByRole("button", { name: /#7 · 路径 B · B5/ }));
    fireEvent.click(screen.getByRole("button", { name: /#1 · 路径 A · A2/ }));
    fireEvent.click(screen.getByRole("button", { name: "重试保存" }));
    await screen.findByText("保存成功，本次实验快照已持久化。");

    expect(saveGuidedLearningMock).toHaveBeenCalledTimes(2);
    const retryRequest = saveGuidedLearningMock.mock.calls[1][0];
    expect(retryRequest).toBe(firstRequest);
    expect(retryRequest).toEqual(firstRequest);
    expect(retryRequest.evidenceEventIndex).toBe(2);
    expect(postEvaluationMock).toHaveBeenCalledTimes(3);
  });

  it("旧保存响应不得写入退出后重新进入的新一轮", async () => {
    const oldSave = deferred<unknown>();
    const newSave = deferred<unknown>();
    saveGuidedLearningMock
      .mockImplementationOnce(() => oldSave.promise)
      .mockImplementationOnce(() => newSave.promise);
    await reachMigrationFeedback();
    fireEvent.click(
      screen.getByRole("button", { name: "保存本次学习记录" })
    );
    await screen.findByText("正在保存本次实验快照…");

    fireEvent.click(screen.getByRole("button", { name: "返回首页" }));
    await screen.findByText("进入沙盘工作台");
    fireEvent.click(
      screen.getByRole("button", { name: "开始三分钟引导实验" })
    );
    await screen.findByRole("heading", { name: "三分钟引导实验" });
    selectAndSubmit();
    await screen.findByText(SUMMARY_TEXT);
    fireEvent.click(screen.getByRole("button", { name: /#2 · 路径 A · A3/ }));
    await screen.findByRole("region", { name: "迁移题" });
    answerMigration("不会", "不会");
    fireEvent.click(
      within(migrationRegion()).getByRole("button", {
        name: "提交迁移判断"
      })
    );
    await screen.findByLabelText("迁移反馈");
    fireEvent.click(
      screen.getByRole("button", { name: "保存本次学习记录" })
    );
    expect(saveGuidedLearningMock).toHaveBeenCalledTimes(2);
    const oldRequest = saveGuidedLearningMock.mock.calls[0][0];
    const newRequest = saveGuidedLearningMock.mock.calls[1][0];
    expect(newRequest.submissionId).not.toBe(oldRequest.submissionId);

    await act(async () => {
      oldSave.resolve({ id: "old-record" });
    });
    expect(screen.getByText("正在保存本次实验快照…")).toBeInTheDocument();
    expect(
      screen.queryByText("保存成功，本次实验快照已持久化。")
    ).not.toBeInTheDocument();

    await act(async () => {
      newSave.resolve({ id: "new-record" });
    });
    await screen.findByText("保存成功，本次实验快照已持久化。");
    expect(saveGuidedLearningMock).toHaveBeenCalledTimes(2);
  });
});
