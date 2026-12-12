import { createHash } from "node:crypto";
import type {
  GuidedLearningSnapshot,
  GuidedMigrationFeedback,
  GuidedPrediction,
  PathEvent,
  PathResult,
  RunInput,
  RunResult,
  SaveGuidedLearningRequest,
  Scenario
} from "@link-lab/contracts";
import { evaluateRun } from "@link-lab/engine";

export class InvalidGuidedEvidenceError extends Error {
  constructor() {
    super("有效证据必须是开启告警组中的数据到达事件");
    this.name = "InvalidGuidedEvidenceError";
  }
}

/** 固定字段顺序，避免同一内容仅因 JSON key 顺序不同而得到不同指纹。 */
export function guidedLearningRequestHash(
  request: SaveGuidedLearningRequest
): string {
  const normalized = {
    submissionId: request.submissionId,
    scenarioId: request.scenarioId,
    scenarioVersion: request.scenarioVersion,
    prediction: request.prediction,
    evidenceEventIndex: request.evidenceEventIndex,
    migrationAnswers: {
      alert: request.migrationAnswers.alert,
      arrival: request.migrationAnswers.arrival
    }
  };
  return createHash("sha256").update(JSON.stringify(normalized)).digest("hex");
}

function predictionOf(actual: boolean): GuidedPrediction {
  return actual ? "yes" : "no";
}

/** 与引导页的事件依据规则一致，但这里只依据服务端重算结果。 */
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

function buildMigrationFeedbacks(
  result: RunResult,
  answers: SaveGuidedLearningRequest["migrationAnswers"]
): GuidedMigrationFeedback[] {
  const alertActual = predictionOf(result.alertCount > 0);
  const arrivalActual = predictionOf(
    result.pathResults.some((path) => path.outcome === "reached")
  );
  const arrivalEvidence = result.pathResults
    .map((pathResult) => pathEvidenceEvent(result, pathResult))
    .filter((event): event is PathEvent => event !== null)
    .map((event) => event.eventIndex);

  return [
    {
      questionId: "alert",
      answer: answers.alert,
      actual: alertActual,
      isCorrect: answers.alert === alertActual,
      evidenceEventIndexes: result.events
        .filter((event) => event.alert)
        .map((event) => event.eventIndex)
    },
    {
      questionId: "arrival",
      answer: answers.arrival,
      actual: arrivalActual,
      isCorrect: answers.arrival === arrivalActual,
      evidenceEventIndexes: arrivalEvidence
    }
  ];
}

/** 三次推演和证据核验都在首次写库前完成，客户端不能提供结果或判定。 */
export function buildGuidedLearningSnapshot(
  scenario: Scenario,
  request: SaveGuidedLearningRequest
): GuidedLearningSnapshot {
  const presetA = scenario.presets.find((preset) => preset.id === "A")!;
  const presetB = scenario.presets.find((preset) => preset.id === "B")!;
  const baselineInput: RunInput = {
    scenarioId: scenario.id,
    presetId: "A",
    conditions: { ...presetA.conditions },
    defenses: []
  };
  const alertInput: RunInput = {
    scenarioId: scenario.id,
    presetId: "A",
    conditions: { ...presetA.conditions },
    defenses: ["D3"]
  };
  const migrationInput: RunInput = {
    scenarioId: scenario.id,
    presetId: "B",
    conditions: { ...presetB.conditions },
    defenses: ["D1", "D3"]
  };

  const baselineResult = evaluateRun(scenario, baselineInput);
  const alertResult = evaluateRun(scenario, alertInput);
  const evidence = alertResult.events.find(
    (event) => event.eventIndex === request.evidenceEventIndex
  );
  if (!evidence || evidence.outcome !== "data-arrived") {
    throw new InvalidGuidedEvidenceError();
  }

  const migrationResult = evaluateRun(scenario, migrationInput);
  return {
    prediction: request.prediction,
    baseline: { input: baselineInput, result: baselineResult },
    alert: { input: alertInput, result: alertResult },
    evidence,
    migration: {
      input: migrationInput,
      result: migrationResult,
      answers: { ...request.migrationAnswers },
      feedbacks: buildMigrationFeedbacks(
        migrationResult,
        request.migrationAnswers
      )
    }
  };
}
