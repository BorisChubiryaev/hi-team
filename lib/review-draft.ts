import type { ReviewInput } from "@/lib/openrouter";

const MAX_PROJECTS = 15;

/** Подбор примеров для черновика, когда внешний сервис ИИ недоступен. */
export function buildReviewDraft(input: ReviewInput): string {
  const focus = input.focus?.trim();
  const keywords = focus?.toLowerCase().match(/[а-яёa-z0-9]{4,}/gu) ?? [];
  const score = (text: string) => {
    const lower = text.toLowerCase();
    return keywords.filter((keyword) => lower.includes(keyword.slice(0, 5))).length;
  };
  const projects = input.projects.map((project) => {
    const fields = [
      ["done", "Сделано"],
      ["blockers", "Блокеры"],
      ["plans", "Планы"],
    ] as const;
    const examples = fields.flatMap(([field, title]) => {
      const entries = project.weeks.flatMap((week) => {
        const text = week[field].trim().replace(/\s+/g, " ");
        return text ? [{ text, week: week.weekLabel, relevance: score(text) }] : [];
      });
      const relevant = entries.reduce<(typeof entries)[number] | undefined>(
        (best, entry) => (!best || entry.relevance >= best.relevance ? entry : best),
        undefined,
      );
      if (!relevant) return [];
      const text = relevant.text.length > 220 ? relevant.text.slice(0, 220).trimEnd() + "…" : relevant.text;
      return [{ text: `- ${title} (${relevant.week}): ${text}`, relevance: relevant.relevance }];
    });
    return {
      name: project.name,
      examples,
      relevance: score(project.name) + examples.reduce((total, example) => total + example.relevance, 0),
    };
  }).filter((project) => project.examples.length > 0);

  projects.sort((a, b) => b.relevance - a.relevance);
  return [
    `# Черновик к встрече — ${input.periodLabel}`,
    `Отчёты сданы за ${input.stats.weeksReported} из ${input.stats.weeksTotal} недель. Проектов за период: ${input.stats.projects}.`,
    ...(focus ? [`**Личный акцент**\n\n${focus}`] : []),
    ...projects.slice(0, MAX_PROJECTS).map((project) =>
      `## ${project.name}\n\n${project.examples.map(({ text }) => text).join("\n")}`,
    ),
    ...(projects.length > MAX_PROJECTS
      ? [`В черновике показаны примеры по ${MAX_PROJECTS} из ${projects.length} проектов с записями.`]
      : []),
  ].join("\n\n");
}
