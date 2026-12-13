import type { PathEvent } from "./index.js";
import type { GuidedPrediction } from "./guided-learning.js";

/** 列表摘要只携带证据事件的关键字段，避免一次性下发完整快照。 */
export type GuidedEvidenceSummary = Pick<
  PathEvent,
  "eventIndex" | "pathId" | "stepId" | "outcome"
>;

/**
 * 引导实验记录列表摘要。
 * 详情（三组输入/结果、完整事件、判定依据）由按 id 的只读接口返回，列表不携带。
 */
export interface GuidedLearningSummary {
  id: string;
  submissionId: string;
  savedAt: string;
  scenarioId: string;
  scenarioVersion: number;
  prediction: GuidedPrediction;
  evidence: GuidedEvidenceSummary;
  baselineAlertCount: number;
  alertAlertCount: number;
  migrationCorrectCount: number;
  migrationFeedbackCount: number;
}

export interface ListGuidedLearningResponse {
  records: GuidedLearningSummary[];
}
