import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import Fastify, { type FastifyInstance, type FastifyServerOptions } from "fastify";
import type {
  GuidedLearningRecord,
  LearningRecord,
  RunInput,
  RunRecord,
  SaveGuidedLearningRequest,
  SaveLearningRequest,
  Scenario
} from "@link-lab/contracts";
import { evaluateRun } from "@link-lab/engine";
import {
  createGuidedLearningStore,
  createLearningStore,
  createRunStore,
  openRunDatabase,
  resolveDatabasePath
} from "./db.ts";
import {
  InvalidGuidedEvidenceError,
  buildGuidedLearningSnapshot,
  guidedLearningRequestHash
} from "./guided-learning.ts";
import {
  EXPLANATION_SOURCE,
  EXPLANATION_VERSION,
  buildRunExplanation
} from "./explanation.ts";
import {
  LEARNING_QUESTIONS,
  buildLearningFeedback,
  validatePredictions
} from "./learning.ts";
import { verifyRunRecord } from "./verify.ts";

const scenarioUrl = new URL(
  "../../../scenarios/campus-registration/v1.json",
  import.meta.url
);

function loadScenario(): Scenario {
  try {
    return JSON.parse(readFileSync(scenarioUrl, "utf8")) as Scenario;
  } catch (error) {
    throw new Error(
      `无法读取固定场景文件：${fileURLToPath(scenarioUrl)}（${
        error instanceof Error ? error.message : String(error)
      }）`,
      { cause: error }
    );
  }
}

const scenario = loadScenario();

/* 只使用 JSON Schema 在 HTTP 边界校验；不额外写手写校验函数。 */
const runInputSchema = {
  type: "object",
  additionalProperties: false,
  required: ["scenarioId", "conditions", "defenses"],
  properties: {
    scenarioId: { type: "string", const: "campus-registration" },
    presetId: { type: "string", enum: ["A", "B", "C"] },
    conditions: {
      type: "object",
      additionalProperties: false,
      required: ["O", "T"],
      properties: {
        O: { type: "string", enum: ["open", "closed"] },
        T: { type: "string", enum: ["granted", "revoked"] }
      }
    },
    defenses: {
      type: "array",
      uniqueItems: true,
      maxItems: 3,
      items: { type: "string", enum: ["D1", "D2", "D3"] }
    }
  }
};

const guidedLearningInputSchema = {
  type: "object",
  additionalProperties: false,
  required: [
    "submissionId",
    "scenarioId",
    "scenarioVersion",
    "prediction",
    "evidenceEventIndex",
    "migrationAnswers"
  ],
  properties: {
    submissionId: { type: "string", format: "uuid" },
    scenarioId: { type: "string", const: "campus-registration" },
    scenarioVersion: { type: "integer", minimum: 1 },
    prediction: { type: "string", enum: ["yes", "no"] },
    evidenceEventIndex: { type: "integer", minimum: 0 },
    migrationAnswers: {
      type: "object",
      additionalProperties: false,
      required: ["alert", "arrival"],
      properties: {
        alert: { type: "string", enum: ["yes", "no"] },
        arrival: { type: "string", enum: ["yes", "no"] }
      }
    }
  }
};

/**
 * 学习记录提交体：只接收 runId、三题预测与可选恢复下标。
 * additionalProperties: false 会拒绝 answers / feedbacks 等越权字段，
 * 后端不信任客户端给出的正确答案或路径结论。
 */
const learningInputSchema = {
  type: "object",
  additionalProperties: false,
  required: ["runId", "predictions"],
  properties: {
    runId: { type: "string", minLength: 1 },
    predictions: {
      type: "object",
      additionalProperties: false,
      required: ["Q1", "Q2", "Q3"],
      properties: {
        Q1: { type: "string" },
        Q2: { type: "string" },
        Q3: { type: "string" }
      }
    },
    resumedEventIndex: {
      anyOf: [{ type: "integer", minimum: 0 }, { type: "null" }]
    }
  }
};

export interface StorageOptions {
  dbPath?: string;
}

export function buildServer(
  options: FastifyServerOptions = { logger: true },
  storageOptions: StorageOptions = {}
): FastifyInstance {
  const app = Fastify({
    ...options,
    // Fastify 默认 removeAdditional 会静默删除多余字段，这里改为直接返回 400。
    ajv: { customOptions: { removeAdditional: false } }
  });

  const db = openRunDatabase(
    storageOptions.dbPath ?? resolveDatabasePath()
  );
  const runStore = createRunStore(db);
  const learningStore = createLearningStore(db);
  const guidedLearningStore = createGuidedLearningStore(db);
  let databaseClosed = false;
  app.addHook("onClose", async () => {
    if (databaseClosed) return;
    databaseClosed = true;
    db.close();
  });

  app.get("/health", async () => ({
    status: "ok",
    service: "@link-lab/api"
  }));

  app.get("/api/scenarios/campus-registration", async () => scenario);

  app.post(
    "/api/evaluations",
    { schema: { body: runInputSchema } },
    async (request) => {
      return evaluateRun(scenario, request.body as RunInput);
    }
  );

  app.post(
    "/api/guided-learning",
    { schema: { body: guidedLearningInputSchema } },
    async (request, reply) => {
      const body = request.body as SaveGuidedLearningRequest;
      try {
        const requestHash = guidedLearningRequestHash(body);
        // 已保存提交优先于当前场景版本：相同重试永远返回原快照。
        const existing = guidedLearningStore.findBySubmissionId(
          body.submissionId
        );
        if (existing) {
          if (existing.requestHash !== requestHash) {
            return reply.code(409).send({
              statusCode: 409,
              error: "Conflict",
              message: "提交标识已用于另一份实验内容"
            });
          }
          return reply.code(200).send(existing.record);
        }

        // 只有首次保存才要求请求版本与当前场景一致。
        if (body.scenarioVersion !== scenario.version) {
          return reply.code(409).send({
            statusCode: 409,
            error: "Conflict",
            message: "场景版本已更新，请重新完成实验"
          });
        }

        const snapshot = buildGuidedLearningSnapshot(scenario, body);
        const record: GuidedLearningRecord = {
          id: randomUUID(),
          submissionId: body.submissionId,
          savedAt: new Date().toISOString(),
          scenarioId: scenario.id,
          scenarioVersion: body.scenarioVersion,
          ...snapshot
        };
        const stored = guidedLearningStore.insert(record, requestHash);
        // 预查到写入之间可能被同标识请求抢先，最终以库中唯一行和指纹为准。
        if (stored.requestHash !== requestHash) {
          return reply.code(409).send({
            statusCode: 409,
            error: "Conflict",
            message: "提交标识已用于另一份实验内容"
          });
        }
        return reply.code(stored.created ? 201 : 200).send(stored.record);
      } catch (error) {
        if (error instanceof InvalidGuidedEvidenceError) {
          return reply.code(400).send({
            statusCode: 400,
            error: "Bad Request",
            message: error.message
          });
        }
        request.log.error(error);
        return reply.code(500).send({
          statusCode: 500,
          error: "Internal Server Error",
          message: "保存引导学习记录失败"
        });
      }
    }
  );

  /**
   * 引导实验记录列表：只读摘要，不推演、不写库。
   * 完整快照由按 id 的详情接口返回。
   */
  app.get("/api/guided-learning", async (request, reply) => {
    try {
      return { records: guidedLearningStore.listSummaries() };
    } catch (error) {
      request.log.error(error);
      return reply.code(500).send({
        statusCode: 500,
        error: "Internal Server Error",
        message: "读取引导实验记录列表失败"
      });
    }
  });

  /** 引导实验记录详情：只读返回持久化快照，不推演、不写库；不存在返回 404。 */
  app.get("/api/guided-learning/:id", async (request, reply) => {
    const { id } = request.params as { id: string };
    try {
      const stored = guidedLearningStore.findById(id);
      if (!stored) {
        return reply.code(404).send({
          statusCode: 404,
          error: "Not Found",
          message: "引导实验记录不存在"
        });
      }
      return stored.record;
    } catch (error) {
      request.log.error(error);
      return reply.code(500).send({
        statusCode: 500,
        error: "Internal Server Error",
        message: "读取引导实验记录失败"
      });
    }
  });

  app.post(
    "/api/runs",
    { schema: { body: runInputSchema } },
    async (request, reply) => {
      const input = request.body as RunInput;
      try {
        const result = evaluateRun(scenario, input);
        const record: RunRecord = {
          id: randomUUID(),
          savedAt: new Date().toISOString(),
          scenarioId: scenario.id,
          scenarioVersion: scenario.version,
          input,
          result,
          explanation: buildRunExplanation(result),
          explanationSource: EXPLANATION_SOURCE,
          explanationVersion: EXPLANATION_VERSION
        };
        runStore.insert(record);
        return reply.code(201).send(record);
      } catch (error) {
        request.log.error(error);
        return reply.code(500).send({
          statusCode: 500,
          error: "Internal Server Error",
          message: "保存运行失败"
        });
      }
    }
  );

  app.get("/api/runs", async (request, reply) => {
    try {
      const summaries = runStore.listRuns();
      return { runs: summaries };
    } catch (error) {
      request.log.error(error);
      return reply.code(500).send({
        statusCode: 500,
        error: "Internal Server Error",
        message: "读取运行列表失败"
      });
    }
  });

  app.get("/api/runs/:id", async (request, reply) => {
    const { id } = request.params as { id: string };
    try {
      const record = runStore.findById(id);
      if (!record) {
        return reply.code(404).send({
          statusCode: 404,
          error: "Not Found",
          message: "运行记录不存在"
        });
      }
      return record;
    } catch (error) {
      request.log.error(error);
      return reply.code(500).send({
        statusCode: 500,
        error: "Internal Server Error",
        message: "读取运行记录失败"
      });
    }
  });

  /**
   * 显式版本核对：只读。
   * 不写库、不重新生成解释、不改已保存事件与学习记录。
   * 用 POST 表达「执行一次核对」，不使用 GET /api/runs/:id/verification。
   */
  app.post("/api/runs/:id/verify", async (request, reply) => {
    const { id } = request.params as { id: string };
    try {
      const record = runStore.findById(id);
      if (!record) {
        return reply.code(404).send({
          statusCode: 404,
          error: "Not Found",
          message: "运行记录不存在"
        });
      }
      return verifyRunRecord(scenario, record);
    } catch (error) {
      request.log.error(error);
      return reply.code(500).send({
        statusCode: 500,
        error: "Internal Server Error",
        message: "核对运行记录失败"
      });
    }
  });

  /* ---------- 三题与学习记录 ---------- */

  app.get("/api/learning/questions", async () => ({
    // 只下发题干、选项与固定配置；correctOption 只在 POST 响应里出现
    questions: LEARNING_QUESTIONS
  }));

  app.post(
    "/api/learning",
    { schema: { body: learningInputSchema } },
    async (request, reply) => {
      const body = request.body as SaveLearningRequest;
      try {
        if (!runStore.findById(body.runId)) {
          return reply.code(404).send({
            statusCode: 404,
            error: "Not Found",
            message: "运行记录不存在"
          });
        }

        // 只校验选项是否属于该题；对错完全由后端推演决定
        const invalid = validatePredictions(body.predictions);
        if (invalid) {
          return reply.code(400).send({
            statusCode: 400,
            error: "Bad Request",
            message: invalid
          });
        }

        const feedbacks = buildLearningFeedback(scenario, body.predictions);
        const record: LearningRecord = {
          id: randomUUID(),
          runId: body.runId,
          savedAt: new Date().toISOString(),
          questions: LEARNING_QUESTIONS,
          predictions: body.predictions,
          feedbacks,
          resumedEventIndex: body.resumedEventIndex ?? null
        };

        // 同一 runId 覆盖写入（UNIQUE + ON CONFLICT）
        return reply.code(200).send(learningStore.upsert(record));
      } catch (error) {
        request.log.error(error);
        return reply.code(500).send({
          statusCode: 500,
          error: "Internal Server Error",
          message: "保存学习记录失败"
        });
      }
    }
  );

  app.get("/api/runs/:id/learning", async (request, reply) => {
    const { id } = request.params as { id: string };
    try {
      if (!runStore.findById(id)) {
        return reply.code(404).send({
          statusCode: 404,
          error: "Not Found",
          message: "运行记录不存在"
        });
      }
      const record = learningStore.findByRunId(id);
      if (!record) {
        // 与「运行不存在」区分：前端把这条当正常空态处理
        return reply.code(404).send({
          statusCode: 404,
          error: "Not Found",
          message: "该运行暂无学习记录"
        });
      }
      return record;
    } catch (error) {
      request.log.error(error);
      return reply.code(500).send({
        statusCode: 500,
        error: "Internal Server Error",
        message: "读取学习记录失败"
      });
    }
  });

  return app;
}
