import { useState, type FormEvent } from "react";

type Prediction = "yes" | "no";

type GuidedExperimentProps = {
  onExit: () => void;
};

const PREDICTION_OPTIONS: Array<{ id: Prediction; label: string }> = [
  { id: "yes", label: "会" },
  { id: "no", label: "不会" }
];

export function GuidedExperiment({ onExit }: GuidedExperimentProps) {
  const [prediction, setPrediction] = useState<Prediction | null>(null);
  const [submitted, setSubmitted] = useState(false);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (prediction === null || submitted) return;
    setSubmitted(true);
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
    </section>
  );
}
