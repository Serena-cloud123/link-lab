import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  GuidedLearningRecord,
  LearningRecord,
  RunRecord,
  SaveGuidedLearningRequest,
  Scenario
} from "@link-lab/contracts";
import { evaluateRun } from "@link-lab/engine";
import { buildServer } from "../src/app";

vi.mock("@link-lab/engine", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@link-lab/engine")>();
  return { ...actual, evaluateRun: vi.fn(actual.evaluateRun) };
});

const evaluateRunMock = vi.mocked(evaluateRun);

function validRequest(): SaveGuidedLearningRequest {
  return {
    submissionId: "6a5c1c10-8f4b-4b28-9d2c-6f50f2c78001",
    scenarioId: "campus-registration",
    scenarioVersion: 1,
    prediction: "yes",
    evidenceEventIndex: 7,
    migrationAnswers: { alert: "yes", arrival: "no" }
  };
}

function postGuided(app: FastifyInstance, payload: unknown) {
  return app.inject({
    method: "POST",
    url: "/api/guided-learning",
    payload: payload as object
  });
}

function getGuidedList(app: FastifyInstance) {
  return app.inject({ method: "GET", url: "/api/guided-learning" });
}

function getGuidedDetail(app: FastifyInstance, id: string) {
  return app.inject({
    method: "GET",
    url: `/api/guided-learning/${id}`
  });
}

function tableCount(dbPath: string, table: string): number {
  const db = new DatabaseSync(dbPath);
  try {
    const row = db.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get() as {
      count: number | bigint;
    };
    return Number(row.count);
  } finally {
    db.close();
  }
}

function seedLegacyDatabase(dbPath: string): {
  run: RunRecord;
  learning: LearningRecord;
} {
  const run: RunRecord = {
    id: "legacy-run",
    savedAt: "2026-01-01T00:00:00.000Z",
    scenarioId: "campus-registration",
    scenarioVersion: 1,
    input: {
      scenarioId: "campus-registration",
      presetId: "A",
      conditions: { O: "open", T: "granted" },
      defenses: []
    },
    result: { events: [], pathResults: [], alertCount: 0 },
    explanation: "旧记录解释原文",
    explanationSource: "template",
    explanationVersion: 1
  };
  const learning: LearningRecord = {
    id: "legacy-learning",
    runId: run.id,
    savedAt: "2026-01-01T00:01:00.000Z",
    questions: [],
    predictions: { Q1: "0", Q2: "2", Q3: "0" },
    feedbacks: [],
    resumedEventIndex: 3
  };

  const db = new DatabaseSync(dbPath);
  try {
    db.exec(`
      CREATE TABLE runs (
        id TEXT PRIMARY KEY,
        saved_at TEXT NOT NULL,
        scenario_id TEXT NOT NULL,
        scenario_version INTEGER NOT NULL,
        input_json TEXT NOT NULL,
        result_json TEXT NOT NULL,
        explanation TEXT NOT NULL,
        explanation_source TEXT NOT NULL,
        explanation_version INTEGER NOT NULL
      );
      CREATE TABLE learning_records (
        id TEXT PRIMARY KEY,
        run_id TEXT NOT NULL UNIQUE,
        saved_at TEXT NOT NULL,
        questions_json TEXT NOT NULL,
        predictions_json TEXT NOT NULL,
        feedbacks_json TEXT NOT NULL,
        resumed_event_index INTEGER
      );
    `);
    db.prepare(`
      INSERT INTO runs (
        id, saved_at, scenario_id, scenario_version, input_json, result_json,
        explanation, explanation_source, explanation_version
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      run.id,
      run.savedAt,
      run.scenarioId,
      run.scenarioVersion,
      JSON.stringify(run.input),
      JSON.stringify(run.result),
      run.explanation,
      run.explanationSource,
      run.explanationVersion
    );
    db.prepare(`
      INSERT INTO learning_records (
        id, run_id, saved_at, questions_json, predictions_json,
        feedbacks_json, resumed_event_index
      ) VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(
      learning.id,
      learning.runId,
      learning.savedAt,
      JSON.stringify(learning.questions),
      JSON.stringify(learning.predictions),
      JSON.stringify(learning.feedbacks),
      learning.resumedEventIndex
    );
  } finally {
    db.close();
  }
  return { run, learning };
}

describe("POST /api/guided-learning", () => {
  let dir: string;
  let dbPath: string;
  let app: FastifyInstance | null;
  let mutatedScenario: Scenario | null;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "link-lab-guided-learning-"));
    dbPath = join(dir, "link-lab.db");
    app = null;
    mutatedScenario = null;
    evaluateRunMock.mockClear();
  });

  afterEach(async () => {
    if (mutatedScenario) mutatedScenario.version = 1;
    if (app) await app.close();
    rmSync(dir, { recursive: true, force: true });
  });

  function startApp(): FastifyInstance {
    app = buildServer({ logger: false }, { dbPath });
    return app;
  }

  it("首次保存由服务端构造三组输入并返回完整持久化快照", async () => {
    const server = startApp();
    const response = await postGuided(server, validRequest());
    expect(response.statusCode).toBe(201);

    const record = response.json() as GuidedLearningRecord;
    expect(record.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(record.submissionId).toBe(validRequest().submissionId);
    expect(Number.isNaN(Date.parse(record.savedAt))).toBe(false);
    expect(record.scenarioId).toBe("campus-registration");
    expect(record.scenarioVersion).toBe(1);
    expect(record.prediction).toBe("yes");
    expect(record.baseline.input).toEqual({
      scenarioId: "campus-registration",
      presetId: "A",
      conditions: { O: "open", T: "granted" },
      defenses: []
    });
    expect(record.alert.input).toEqual({
      scenarioId: "campus-registration",
      presetId: "A",
      conditions: { O: "open", T: "granted" },
      defenses: ["D3"]
    });
    expect(record.migration.input).toEqual({
      scenarioId: "campus-registration",
      presetId: "B",
      conditions: { O: "closed", T: "granted" },
      defenses: ["D1", "D3"]
    });
    expect(record.baseline.result.alertCount).toBe(0);
    expect(record.alert.result.alertCount).toBe(2);
    expect(record.evidence).toMatchObject({
      eventIndex: 7,
      stepId: "B5",
      outcome: "data-arrived"
    });
    expect(record.migration.result.alertCount).toBe(1);
    expect(record.migration.answers).toEqual({ alert: "yes", arrival: "no" });
    expect(record.migration.feedbacks).toEqual([
      {
        questionId: "alert",
        answer: "yes",
        actual: "yes",
        isCorrect: true,
        evidenceEventIndexes: [1]
      },
      {
        questionId: "arrival",
        answer: "no",
        actual: "no",
        isCorrect: true,
        evidenceEventIndexes: [2, 4]
      }
    ]);
    expect(evaluateRunMock).toHaveBeenCalledTimes(3);
    expect(tableCount(dbPath, "guided_learning_records")).toBe(1);
    expect(tableCount(dbPath, "runs")).toBe(0);
    expect(tableCount(dbPath, "learning_records")).toBe(0);
  }, 10_000);

  it("保存成功但响应丢失后的相同重试返回原 id、savedAt 和完整快照", async () => {
    const server = startApp();
    const request = validRequest();
    const first = await postGuided(server, request);
    const firstRecord = first.json() as GuidedLearningRecord;
    expect(first.statusCode).toBe(201);
    expect(evaluateRunMock).toHaveBeenCalledTimes(3);

    // 同一内容故意使用不同 key 顺序，验证规范化而不是原始 JSON 字符串比较。
    const reordered = {
      migrationAnswers: {
        arrival: request.migrationAnswers.arrival,
        alert: request.migrationAnswers.alert
      },
      evidenceEventIndex: request.evidenceEventIndex,
      prediction: request.prediction,
      scenarioVersion: request.scenarioVersion,
      scenarioId: request.scenarioId,
      submissionId: request.submissionId
    };
    const retry = await postGuided(server, reordered);
    expect(retry.statusCode).toBe(200);
    expect(retry.json()).toEqual(firstRecord);
    expect(retry.json().id).toBe(firstRecord.id);
    expect(retry.json().savedAt).toBe(firstRecord.savedAt);
    expect(evaluateRunMock).toHaveBeenCalledTimes(3);
    expect(tableCount(dbPath, "guided_learning_records")).toBe(1);
  });

  it("并发相同提交只生成一行并全部返回同一记录", async () => {
    const server = startApp();
    const responses = await Promise.all(
      Array.from({ length: 6 }, () => postGuided(server, validRequest()))
    );
    const created = responses.find((response) => response.statusCode === 201);
    expect(created).toBeDefined();
    const record = created!.json() as GuidedLearningRecord;
    for (const response of responses) {
      expect([200, 201]).toContain(response.statusCode);
      expect(response.json()).toEqual(record);
    }
    expect(tableCount(dbPath, "guided_learning_records")).toBe(1);
  });

  it("并发同标识不同内容只有一份成功，另一份返回 409", async () => {
    const server = startApp();
    const request = validRequest();
    const changed = {
      ...request,
      migrationAnswers: { ...request.migrationAnswers, alert: "no" }
    };
    const responses = await Promise.all([
      postGuided(server, request),
      postGuided(server, changed)
    ]);
    expect(responses.map((response) => response.statusCode).sort()).toEqual([
      201, 409
    ]);
    expect(tableCount(dbPath, "guided_learning_records")).toBe(1);
  });

  it("同一标识换答案返回 409，原记录仍可按原请求取回", async () => {
    const server = startApp();
    const request = validRequest();
    const first = await postGuided(server, request);
    const firstRecord = first.json() as GuidedLearningRecord;
    const changed = {
      ...request,
      migrationAnswers: { ...request.migrationAnswers, arrival: "yes" }
    };

    const conflict = await postGuided(server, changed);
    expect(conflict.statusCode).toBe(409);
    expect(conflict.json()).toMatchObject({
      message: "提交标识已用于另一份实验内容"
    });
    expect(tableCount(dbPath, "guided_learning_records")).toBe(1);
    expect(evaluateRunMock).toHaveBeenCalledTimes(3);

    const original = await postGuided(server, request);
    expect(original.statusCode).toBe(200);
    expect(original.json()).toEqual(firstRecord);
  });

  it("新提交标识可保存独立实验记录", async () => {
    const server = startApp();
    const first = await postGuided(server, validRequest());
    const secondRequest = {
      ...validRequest(),
      submissionId: "6a5c1c10-8f4b-4b28-9d2c-6f50f2c78002"
    };
    const second = await postGuided(server, secondRequest);
    expect(second.statusCode).toBe(201);
    expect(second.json().id).not.toBe(first.json().id);
    expect(tableCount(dbPath, "guided_learning_records")).toBe(2);
  });

  it("缺字段、非法值和伪造结果或判定均为 400，且不推演不写库", async () => {
    const server = startApp();
    const missingSubmission = validRequest() as Record<string, unknown>;
    delete missingSubmission.submissionId;
    const missingPrediction = validRequest() as Record<string, unknown>;
    delete missingPrediction.prediction;
    const missingEvidence = validRequest() as Record<string, unknown>;
    delete missingEvidence.evidenceEventIndex;
    const missingArrival = validRequest() as unknown as {
      migrationAnswers: Record<string, unknown>;
    };
    delete missingArrival.migrationAnswers.arrival;

    const invalidCases: unknown[] = [
      missingSubmission,
      missingPrediction,
      missingEvidence,
      missingArrival,
      { ...validRequest(), submissionId: "not-a-uuid" },
      { ...validRequest(), prediction: "maybe" },
      { ...validRequest(), scenarioId: "other-scenario" },
      { ...validRequest(), evidenceEventIndex: -1 },
      { ...validRequest(), baselineInput: { defenses: [] } },
      { ...validRequest(), result: { alertCount: 999 } },
      { ...validRequest(), isCorrect: true },
      {
        ...validRequest(),
        migrationAnswers: {
          ...validRequest().migrationAnswers,
          feedback: { isCorrect: true }
        }
      }
    ];

    for (const payload of invalidCases) {
      const response = await postGuided(server, payload);
      expect(response.statusCode).toBe(400);
    }
    expect(evaluateRunMock).not.toHaveBeenCalled();
    expect(tableCount(dbPath, "guided_learning_records")).toBe(0);
  });

  it("证据必须按实际 eventIndex 指向开启告警组的数据到达事件", async () => {
    const server = startApp();
    for (const evidenceEventIndex of [1, 99]) {
      const response = await postGuided(server, {
        ...validRequest(),
        evidenceEventIndex
      });
      expect(response.statusCode).toBe(400);
      expect(response.json()).toMatchObject({
        message: "有效证据必须是开启告警组中的数据到达事件"
      });
    }
    expect(tableCount(dbPath, "guided_learning_records")).toBe(0);
  });

  it("已保存提交在当前场景版本变化后仍返回 200 和原完整快照", async () => {
    const server = startApp();
    const request = validRequest();
    const first = await postGuided(server, request);
    const firstRecord = first.json() as GuidedLearningRecord;
    mutatedScenario = evaluateRunMock.mock.calls[0][0];
    mutatedScenario.version = 2;

    const retry = await postGuided(server, request);
    expect(retry.statusCode).toBe(200);
    expect(retry.json()).toEqual(firstRecord);
    expect(retry.json().id).toBe(firstRecord.id);
    expect(retry.json().savedAt).toBe(firstRecord.savedAt);
    expect(evaluateRunMock).toHaveBeenCalledTimes(3);
    expect(tableCount(dbPath, "guided_learning_records")).toBe(1);
  });

  it("从未保存的新提交携带过期场景版本返回 409，且不新增记录", async () => {
    const server = startApp();
    // 通过一次普通推演取得应用当前持有的同一场景对象，再模拟版本升级。
    await server.inject({
      method: "POST",
      url: "/api/evaluations",
      payload: {
        scenarioId: "campus-registration",
        presetId: "A",
        conditions: { O: "open", T: "granted" },
        defenses: []
      }
    });
    mutatedScenario = evaluateRunMock.mock.calls[0][0];
    mutatedScenario.version = 2;
    evaluateRunMock.mockClear();

    const response = await postGuided(server, validRequest());
    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({
      message: "场景版本已更新，请重新完成实验"
    });
    expect(evaluateRunMock).not.toHaveBeenCalled();
    expect(tableCount(dbPath, "guided_learning_records")).toBe(0);
  });

  it("不含新表的旧库可继续读取旧记录并保存新快照", async () => {
    const legacy = seedLegacyDatabase(dbPath);
    const server = startApp();

    const oldRun = await server.inject({
      method: "GET",
      url: `/api/runs/${legacy.run.id}`
    });
    expect(oldRun.statusCode).toBe(200);
    expect(oldRun.json()).toEqual(legacy.run);
    const oldLearning = await server.inject({
      method: "GET",
      url: `/api/runs/${legacy.run.id}/learning`
    });
    expect(oldLearning.statusCode).toBe(200);
    expect(oldLearning.json()).toEqual(legacy.learning);

    const created = await postGuided(server, validRequest());
    expect(created.statusCode).toBe(201);
    expect(tableCount(dbPath, "guided_learning_records")).toBe(1);
    expect(tableCount(dbPath, "runs")).toBe(1);
    expect(tableCount(dbPath, "learning_records")).toBe(1);

    const oldRunAfterSave = await server.inject({
      method: "GET",
      url: `/api/runs/${legacy.run.id}`
    });
    expect(oldRunAfterSave.json()).toEqual(legacy.run);
  });
});

describe("GET /api/guided-learning 列表与详情（只读、零推演、零写入）", () => {
  let dir: string;
  let dbPath: string;
  let app: FastifyInstance | null;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "link-lab-guided-records-"));
    dbPath = join(dir, "link-lab.db");
    app = null;
    evaluateRunMock.mockClear();
  });

  afterEach(async () => {
    if (app) await app.close();
    rmSync(dir, { recursive: true, force: true });
  });

  function startApp(): FastifyInstance {
    app = buildServer({ logger: false }, { dbPath });
    return app;
  }

  async function saveOne(submissionId: string): Promise<GuidedLearningRecord> {
    const server = startApp();
    const response = await postGuided(server, {
      ...validRequest(),
      submissionId
    });
    expect(response.statusCode).toBe(201);
    return response.json() as GuidedLearningRecord;
  }

  it("空库时列表返回空数组，且不触发推演", async () => {
    const server = startApp();
    const list = await getGuidedList(server);
    expect(list.statusCode).toBe(200);
    expect(list.json()).toEqual({ records: [] });
    expect(evaluateRunMock).not.toHaveBeenCalled();
  });

  it("保存一条后列表返回摘要，字段完整且读取不再次推演", async () => {
    const saved = await saveOne("10000000-0000-4000-8000-000000000001");
    // 保存阶段会推演；清空计数后验证只读接口不再推演
    evaluateRunMock.mockClear();

    const list = await getGuidedList(app!);
    expect(list.statusCode).toBe(200);
    const body = list.json() as { records: unknown[] };
    expect(body.records).toHaveLength(1);
    expect(body.records[0]).toMatchObject({
      id: saved.id,
      savedAt: saved.savedAt,
      prediction: "yes",
      evidence: { eventIndex: 7, outcome: "data-arrived" },
      baselineAlertCount: 0,
      alertAlertCount: 2,
      migrationCorrectCount: 2,
      migrationFeedbackCount: 2
    });
    expect(evaluateRunMock).not.toHaveBeenCalled();
    expect(tableCount(dbPath, "guided_learning_records")).toBe(1);
  });

  it("按 id 取详情返回完整持久化快照，不推演、不写新行", async () => {
    const saved = await saveOne("10000000-0000-4000-8000-000000000002");
    const rowsBefore = tableCount(dbPath, "guided_learning_records");
    evaluateRunMock.mockClear();

    const detail = await getGuidedDetail(app!, saved.id);
    expect(detail.statusCode).toBe(200);
    expect(detail.json()).toEqual(saved);
    expect(evaluateRunMock).not.toHaveBeenCalled();
    expect(tableCount(dbPath, "guided_learning_records")).toBe(rowsBefore);
  });

  it("不存在的 id 返回 404 与提示消息", async () => {
    const server = startApp();
    const detail = await getGuidedDetail(server, "missing-id");
    expect(detail.statusCode).toBe(404);
    expect((detail.json() as { message: string }).message).toBe(
      "引导实验记录不存在"
    );
  });

  it("反复读取列表与详情不新增记录行", async () => {
    await saveOne("10000000-0000-4000-8000-000000000003");
    const before = tableCount(dbPath, "guided_learning_records");
    const server = app!;
    await getGuidedList(server);
    const again = await getGuidedList(server);
    const id = (
      again.json() as { records: Array<{ id: string }> }
    ).records[0].id;
    await getGuidedDetail(server, id);
    await getGuidedDetail(server, id);
    expect(tableCount(dbPath, "guided_learning_records")).toBe(before);
  });

  it("旧库（打开前无引导表）列表为空、详情 404 且不报错", async () => {
    seedLegacyDatabase(dbPath); // 仅建 runs / learning_records，无 guided 表
    const server = startApp();
    const list = await getGuidedList(server);
    expect(list.statusCode).toBe(200);
    expect(list.json()).toEqual({ records: [] });
    const detail = await getGuidedDetail(server, "any");
    expect(detail.statusCode).toBe(404);
  });
});
