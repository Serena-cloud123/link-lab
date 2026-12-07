import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { RunResult, Scenario } from "@link-lab/contracts";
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

const scenarioFixture: Scenario = {
  id: "campus-registration",
  version: 1,
  title: "校园活动报名数据泄露（虚构）",
  boundary: "边界说明",
  nodes: [],
  paths: [],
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

const okResult: RunResult = { events: [], pathResults: [], alertCount: 0 };

async function openGuided() {
  render(<App />);
  await screen.findByText("进入沙盘工作台");
  fireEvent.click(
    screen.getByRole("button", { name: "开始三分钟引导实验" })
  );
  await screen.findByRole("heading", { name: "三分钟引导实验" });
}

describe("引导实验 · 入口与预测", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    fetchScenarioMock.mockResolvedValue(scenarioFixture);
    postEvaluationMock.mockResolvedValue(okResult);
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

  it("选择预测后可以提交，提交后锁定首次预测", async () => {
    await openGuided();

    expect(
      screen.getByRole("button", { name: "提交预测" })
    ).toBeDisabled();

    const yes = screen.getByRole("radio", { name: "会" });
    yes.focus();
    expect(yes).toHaveFocus();
    fireEvent.click(yes);

    const submit = screen.getByRole("button", { name: "提交预测" });
    expect(submit).toBeEnabled();
    fireEvent.click(submit);

    expect(screen.getByText("你的预测：会")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "预测已提交" })
    ).toBeDisabled();
    expect(screen.getByRole("radio", { name: "会" })).toBeDisabled();

    fireEvent.click(screen.getByRole("radio", { name: "不会" }));
    expect(screen.getByText("你的预测：会")).toBeInTheDocument();
  });

  it("进入、选择和提交预测均不发起推演请求", async () => {
    await openGuided();

    fireEvent.click(screen.getByRole("radio", { name: "会" }));
    fireEvent.click(screen.getByRole("button", { name: "提交预测" }));

    expect(postEvaluationMock).not.toHaveBeenCalled();
  });

  it("返回首页后再次进入，预测恢复为未选择", async () => {
    await openGuided();

    fireEvent.click(screen.getByRole("radio", { name: "会" }));
    fireEvent.click(screen.getByRole("button", { name: "提交预测" }));
    fireEvent.click(screen.getByRole("button", { name: "返回首页" }));

    await screen.findByText("进入沙盘工作台");
    fireEvent.click(
      screen.getByRole("button", { name: "开始三分钟引导实验" })
    );
    await screen.findByRole("heading", { name: "三分钟引导实验" });

    expect(screen.getByRole("radio", { name: "会" })).not.toBeChecked();
    expect(
      screen.getByRole("button", { name: "提交预测" })
    ).toBeDisabled();
  });
});
