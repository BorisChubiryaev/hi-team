import assert from "node:assert/strict";
import { test } from "node:test";
import { writeReviewPrep } from "./openrouter";

test("review analysis uses every week and carries the personal focus into the final review", async (t) => {
  const previousKey = process.env.OPENROUTER_API_KEY;
  const previousModel = process.env.OPENROUTER_MODEL;
  process.env.OPENROUTER_API_KEY = "test-key";
  process.env.OPENROUTER_MODEL = "test/model";
  t.after(() => {
    if (previousKey === undefined) delete process.env.OPENROUTER_API_KEY;
    else process.env.OPENROUTER_API_KEY = previousKey;
    if (previousModel === undefined) delete process.env.OPENROUTER_MODEL;
    else process.env.OPENROUTER_MODEL = previousModel;
  });

  const focus = "Хочу подчеркнуть наставничество";
  const weeks = Array.from({ length: 52 }, (_, i) => ({
    weekLabel: `W${i + 1}`,
    done: `Работа за неделю ${i + 1}. ` + "Подготовил материалы и обучил коллег. ".repeat(34),
    blockers: "",
    plans: "",
  }));
  const finalReview = [
    "## Главные достижения",
    "## Вклад по проектам",
    "## Преодолённые сложности",
    "## Рост и развитие",
    "## Планы и амбиции на следующий квартал",
    "## Что обсудить с руководителем",
  ].map((heading) => `${heading}\n- Подготовил материалы и обучил коллег.`).join("\n\n");
  const reviewNotes: string[] = [];
  const weeksSeen = new Set<string>();
  let finalRequests = 0;

  t.mock.method(globalThis, "fetch", async (_url: string, request: RequestInit) => {
    const { messages } = JSON.parse(String(request.body));
    const prompt: string = messages[1].content;
    assert.ok(prompt.includes(focus));
    let content: string;

    if (prompt.includes("Часть недельных отчётов")) {
      const weeksInChunk = [...prompt.matchAll(/^Неделя (W\d+):$/gm)].map((match) => match[1]);
      assert.ok(weeksInChunk.length > 0);
      for (const week of weeksInChunk) weeksSeen.add(week);
      content = `Заметки по неделям ${weeksInChunk.join(", ")}`;
      reviewNotes.push(content);
    } else {
      finalRequests++;
      assert.ok(reviewNotes.length > 1);
      assert.ok(reviewNotes.every((note) => prompt.includes(note)));
      content = finalReview;
    }

    return Response.json({ model: "test/model", choices: [{ message: { content } }] });
  });

  const result = await writeReviewPrep({
    periodLabel: "Весь 2026 год",
    userName: "Тестовый сотрудник",
    focus,
    stats: { weeksReported: 52, weeksTotal: 52, projects: 1, blockers: 0 },
    projects: [{ name: "Обучение", weeks }],
  });

  assert.deepEqual(weeksSeen, new Set(weeks.map(({ weekLabel }) => weekLabel)));
  assert.equal(finalRequests, 1);
  assert.deepEqual(result, { content: finalReview, model: "test/model" });
});
