import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PathEvent, RunInput, RunResult, Scenario } from "@link-lab/contracts";
import App from "../src/App";

vi.mock("../src/api", () => ({
  fetchScenario: vi.fn(),
  postEvaluation: vi.fn(),
  saveRun: vi.fn(),
  listRuns: vi.fn(),
  getRun: vi.fn(),
  getLearningQuestions: vi.fn(),
  saveLearning: vi.fn(),
  getRunLearning: vi.fn(),
  verifyRun: vi.fn()
}));

import {
  fetchScenario,
  getLearningQuestions,
  getRunLearning,
  listRuns,
  postEvaluation
} from "../src/api";

type MockFn = ReturnType<typeof vi.fn>;
const fetchScenarioMock = fetchScenario as unknown as MockFn;
const postEvaluationMock = postEvaluation as unknown as MockFn;
const listRunsMock = listRuns as unknown as MockFn;
const getLearningQuestionsMock = getLearningQuestions as unknown as MockFn;
const getRunLearningMock = getRunLearning as unknown as MockFn;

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
const SUMMARY_TEXT = "告警从 0 条变为 2 条，A、B 都仍到达模拟数据。";
const EVIDENCE_PROMPT = "请选择一条能证明仍有请求到达模拟数据的事件。";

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

describe("引导实验 · 入口与预测", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    fetchScenarioMock.mockResolvedValue(scenarioFixture);
    postEvaluationMock.mockImplementation((input: RunInput) =>
      Promise.resolve(input.defenses.length === 0 ? baselineResult : alertResult)
    );
    listRunsMock.mockResolvedValue([]);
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
    expect(screen.getByText(SUMMARY_TEXT)).toBeInTheDocument();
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
});
