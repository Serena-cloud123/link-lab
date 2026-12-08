import { useEffect, useRef, useState, type FormEvent } from "react";
import type { RunInput, RunResult, Scenario } from "@link-lab/contracts";
import { postEvaluation } from "../api";
import {
  BaselineComparisonPanel,
  type BaselineSnapshot
} from "./BaselineComparisonPanel";

type Prediction = "yes" | "no";
type Phase = "predict" | "loading" | "success" | "error";

type GuidedExperimentProps = {
  scenario: Scenario;
  onExit: () => void;
};

const PREDICTION_OPTIONS: Array<{ id: Prediction; label: string }> = [
  { id: "yes", label: "会" },
  { id: "no", label: "不会" }
];

// 引导实验预期的教学结论：预设 A + 无防御告警 0 条，开启 D3 后告警 2 条，
// 但 A、B 两条路径仍都到达模拟数据。
const EXPECTED_BASELINE_ALERTS = 0;
const EXPECTED_ALERT_DEFENSE_ALERTS = 2;
const EXPECTED_REACHED_PATHS = ["A", "B"] as const;

function pathsAllReached(result: RunResult): boolean {
  return EXPECTED_REACHED_PATHS.every(
    (id) => result.pathResults.find((item) => item.pathId === id)?.outcome === "reached"
  );
}

function matchesExpected(baseline: RunResult, current: RunResult): boolean {
  return (
    baseline.alertCount === EXPECTED_BASELINE_ALERTS &&
    current.alertCount === EXPECTED_ALERT_DEFENSE_ALERTS &&
    pathsAllReached(baseline) &&
    pathsAllReached(current)
  );
}

export function GuidedExperiment({ scenario, onExit }: GuidedExperimentProps) {
  const [prediction, setPrediction] = useState<Prediction | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const [phase, setPhase] = useState<Phase>("predict");
  const [baseline, setBaseline] = useState<BaselineSnapshot | null>(null);
  const [currentInput, setCurrentInput] = useState<RunInput | null>(null);
  const [currentResult, setCurrentResult] = useState<RunResult | null>(null);
  const [errorMessage, setErrorMessage] = useState("");

  // 同步拦截连点：state（submitted）在同一 tick 尚未更新，不足以挡住第二次点击。
  const inFlightRef = useRef(false);
  // 单调递增的轮次标识：每发起一轮、每次卸载/退出都自增，
  // 旧轮次的成功/失败/finally 一律不得改动新一轮状态。
  const roundRef = useRef(0);

  // 退出（卸载）时使当前轮次失效，丢弃路上的迟到响应。
  // React StrictMode 开发模式下 effect 会 mount→cleanup→mount，
  // 这里只是把 roundRef 多加一，不影响当前轮次结果的正确接收。
  useEffect(() => {
    return () => {
      roundRef.current += 1;
    };
  }, []);

  function runRound() {
    if (inFlightRef.current) return;

    const presetA = scenario.presets.find((item) => item.id === "A");
    if (!presetA) {
      // 找不到预设 A：明确报错，且本轮不发送任何推演请求。
      setPhase("error");
      setErrorMessage("场景缺少预设 A，无法运行同条件对照。");
      return;
    }

    const conditions = { O: presetA.conditions.O, T: presetA.conditions.T };
    const baselineInput: RunInput = {
      scenarioId: scenario.id,
      presetId: "A",
      conditions,
      defenses: []
    };
    const alertInput: RunInput = {
      scenarioId: scenario.id,
      presetId: "A",
      conditions,
      defenses: ["D3"]
    };

    inFlightRef.current = true;
    setPhase("loading");
    setErrorMessage("");
    const round = (roundRef.current += 1);

    Promise.all([
      postEvaluation(baselineInput),
      postEvaluation(alertInput)
    ])
      .then(([baselineResult, alertResult]) => {
        if (round !== roundRef.current) return;
        setBaseline({
          scenarioId: scenario.id,
          scenarioVersion: scenario.version,
          conditions,
          input: baselineInput,
          result: baselineResult
        });
        setCurrentInput(alertInput);
        setCurrentResult(alertResult);
        setPhase("success");
      })
      .catch((error: unknown) => {
        if (round !== roundRef.current) return;
        setPhase("error");
        setErrorMessage(error instanceof Error ? error.message : String(error));
      })
      .finally(() => {
        // 只有当前轮次仍有效时才释放闸门，避免旧轮次的 finally 提前放行下一轮。
        if (round === roundRef.current) {
          inFlightRef.current = false;
        }
      });
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (prediction === null || submitted) return;
    setSubmitted(true);
    runRound();
  }

  function handleRetry() {
    runRound();
  }

  return (
    <section className="panel guided-panel" aria-labelledby="guided-title">
      <button
        type="button"
        className="baseline-button guided-back"
        onClick={onExit}
      >
        返回首页
      </button>
      <h1 id="guided-title">三分钟引导实验</h1>
      <form onSubmit={handleSubmit}>
        <fieldset className="guided-question">
          <legend>开启告警后，是否仍有请求到达模拟数据？</legend>
          <div className="guided-options">
            {PREDICTION_OPTIONS.map((option) => {
              const selected = prediction === option.id;
              return (
                <label
                  key={option.id}
                  className={`quiz-option guided-option ${
                    selected ? "active" : ""
                  }`}
                >
                  <input
                    type="radio"
                    name="guided-prediction"
                    value={option.id}
                    checked={selected}
                    disabled={submitted}
                    onChange={() => {
                      if (submitted) return;
                      setPrediction(option.id);
                    }}
                  />
                  <span>{option.label}</span>
                </label>
              );
            })}
          </div>
        </fieldset>
        <button
          type="submit"
          className="run-button guided-submit"
          disabled={prediction === null || submitted}
        >
          {submitted ? "预测已提交" : "提交预测"}
        </button>
      </form>
      {submitted ? (
        <p className="notice" role="status">
          你的预测：{prediction === "yes" ? "会" : "不会"}
        </p>
      ) : null}

      {phase === "loading" ? (
        <p className="notice guided-loading" role="status">
          正在运行两组同条件推演…
        </p>
      ) : null}

      {phase === "error" ? (
        <div className="notice error guided-error" role="alert">
          <p>推演失败：{errorMessage || "未知错误"}</p>
          <button
            type="button"
            className="run-button guided-retry"
            onClick={handleRetry}
          >
            重试
          </button>
        </div>
      ) : null}

      {phase === "success" && baseline && currentInput && currentResult ? (
        <>
          <p className="guided-compare-map">
            基线：关闭告警 · 当前：开启告警
          </p>
          <BaselineComparisonPanel
            scenario={scenario}
            baseline={baseline}
            currentInput={currentInput}
            currentResult={currentResult}
          />
          {matchesExpected(baseline.result, currentResult) ? (
            <p className="guided-summary">
              告警从 0 条变为 2 条，A、B 都仍到达模拟数据。
            </p>
          ) : null}
        </>
      ) : null}
    </section>
  );
}
