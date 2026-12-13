import type {
  GuidedLearningRecord,
  GuidedMigrationQuestionId,
  GuidedPrediction,
  Scenario
} from "@link-lab/contracts";
import { RunResultPanel } from "./RunResultPanel";
import { CurrentEventPanel } from "./CurrentEventPanel";
import { oValueText, stepOutcomeText, tValueText } from "../labels";

interface GuidedLearningReviewProps {
  record: GuidedLearningRecord;
  scenario: Scenario;
}

function predictionText(value: GuidedPrediction): string {
  return value === "yes" ? "会" : "不会";
}

const MIGRATION_QUESTION_LABELS: Record<GuidedMigrationQuestionId, string> = {
  alert: "是否会出现告警？",
  arrival: "是否仍有请求到达模拟数据？"
};

export function GuidedLearningReview({
  record,
  scenario
}: GuidedLearningReviewProps) {
  const nodeLabel = (id: string) =>
    scenario.nodes.find((node) => node.id === id)?.label ?? id;
  const migrationEvents = record.migration.result.events;
  const migrationInput = record.migration.input;

  return (
    <div className="guided-review" aria-label="引导实验回看">
      <div className="guided-review-meta">
        <p>
          保存时间：<time dateTime={record.savedAt}>{record.savedAt}</time>
        </p>
        <p className="hint">
          记录 ID：{record.id} · 场景版本 v{record.scenarioVersion}
        </p>
      </div>

      <section className="guided-review-section" aria-label="首次预测">
        <h3>首次预测</h3>
        <p>开启告警后，是否仍有请求到达模拟数据？</p>
        <p>
          你的预测：
          <strong>{predictionText(record.prediction)}</strong>
        </p>
      </section>

      <section
        className="guided-review-section"
        aria-label="两组对照"
      >
        <h3>两组对照</h3>
        <p className="guided-compare-map">
          基线：关闭告警 · 告警组：开启告警
        </p>
        <div className="guided-review-panels">
          <div className="guided-review-panel">
            <h4>基线（关闭告警）</h4>
            <RunResultPanel
              scenario={scenario}
              result={record.baseline.result}
              input={record.baseline.input}
            />
          </div>
          <div className="guided-review-panel">
            <h4>告警组（开启告警）</h4>
            <RunResultPanel
              scenario={scenario}
              result={record.alert.result}
              input={record.alert.input}
            />
          </div>
        </div>
      </section>

      <section className="guided-review-section" aria-label="有效证据">
        <h3>有效证据</h3>
        <p className="hint">
          所选事件 #{record.evidence.eventIndex} · 路径 {record.evidence.pathId}{" "}
          · {record.evidence.stepId} ·{" "}
          {stepOutcomeText[record.evidence.outcome]}
        </p>
        <CurrentEventPanel
          result={record.alert.result}
          eventIndex={record.evidence.eventIndex}
          nodeLabel={nodeLabel}
        />
      </section>

      <section className="guided-review-section" aria-label="迁移答案与反馈">
        <h3>迁移题答案与反馈</h3>
        <p className="hint">
          本题配置：预设 {migrationInput.presetId} · O{" "}
          {oValueText[migrationInput.conditions.O]} · T{" "}
          {tValueText[migrationInput.conditions.T]} · 防御{" "}
          {migrationInput.defenses.join("、") || "无"}
        </p>
        <div className="migration-feedback">
          {record.migration.feedbacks.map((feedback) => (
            <section
              key={feedback.questionId}
              className="migration-feedback-item"
              aria-label={
                feedback.questionId === "alert" ? "告警判定" : "到达判定"
              }
            >
              <h4>{MIGRATION_QUESTION_LABELS[feedback.questionId]}</h4>
              <p>你的答案：{predictionText(feedback.answer)}</p>
              <p>推演结果：{predictionText(feedback.actual)}</p>
              <p
                className={
                  feedback.isCorrect
                    ? "migration-judgement-correct"
                    : "migration-judgement-incorrect"
                }
              >
                判定：{feedback.isCorrect ? "回答正确" : "回答错误"}
              </p>
              <h5>事件依据</h5>
              {feedback.evidenceEventIndexes.length > 0 ? (
                <ul className="migration-evidence-list">
                  {feedback.evidenceEventIndexes.map((eventIndex) => {
                    const event = migrationEvents.find(
                      (item) => item.eventIndex === eventIndex
                    );
                    return (
                      <li key={eventIndex}>
                        #{eventIndex}
                        {event
                          ? ` · 路径 ${event.pathId} · ${event.stepId}`
                          : " · 响应中未返回对应事件"}
                        {event?.alert ? ` · ${event.alert.reason}` : null}
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p>本次响应没有相关事件。</p>
              )}
            </section>
          ))}
        </div>
      </section>
    </div>
  );
}
