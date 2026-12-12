import type { PathEvent, RunInput, RunResult } from "./index.js";

export type GuidedPrediction = "yes" | "no";
export type GuidedMigrationQuestionId = "alert" | "arrival";

export interface GuidedMigrationAnswers {
  alert: GuidedPrediction;
  arrival: GuidedPrediction;
}

/** 客户端只提交作答与证据引用，运行输入、结果和判定均由服务端生成。 */
export interface SaveGuidedLearningRequest {
  submissionId: string;
  scenarioId: string;
  scenarioVersion: number;
  prediction: GuidedPrediction;
  evidenceEventIndex: number;
  migrationAnswers: GuidedMigrationAnswers;
}

export interface GuidedRunSnapshot {
  input: RunInput;
  result: RunResult;
}

export interface GuidedMigrationFeedback {
  questionId: GuidedMigrationQuestionId;
  answer: GuidedPrediction;
  actual: GuidedPrediction;
  isCorrect: boolean;
  evidenceEventIndexes: number[];
}

export interface GuidedMigrationSnapshot extends GuidedRunSnapshot {
  answers: GuidedMigrationAnswers;
  feedbacks: GuidedMigrationFeedback[];
}

export interface GuidedLearningSnapshot {
  prediction: GuidedPrediction;
  baseline: GuidedRunSnapshot;
  alert: GuidedRunSnapshot;
  evidence: PathEvent;
  migration: GuidedMigrationSnapshot;
}

export interface GuidedLearningRecord extends GuidedLearningSnapshot {
  id: string;
  submissionId: string;
  savedAt: string;
  scenarioId: string;
  scenarioVersion: number;
}

export type SaveGuidedLearningResponse = GuidedLearningRecord;
