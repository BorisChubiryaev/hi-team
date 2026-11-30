import assert from "node:assert/strict";
import { test } from "node:test";
import { buildReviewDraft } from "./review-draft";

test("an outage draft includes earlier evidence relevant to the personal focus", () => {
  const draft = buildReviewDraft({
    periodLabel: "Весь 2026 год",
    userName: "Тестовый сотрудник",
    focus: "Хочу подчеркнуть наставничество",
    stats: { weeksReported: 2, weeksTotal: 52, projects: 1, blockers: 0 },
    projects: [{
      name: "Аналитика",
      weeks: [
        { weekLabel: "Январь", done: "Организовал наставничество для стажёров", blockers: "", plans: "" },
        { weekLabel: "Декабрь", done: "Обновил отчёт", blockers: "", plans: "Согласовать сроки" },
      ],
    }],
  });

  assert.match(draft, /2 из 52 недель/);
  assert.match(draft, /Хочу подчеркнуть наставничество/);
  assert.match(draft, /Сделано \(Январь\): Организовал наставничество для стажёров/);
  assert.match(draft, /Планы \(Декабрь\): Согласовать сроки/);
});
