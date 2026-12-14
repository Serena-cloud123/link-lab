import { useEffect, useRef, useState, type FormEvent } from "react";
import type {
  GuidedLearningRecord,
  PathEvent,
  PathResult,
  RunInput,
  RunResult,
  SaveGuidedLearningRequest,
  Scenario
} from "@link-lab/contracts";
import { postEvaluation, saveGuidedLearning } from "../api";
import { oValueText, stepOutcomeText, tValueText } from "../labels";
import { derivePlaybackView } from "../playback";
import {
  BaselineComparisonPanel,
  type BaselineSnapshot
} from "./BaselineComparisonPanel";
import { CurrentEventPanel } from "./CurrentEventPanel";
import { ScenarioGraph } from "./ScenarioGraph";

type Prediction = "yes" | "no";
type Phase = "predict" | "loading" | "success" | "error";
type MigrationQuestionId = "alert" | "arrival";
type MigrationAnswers = Record<MigrationQuestionId, Prediction | null>;
type MigrationPhase = "idle" | "loading" | "success" | "error";
type SaveState =
  | { status: "idle" }
  | { status: "saving" }
  | { status: "success"; record: GuidedLearningRecord }
  | { status: "error"; message: string };

const EMPTY_MIGRATION_ANSWERS: MigrationAnswers = {
  alert: null,
  arrival: null
};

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
// 迁移题推演与配置说明共用同一份防御清单，避免显示与实际请求不一致。
const MIGRATION_DEFENSES: RunInput["defenses"] = ["D1", "D3"];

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

type EvidenceFeedback = { kind: "correct" | "alert" | "other"; text: string };

/**
 * 证据反馈只按所选事件自身字段派生，不重新执行任何路径判定：
 * data-arrived 为有效证据；带 alert 的事件只说明检测到请求；其余说明结论有限。
 */
function evidenceFeedbackOf(event: PathEvent): EvidenceFeedback {
  if (event.outcome === "data-arrived") {
    return {
      kind: "correct",
      text: "这是有效证据：该事件显示报名明细已到达模拟数据。"
    };
  }
  if (event.alert) {
    return {
      kind: "alert",
      text: "这条事件说明检测到了请求。请再找一条显示数据已到达的事件。"
    };
  }
  return {
    kind: "other",
    text: "这条事件支持的结论有限。请再找一条显示数据已到达的事件。"
  };
}

/** 到达路径引用实际到达事件；阻断路径优先引用 firstBlockedStepId 的拒绝事件。 */
function pathEvidenceEvent(
  result: RunResult,
  pathResult: PathResult
): PathEvent | null {
  if (pathResult.outcome === "reached") {
    return (
      result.events.find(
        (event) =>
          event.pathId === pathResult.pathId && event.outcome === "data-arrived"
      ) ?? null
    );
  }
  const rejected = result.events.filter(
    (event) =>
      event.pathId === pathResult.pathId && event.outcome === "rejected"
  );
  return (
    rejected.find((event) => event.stepId === pathResult.firstBlockedStepId) ??
    rejected[0] ??
    null
  );
}

function predictionText(value: Prediction): string {
  return value === "yes" ? "会" : "不会";
}

export function GuidedExperiment({ scenario, onExit }: GuidedExperimentProps) {
  const [prediction, setPrediction] = useState<Prediction | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const [phase, setPhase] = useState<Phase>("predict");
  const [baseline, setBaseline] = useState<BaselineSnapshot | null>(null);
  const [currentInput, setCurrentInput] = useState<RunInput | null>(null);
  const [currentResult, setCurrentResult] = useState<RunResult | null>(null);
  const [errorMessage, setErrorMessage] = useState("");
  // 证据题所选事件的 events 数组下标；画布与事件说明共用这一个下标。
  const [selectedEventIndex, setSelectedEventIndex] = useState<number | null>(
    null
  );
  // 首次选出有效证据后一次性解锁；之后切换证据不影响迁移作答与请求。
  const [migrationUnlocked, setMigrationUnlocked] = useState(false);
  const [migrationAnswers, setMigrationAnswers] = useState<MigrationAnswers>(
    EMPTY_MIGRATION_ANSWERS
  );
  const [migrationSubmitted, setMigrationSubmitted] = useState(false);
  const [migrationPhase, setMigrationPhase] =
    useState<MigrationPhase>("idle");
  const [migrationResult, setMigrationResult] = useState<RunResult | null>(
    null
  );
  const [migrationError, setMigrationError] = useState("");
  // 浏览下标与可保存证据分离：只有数据到达事件才更新后者。
  const [latestValidEvidenceEventIndex, setLatestValidEvidenceEventIndex] =
    useState<number | null>(null);
  const [saveState, setSaveState] = useState<SaveState>({ status: "idle" });

  // 同步拦截连点：state（submitted）在同一 tick 尚未更新，不足以挡住第二次点击。
  const inFlightRef = useRef(false);
  // 单调递增的轮次标识：每发起一轮、每次卸载/退出都自增，
  // 旧轮次的成功/失败/finally 一律不得改动新一轮状态。
  const roundRef = useRef(0);
  // 迁移题独立轨道：证据切换不触碰这两个 ref，退出/新对照才使其失效。
  const migrationInFlightRef = useRef(false);
  const migrationRoundRef = useRef(0);
  // 首次保存即冻结完整请求；失败重试不得随之后的浏览行为重写提交内容。
  const saveRequestRef = useRef<SaveGuidedLearningRequest | null>(null);
  const saveInFlightRef = useRef(false);
  const saveTokenRef = useRef(0);

  // 退出（卸载）时使当前轮次失效，丢弃路上的迟到响应。
  // React StrictMode 开发模式下 effect 会 mount→cleanup→mount，
  // 这里只是把 roundRef 多加一，不影响当前轮次结果的正确接收。
  useEffect(() => {
    return () => {
      roundRef.current += 1;
      migrationRoundRef.current += 1;
      migrationInFlightRef.current = false;
      saveTokenRef.current += 1;
      saveInFlightRef.current = false;
    };
  }, []);

  function resetMigration() {
    migrationRoundRef.current += 1;
    migrationInFlightRef.current = false;
    setMigrationUnlocked(false);
    setMigrationAnswers(EMPTY_MIGRATION_ANSWERS);
    setMigrationSubmitted(false);
    setMigrationPhase("idle");
    setMigrationResult(null);
    setMigrationError("");
    setLatestValidEvidenceEventIndex(null);
    saveTokenRef.current += 1;
    saveInFlightRef.current = false;
    saveRequestRef.current = null;
    setSaveState({ status: "idle" });
  }

  function runRound() {
    if (inFlightRef.current) return;

    // 新对照使上一轮证据与迁移结果一起失效，包括在途迁移响应。
    resetMigration();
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
    // 新一轮推演：上一轮的事件选择与反馈一并失效。
    setSelectedEventIndex(null);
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

  function handleMigrationAnswer(
    questionId: MigrationQuestionId,
    value: Prediction
  ) {
    if (migrationSubmitted) return;
    setMigrationAnswers((previous) => ({
      ...previous,
      [questionId]: value
    }));
  }

  function runMigration() {
    if (migrationInFlightRef.current) return;

    const presetB = scenario.presets.find((item) => item.id === "B");
    if (!presetB) {
      setMigrationPhase("error");
      setMigrationError("场景缺少预设 B，无法运行迁移推演。");
      return;
    }

    const input: RunInput = {
      scenarioId: scenario.id,
      presetId: "B",
      conditions: { O: presetB.conditions.O, T: presetB.conditions.T },
      defenses: [...MIGRATION_DEFENSES]
    };
    const round = (migrationRoundRef.current += 1);
    migrationInFlightRef.current = true;
    setMigrationPhase("loading");
    setMigrationError("");
    setMigrationResult(null);

    postEvaluation(input)
      .then((result) => {
        if (round !== migrationRoundRef.current) return;
        setMigrationResult(result);
        setMigrationPhase("success");
      })
      .catch((error: unknown) => {
        if (round !== migrationRoundRef.current) return;
        setMigrationPhase("error");
        setMigrationError(
          error instanceof Error ? error.message : String(error)
        );
      })
      .finally(() => {
        if (round === migrationRoundRef.current) {
          migrationInFlightRef.current = false;
        }
      });
  }

  function handleMigrationSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (
      migrationAnswers.alert === null ||
      migrationAnswers.arrival === null ||
      migrationSubmitted
    ) {
      return;
    }
    setMigrationSubmitted(true);
    // 同步在途标记拦截同一 tick 的连点；失败后重试也走同一入口。
    runMigration();
  }

  async function handleSave() {
    if (saveInFlightRef.current || saveState.status === "success") return;
    if (
      migrationPhase !== "success" ||
      migrationResult === null ||
      prediction === null ||
      latestValidEvidenceEventIndex === null ||
      migrationAnswers.alert === null ||
      migrationAnswers.arrival === null
    ) {
      return;
    }

    let request = saveRequestRef.current;
    if (request === null) {
      request = {
        submissionId: globalThis.crypto.randomUUID(),
        scenarioId: scenario.id,
        scenarioVersion: scenario.version,
        prediction,
        evidenceEventIndex: latestValidEvidenceEventIndex,
        migrationAnswers: {
          alert: migrationAnswers.alert,
          arrival: migrationAnswers.arrival
        }
      };
      saveRequestRef.current = request;
    }

    const token = ++saveTokenRef.current;
    saveInFlightRef.current = true;
    setSaveState({ status: "saving" });
    try {
      const record = await saveGuidedLearning(request);
      if (token !== saveTokenRef.current) return;
      setSaveState({ status: "success", record });
    } catch (error) {
      if (token !== saveTokenRef.current) return;
      setSaveState({
        status: "error",
        message: error instanceof Error ? error.message : String(error)
      });
    } finally {
      // 新一轮可能已开始自己的保存，旧 finally 不得释放它的闸门。
      if (token === saveTokenRef.current) {
        saveInFlightRef.current = false;
      }
    }
  }

  function nodeLabel(id: string): string {
    return scenario.nodes.find((node) => node.id === id)?.label ?? id;
  }

  // 画布视图与事件说明共用同一份 currentResult 和同一个数组下标。
  const selectedEvent =
    selectedEventIndex !== null && currentResult
      ? currentResult.events[selectedEventIndex] ?? null
      : null;
  const evidenceView =
    selectedEventIndex !== null && currentResult
      ? derivePlaybackView(currentResult, selectedEventIndex)
      : null;
  const evidenceFeedback = selectedEvent
    ? evidenceFeedbackOf(selectedEvent)
    : null;
  const presetB = scenario.presets.find((item) => item.id === "B") ?? null;
  const migrationReady =
    migrationAnswers.alert !== null && migrationAnswers.arrival !== null;
  // 两项判定只读取迁移响应；固定场景的「会／不会」不写在页面代码里。
  const migrationAlertActual =
    migrationResult !== null && migrationResult.alertCount > 0;
  const migrationArrivalActual =
    migrationResult?.pathResults.some((path) => path.outcome === "reached") ??
    false;
  const migrationAlertEvents =
    migrationResult?.events.filter((event) => event.alert) ?? [];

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
          {matchesExpected(baseline.result, currentResult) ? (
            <p className="guided-summary">
              告警从 0 条变为 2 条，A、B 都仍到达模拟数据。
            </p>
          ) : null}
          <BaselineComparisonPanel
            scenario={scenario}
            baseline={baseline}
            currentInput={currentInput}
            currentResult={currentResult}
          />

          {currentResult.events.length > 0 ? (
            <section
              className="guided-evidence"
              aria-labelledby="guided-evidence-title"
            >
              <h2 id="guided-evidence-title">证据题</h2>
              <p className="guided-evidence-prompt">
                请选择一条能证明仍有请求到达模拟数据的事件。
              </p>
              <div
                className="evidence-options"
                role="group"
                aria-label="候选事件"
              >
                {currentResult.events.map((event, index) => {
                  const selected = selectedEventIndex === index;
                  return (
                    <button
                      key={event.eventIndex}
                      type="button"
                      className={`quiz-option evidence-option ${
                        selected ? "active" : ""
                      }`}
                      aria-pressed={selected}
                      onClick={() => {
                        setSelectedEventIndex(index);
                        if (event.outcome === "data-arrived") {
                          setLatestValidEvidenceEventIndex(event.eventIndex);
                          setMigrationUnlocked(true);
                        }
                      }}
                    >
                      #{event.eventIndex} · 路径 {event.pathId} · {event.stepId} ·{" "}
                      {stepOutcomeText[event.outcome]}
                    </button>
                  );
                })}
              </div>

              {evidenceFeedback ? (
                <p
                  className={`evidence-feedback evidence-feedback-${evidenceFeedback.kind}`}
                  role="status"
                  aria-label="证据反馈"
                >
                  {evidenceFeedback.text}
                </p>
              ) : (
                <p className="hint">
                  选中任一事件后，这里会说明它能否支持首题结论。
                </p>
              )}

              <div className="guided-graph">
                <ScenarioGraph
                  scenario={scenario}
                  view={evidenceView}
                  animationsEnabled={false}
                />
                {selectedEvent && selectedEventIndex !== null ? (
                  <CurrentEventPanel
                    result={currentResult}
                    eventIndex={selectedEventIndex}
                    nodeLabel={nodeLabel}
                  />
                ) : (
                  <p className="hint">
                    选择事件后，画布会定位到对应步骤并显示事件说明。
                  </p>
                )}
              </div>
            </section>
          ) : null}

          {migrationUnlocked ? (
            <section
              className="guided-migration"
              aria-labelledby="guided-migration-title"
            >
              <h2 id="guided-migration-title">迁移题</h2>
              <p className="guided-migration-intro">
                换一组配置，独立判断告警和数据到达结果。
              </p>
              <p className="migration-config">
                本题配置：预设 B · O{" "}
                {presetB ? oValueText[presetB.conditions.O] : "未知"} · T{" "}
                {presetB ? tValueText[presetB.conditions.T] : "未知"} · 防御{" "}
                {MIGRATION_DEFENSES.join("、")}
              </p>
              {!presetB ? (
                <p className="notice error" role="alert">
                  场景缺少预设 B，无法运行迁移推演。
                </p>
              ) : null}

              <form onSubmit={handleMigrationSubmit}>
                <fieldset className="guided-question migration-question">
                  <legend>是否会出现告警？</legend>
                  <div className="guided-options migration-options">
                    {PREDICTION_OPTIONS.map((option) => {
                      const selected = migrationAnswers.alert === option.id;
                      return (
                        <label
                          key={option.id}
                          className={`quiz-option guided-option ${
                            selected ? "active" : ""
                          }`}
                        >
                          <input
                            type="radio"
                            name="migration-alert"
                            value={option.id}
                            checked={selected}
                            disabled={migrationSubmitted}
                            onChange={() =>
                              handleMigrationAnswer("alert", option.id)
                            }
                          />
                          <span>{option.label}</span>
                        </label>
                      );
                    })}
                  </div>
                </fieldset>

                <fieldset className="guided-question migration-question">
                  <legend>是否仍有请求到达模拟数据？</legend>
                  <div className="guided-options migration-options">
                    {PREDICTION_OPTIONS.map((option) => {
                      const selected = migrationAnswers.arrival === option.id;
                      return (
                        <label
                          key={option.id}
                          className={`quiz-option guided-option ${
                            selected ? "active" : ""
                          }`}
                        >
                          <input
                            type="radio"
                            name="migration-arrival"
                            value={option.id}
                            checked={selected}
                            disabled={migrationSubmitted}
                            onChange={() =>
                              handleMigrationAnswer("arrival", option.id)
                            }
                          />
                          <span>{option.label}</span>
                        </label>
                      );
                    })}
                  </div>
                </fieldset>

                <button
                  type="submit"
                  className="run-button migration-submit"
                  disabled={
                    !presetB || !migrationReady || migrationSubmitted
                  }
                >
                  {migrationSubmitted ? "迁移判断已提交" : "提交迁移判断"}
                </button>
              </form>

              {migrationPhase === "loading" ? (
                <p className="notice migration-loading" role="status">
                  正在运行迁移推演…
                </p>
              ) : null}

              {migrationPhase === "error" ? (
                <div className="notice error migration-error" role="alert">
                  <p>迁移推演失败：{migrationError || "未知错误"}</p>
                  <button
                    type="button"
                    className="run-button migration-retry"
                    onClick={runMigration}
                  >
                    重试迁移推演
                  </button>
                </div>
              ) : null}

              {migrationPhase === "success" && migrationResult ? (
                <div className="migration-feedback" aria-label="迁移反馈">
                  <section
                    className="migration-feedback-item"
                    aria-label="告警判定"
                  >
                    <h3>是否会出现告警？</h3>
                    <p>
                      你的答案：{predictionText(migrationAnswers.alert!)}
                    </p>
                    <p>推演结果：{migrationAlertActual ? "会" : "不会"}</p>
                    <p
                      className={
                        migrationAnswers.alert ===
                        (migrationAlertActual ? "yes" : "no")
                          ? "migration-judgement-correct"
                          : "migration-judgement-incorrect"
                      }
                    >
                      判定：
                      {migrationAnswers.alert ===
                      (migrationAlertActual ? "yes" : "no")
                        ? "回答正确"
                        : "回答错误"}
                    </p>
                    <p>告警总数：{migrationResult.alertCount} 条</p>
                    <h4>事件依据</h4>
                    {migrationAlertEvents.length > 0 ? (
                      <ul className="migration-evidence-list">
                        {migrationAlertEvents.map((event) => (
                          <li key={event.eventIndex}>
                            #{event.eventIndex} · 路径 {event.pathId} ·{" "}
                            {event.stepId}
                            {event.alert ? <> · {event.alert.reason}</> : null}
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p>本次响应没有带告警的事件。</p>
                    )}
                  </section>

                  <section
                    className="migration-feedback-item"
                    aria-label="到达判定"
                  >
                    <h3>是否仍有请求到达模拟数据？</h3>
                    <p>
                      你的答案：{predictionText(migrationAnswers.arrival!)}
                    </p>
                    <p>推演结果：{migrationArrivalActual ? "会" : "不会"}</p>
                    <p
                      className={
                        migrationAnswers.arrival ===
                        (migrationArrivalActual ? "yes" : "no")
                          ? "migration-judgement-correct"
                          : "migration-judgement-incorrect"
                      }
                    >
                      判定：
                      {migrationAnswers.arrival ===
                      (migrationArrivalActual ? "yes" : "no")
                        ? "回答正确"
                        : "回答错误"}
                    </p>
                    <h4>事件依据</h4>
                    <ul className="migration-path-evidence">
                      {migrationResult.pathResults.map((pathResult) => {
                        const evidence = pathEvidenceEvent(
                          migrationResult,
                          pathResult
                        );
                        return (
                          <li key={pathResult.pathId}>
                            <p>
                              路径 {pathResult.pathId}：
                              {pathResult.outcome === "reached"
                                ? "已到达模拟数据"
                                : "已阻断"}
                            </p>
                            {evidence ? (
                              <p>
                                事件依据：#{evidence.eventIndex} ·{" "}
                                {evidence.stepId} ·{" "}
                                {stepOutcomeText[evidence.outcome]}
                              </p>
                            ) : (
                              <p>事件依据：响应中未返回对应事件。</p>
                            )}
                            {pathResult.outcome === "blocked" &&
                            pathResult.blockedReason ? (
                              <p>阻断原因：{pathResult.blockedReason}</p>
                            ) : null}
                          </li>
                        );
                      })}
                    </ul>
                  </section>
                </div>
              ) : null}

              {migrationPhase === "success" && migrationResult ? (
                <div className="guided-save" aria-label="保存学习记录">
                  <button
                    type="button"
                    className="run-button guided-save-button"
                    disabled={
                      saveState.status === "saving" ||
                      saveState.status === "success"
                    }
                    onClick={handleSave}
                  >
                    {saveState.status === "saving"
                      ? "保存中…"
                      : saveState.status === "success"
                        ? "已保存"
                        : saveState.status === "error"
                          ? "重试保存"
                          : "保存本次学习记录"}
                  </button>
                  {saveState.status === "saving" ? (
                    <p
                      className="notice guided-save-status"
                      role="status"
                      aria-label="保存状态"
                    >
                      正在保存本次实验快照…
                    </p>
                  ) : null}
                  {saveState.status === "success" ? (
                    <p
                      className="notice guided-save-status"
                      role="status"
                      aria-label="保存状态"
                    >
                      保存成功，本次实验快照已持久化。
                    </p>
                  ) : null}
                  {saveState.status === "error" ? (
                    <div
                      className="notice error guided-save-error"
                      role="alert"
                      aria-label="保存错误"
                    >
                      保存失败：{saveState.message || "未知错误"}，请重试。
                    </div>
                  ) : null}
                </div>
              ) : null}
            </section>
          ) : null}
        </>
      ) : null}
    </section>
  );
}
