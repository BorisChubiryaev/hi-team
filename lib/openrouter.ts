// Обёртка над OpenRouter Chat Completions для суммаризации недельных отчётов.
// Ключ берётся только из серверного окружения и никогда не уходит в браузер.

const OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions";
const OPENROUTER_MODELS_URL = "https://openrouter.ai/api/v1/models";

// Слуги бесплатных моделей на OpenRouter регулярно снимают/переименовывают,
// поэтому НЕ хардкодим их: живой список берём у самого OpenRouter в рантайме
// (discoverFreeModels) и выбираем первую рабочую. Если задан OPENROUTER_MODEL —
// пробуем его первым (напр. платная модель при пополненном балансе).
// Статический резерв на случай, если /models недоступен (сеть/лимит).
const FALLBACK_MODELS = [
  "meta-llama/llama-3.3-70b-instruct:free",
  "deepseek/deepseek-chat-v3-0324:free",
  "qwen/qwen-2.5-72b-instruct:free",
];

// Приоритет семейств для русскоязычных деловых сводок (чем раньше — тем выше).
const FREE_PREFERENCE = [
  "llama-3.3",
  "llama-3.1",
  "deepseek",
  "qwen",
  "mistral",
  "gemini",
  "gemma",
];

// Кэш живого списка бесплатных моделей (снижаем число запросов к /models).
type FreeModelCatalog = {
  ids: string[];
  reasoningOptional: Set<string>;
};

let freeModelCache: (FreeModelCatalog & { at: number }) | null = null;
const FREE_CACHE_MS = 60 * 60 * 1000; // 1 час
const MAX_FREE_CANDIDATES = 6; // не перебирать десятки моделей на одном вызове

// Ограничиваем длину ответа: без max_tokens OpenRouter резервирует полное окно
// модели (десятки тысяч токенов) и падает с 402, если на балансе меньше кредитов.
// Наши сводки короткие — 2048 токенов с запасом хватает.
const MAX_TOKENS = Number(process.env.OPENROUTER_MAX_TOKENS) || 252144;

const SYSTEM_PROMPT = `Ты — ассистент, который готовит краткую деловую сводку по еженедельным отчётам команды для руководителя. Команда может делиться на подкоманды (направления).

Пиши строго по-русски, по делу, без воды. В отчётах сотрудники сгруппированы по подкомандам заголовками уровня «## <название>». Сохрани это деление: сделай верхнеуровневый раздел на каждую подкоманду, встреченную в отчётах (в том же порядке); сотрудников без подкоманды собери в разделе «## Без подкоманды». Пустые разделы не создавай.

Внутри каждого раздела подкоманды придерживайся структуры:

1. Ключевые достижения недели (самое важное, что реально сделано; группируй по проектам, а не по людям).
2. Блокеры и риски (что мешает, на что обратить внимание руководителю).
3. Планы на следующую неделю (главные направления).

Требования: будь конкретным, опирайся только на факты из отчётов, не выдумывай. Объединяй повторяющиеся темы. Объём — компактный, удобный для быстрого чтения руководителем (маркированные списки приветствуются).

Если в конце будет раздел «Блокеры прошлых недель» — сравни с текущими блокерами и явно пометь те, что повторяются (например: «блокер тянется вторую неделю»). Прошлые блокеры, которых больше нет, не упоминай.`;

export type WeekReportInput = {
  weekLabel: string;
  reports: {
    name: string;
    /** Название подкоманды автора; null — ещё не выбрана. */
    subteam?: string | null;
    projects: {
      name: string;
      done: string;
      blockers: string;
      plans: string;
    }[];
  }[];
  /** Блокеры прошлых недель — контекст для выявления «висящих» блокеров. */
  previousBlockers?: {
    weekLabel: string;
    userName: string;
    projectName: string;
    blockers: string;
  }[];
};

function buildUserPrompt(input: WeekReportInput): string {
  const lines: string[] = [`Отчёты команды за неделю ${input.weekLabel}.`, ""];

  // Группируем отчёты по подкомандам (в порядке первого появления), чтобы
  // модель делила сводку по разделам. Набор подкоманд задаётся командой.
  const labels: string[] = [];
  for (const r of input.reports) {
    const s = r.subteam?.trim();
    if (s && !labels.includes(s)) labels.push(s);
  }
  const groups: { title: string; match: (s?: string | null) => boolean }[] = [
    ...labels.map((label) => ({
      title: label,
      match: (s?: string | null) => (s ?? "").trim() === label,
    })),
    { title: "Без подкоманды", match: (s?: string | null) => !s?.trim() },
  ];

  for (const g of groups) {
    const reports = input.reports.filter((r) => g.match(r.subteam));
    if (reports.length === 0) continue;
    lines.push(`## ${g.title}`, "");
    for (const r of reports) {
      lines.push(`### Сотрудник: ${r.name}`);
      if (r.projects.length === 0) {
        lines.push("(нет данных)");
      }
      for (const p of r.projects) {
        lines.push(`Проект: ${p.name || "—"}`);
        if (p.done.trim()) lines.push(`  Сделано: ${p.done.trim()}`);
        if (p.blockers.trim()) lines.push(`  Блокеры: ${p.blockers.trim()}`);
        if (p.plans.trim()) lines.push(`  Планы: ${p.plans.trim()}`);
      }
      lines.push("");
    }
  }

  if (input.previousBlockers && input.previousBlockers.length > 0) {
    lines.push("### Блокеры прошлых недель (контекст, не пересказывать)");
    for (const b of input.previousBlockers) {
      lines.push(
        `- [${b.weekLabel}] ${b.userName}, проект «${b.projectName || "—"}»: ${b.blockers}`,
      );
    }
    lines.push("");
  }

  return lines.join("\n");
}

// Ниже этого лимита ответы бессмысленно обрезаны — значит на балансе почти
// не осталось кредитов; честно просим пополнить, а не молча портим ответ.
const MIN_AFFORDABLE_TOKENS = 400;

class OpenRouterTimeoutError extends Error {
  constructor(readonly attempts: number) {
    super("ИИ не успел подготовить материалы за выбранный период. Попробуйте ещё раз.");
  }
}

function abortAfter(milliseconds: number) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), milliseconds);
  return { controller, clear: () => clearTimeout(timer) };
}

/** Один HTTP-запрос к OpenRouter конкретной моделью и с заданным max_tokens. */
async function openRouterRequest(
  apiKey: string,
  model: string,
  messages: { role: "system" | "user"; content: string }[],
  maxTokens: number,
  signal?: AbortSignal,
  disableReasoning = false,
): Promise<Response> {
  return fetch(OPENROUTER_URL, {
    method: "POST",
    signal,
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      // OpenRouter использует эти заголовки для рейтинга/атрибуции приложения.
      "HTTP-Referer": process.env.APP_URL || "http://localhost:3000",
      "X-Title": "hi-team",
    },
    body: JSON.stringify({
      model,
      temperature: 0.3,
      max_tokens: maxTokens,
      messages,
      ...(disableReasoning ? { reasoning: { effort: "none" } } : {}),
    }),
  });
}

/**
 * Живой список бесплатных моделей у OpenRouter (pricing = 0), отсортированный
 * по предпочтению семейств. Кэшируется на час. При ошибке — пустой список
 * (сработает статический резерв).
 */
async function discoverFreeModels(apiKey: string, signal?: AbortSignal): Promise<FreeModelCatalog> {
  if (freeModelCache && Date.now() - freeModelCache.at < FREE_CACHE_MS) {
    return freeModelCache;
  }
  const catalog: FreeModelCatalog = { ids: [], reasoningOptional: new Set() };
  try {
    const res = await fetch(OPENROUTER_MODELS_URL, {
      headers: { Authorization: `Bearer ${apiKey}` },
      signal,
    });
    if (!res.ok) return catalog;
    const data = await res.json();
    const rows: unknown[] = Array.isArray(data?.data) ? data.data : [];
    const ids = rows
      .map((m) => m as {
        id?: string;
        pricing?: Record<string, unknown>;
        reasoning?: { mandatory?: boolean; supported_efforts?: string[] | null };
      })
      .filter((m) => {
        const p = m.pricing ?? {};
        // Бесплатно = нулевая цена и за промпт, и за ответ.
        return Number(p.prompt) === 0 && Number(p.completion) === 0;
      })
      .flatMap(({ id, reasoning }) => {
        if (typeof id !== "string") return [];
        if (reasoning?.mandatory === false &&
          (!reasoning.supported_efforts || reasoning.supported_efforts.includes("none"))) {
          catalog.reasoningOptional.add(id);
        }
        return [id];
      });

    const score = (id: string) => {
      const i = FREE_PREFERENCE.findIndex((f) => id.toLowerCase().includes(f));
      return i === -1 ? FREE_PREFERENCE.length : i;
    };
    ids.sort((a, b) => score(a) - score(b));
    catalog.ids = ids;
    if (ids.length) freeModelCache = { at: Date.now(), ...catalog };
  } catch {
    return catalog;
  }
  return catalog;
}

/**
 * Сначала модель, уже ответившая в рамках этого запроса, и OPENROUTER_MODEL.
 * Затем бесплатные модели из каталога OpenRouter и статический резерв.
 */
async function* modelCandidates(apiKey: string, signal?: AbortSignal, preferredModel?: string) {
  const configured = process.env.OPENROUTER_MODEL;
  const getCatalog = async () => {
    const timeout = signal ? abortAfter(3_000) : undefined;
    const catalogSignal = signal && timeout && AbortSignal.any([signal, timeout.controller.signal]);
    return discoverFreeModels(apiKey, catalogSignal).finally(() => timeout?.clear());
  };
  // Для настроенной бесплатной модели тоже читаем настройки reasoning.
  const catalog = signal && configured?.endsWith(":free") && !preferredModel
    ? await getCatalog()
    : undefined;
  const seen = new Set<string>();
  for (const model of [preferredModel, configured]) {
    if (!model || seen.has(model)) continue;
    seen.add(model);
    yield model;
  }
  if (signal?.aborted) return;
  const { ids, reasoningOptional } = catalog ?? await getCatalog();
  const orderedIds = signal
    ? [...ids.filter((id) => reasoningOptional.has(id)), ...ids.filter((id) => !reasoningOptional.has(id))]
    : ids;
  const freeModels = orderedIds.slice(0, MAX_FREE_CANDIDATES);
  const reserve = signal ? ["openrouter/free"] : FALLBACK_MODELS;
  for (const model of [...freeModels, ...reserve]) {
    if (seen.has(model)) continue;
    seen.add(model);
    yield model;
  }
}

// Ответы, при которых стоит попробовать следующую модель, а не падать:
// модель снята (404), таймаут (408), лимит free-тарифа (429) и сбои на
// стороне провайдера (5xx, напр. 503 «no upstreams available»).
function isSkippable(status: number): boolean {
  return status === 404 || status === 408 || status === 429 || status >= 500;
}

async function callOpenRouter(
  messages: { role: "system" | "user"; content: string }[],
  opts: {
    maxTokens?: number;
    signal?: AbortSignal;
    attemptTimeoutMs?: number;
    acceptContent?: (content: string) => boolean;
    preferredModel?: string;
  } = {},
): Promise<{ content: string; model: string; requestedModel: string }> {
  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) {
    throw new Error("OPENROUTER_API_KEY не задан в окружении");
  }

  const wantTokens = opts.maxTokens ?? MAX_TOKENS;
  const deadline = opts.signal;
  let attempts = 0;
  let timedOut = false;
  let lastSkip = ""; // последняя пропущенная модель и код ответа

  for await (const model of modelCandidates(apiKey, deadline, opts.preferredModel)) {
    if (deadline?.aborted) break;
    attempts++;
    const timeout = deadline ? abortAfter(opts.attemptTimeoutMs ?? 22_000) : undefined;
    const signal = deadline && timeout && AbortSignal.any([deadline, timeout.controller.signal]);
    try {
      const disableReasoning = Boolean(deadline && freeModelCache?.reasoningOptional.has(model));
      let res: Response;
      try {
        res = await openRouterRequest(apiKey, model, messages, wantTokens, signal, disableReasoning);

        // При 402 OpenRouter может сообщить, сколько токенов доступно на балансе.
        if (res.status === 402) {
          const text = await res.text();
          const afford = Number(text.match(/can only afford (\d+)/)?.[1]);
          if (afford >= MIN_AFFORDABLE_TOKENS && afford < wantTokens) {
            res = await openRouterRequest(apiKey, model, messages, afford, signal, disableReasoning);
          }
        }
      } catch {
        timedOut ||= signal?.aborted === true;
        lastSkip = `${model}: ${signal?.aborted ? "таймаут" : "сеть"}`;
        continue;
      }

      if (res.status === 402) {
        if (deadline) {
          lastSkip = `${model}: 402`;
          continue;
        }
        throw new Error(
          "Недостаточно кредитов OpenRouter для ответа. Пополните баланс " +
            "или выберите бесплатную модель (OPENROUTER_MODEL): " +
            "https://openrouter.ai/settings/credits",
        );
      }

      // Модель снята, перегружена или у провайдера сбой — обычная ситуация для
      // free-тарифа. Не падаем, а пробуем следующую модель из списка кандидатов.
      if (isSkippable(res.status)) {
        timedOut ||= res.status === 408 || res.status === 504;
        lastSkip = `${model}: ${res.status}`;
        continue;
      }
      if (!res.ok) {
        throw new Error(`Не удалось получить ответ от OpenRouter (HTTP ${res.status})`);
      }

      const data = await res.json().catch(() => null);
      const choice = data?.choices?.[0];
      const error = data?.error ?? choice?.error;
      if (!data || error) {
        timedOut ||= signal?.aborted === true || error?.code === 408 || error?.code === 504;
        lastSkip = `${model}: ${error?.code ?? "некорректный ответ"}`;
        continue;
      }
      const content = choice?.message?.content;
      if (typeof content !== "string" || !content.trim()) {
        lastSkip = `${model}: пустой ответ`;
        continue;
      }
      if (opts.acceptContent && !opts.acceptContent(content)) {
        lastSkip = `${model}: неполный ответ`;
        continue;
      }
      return {
        content: content.trim(),
        model: typeof data.model === "string" ? data.model : model,
        requestedModel: model,
      };
    } finally {
      timeout?.clear();
    }
  }

  if (deadline && (deadline.aborted || timedOut)) throw new OpenRouterTimeoutError(attempts);

  throw new Error(
    "Бесплатные модели OpenRouter сейчас перегружены или недоступны. " +
      "Повторите через минуту, добавьте свой ключ провайдера или пополните " +
      `баланс. (${lastSkip})`.trim(),
  );
}

export async function summarizeWeek(
  input: WeekReportInput,
  systemPrompt?: string | null,
): Promise<{ content: string; model: string }> {
  return callOpenRouter([
    { role: "system", content: systemPrompt?.trim() || SYSTEM_PROMPT },
    { role: "user", content: buildUserPrompt(input) },
  ]);
}

// ---------------------------------------------------------------------------
// Сводка по проекту за период (для отчётности наверх)
// ---------------------------------------------------------------------------

const PROJECT_SYSTEM_PROMPT = `Ты — ассистент, который готовит краткий статус проекта по выдержкам из еженедельных отчётов команды. Читатель — руководитель, которому нужно отчитаться о проекте наверх.

Пиши строго по-русски, по делу, без воды. Структура:

1. Текущее состояние проекта (1–3 предложения: что это и где мы сейчас).
2. Что сделано за период (сгруппируй по темам, а не по неделям).
3. Открытые блокеры и риски (особо отметь блокеры, которые повторяются из недели в неделю).
4. Ближайшие планы.

Требования: опирайся только на факты из отчётов, не выдумывай. Компактно, маркированные списки приветствуются.`;

export type ProjectHistoryInput = {
  projectName: string;
  weeks: {
    weekLabel: string;
    entries: {
      userName: string;
      done: string;
      blockers: string;
      plans: string;
    }[];
  }[];
};

function buildProjectPrompt(input: ProjectHistoryInput): string {
  const lines: string[] = [
    `Выдержки из еженедельных отчётов по проекту «${input.projectName}» (от старых недель к новым).`,
    "",
  ];
  for (const w of input.weeks) {
    lines.push(`### Неделя ${w.weekLabel}`);
    for (const e of w.entries) {
      lines.push(`Сотрудник: ${e.userName}`);
      if (e.done.trim()) lines.push(`  Сделано: ${e.done.trim()}`);
      if (e.blockers.trim()) lines.push(`  Блокеры: ${e.blockers.trim()}`);
      if (e.plans.trim()) lines.push(`  Планы: ${e.plans.trim()}`);
    }
    lines.push("");
  }
  return lines.join("\n");
}

export async function summarizeProject(
  input: ProjectHistoryInput,
): Promise<{ content: string; model: string }> {
  return callOpenRouter([
    { role: "system", content: PROJECT_SYSTEM_PROMPT },
    { role: "user", content: buildProjectPrompt(input) },
  ]);
}

// ---------------------------------------------------------------------------
// Сводка месяца (для отчётности наверх)
// ---------------------------------------------------------------------------

const MONTH_SYSTEM_PROMPT = `Ты — ассистент, который готовит итоги месяца по еженедельным отчётам команды (аналитика данных и веб-разработка). Читатель — руководитель, которому нужно отчитаться о месяце наверх.

Пиши строго по-русски, по делу, без воды. Структура:

1. Главные итоги месяца (3–5 пунктов: самое значимое, сгруппировано по проектам).
2. Состояние ключевых проектов (по каждому крупному проекту: 1–2 предложения о прогрессе за месяц).
3. Блокеры и риски (в первую очередь те, что не решались несколько недель).
4. Фокус следующего месяца (из планов последних недель).

Требования: опирайся только на факты из отчётов и недельных сводок, не выдумывай. Не пересказывай по неделям — агрегируй за месяц. Компактно, маркированные списки приветствуются.`;

export type MonthInput = {
  monthLabel: string;
  weeks: {
    weekLabel: string;
    /** Недельная AI-сводка, если уже есть, — компактнее сырых отчётов. */
    summary: string | null;
    reports: WeekReportInput["reports"];
  }[];
};

function buildMonthPrompt(input: MonthInput): string {
  const lines: string[] = [
    `Материалы за ${input.monthLabel} (недели от старых к новым).`,
    "",
  ];
  for (const w of input.weeks) {
    lines.push(`## Неделя ${w.weekLabel}`);
    if (w.summary?.trim()) {
      lines.push("Готовая сводка недели:", w.summary.trim());
    } else {
      for (const r of w.reports) {
        lines.push(`### Сотрудник: ${r.name}`);
        for (const p of r.projects) {
          lines.push(`Проект: ${p.name || "—"}`);
          if (p.done.trim()) lines.push(`  Сделано: ${p.done.trim()}`);
          if (p.blockers.trim()) lines.push(`  Блокеры: ${p.blockers.trim()}`);
          if (p.plans.trim()) lines.push(`  Планы: ${p.plans.trim()}`);
        }
      }
    }
    lines.push("");
  }
  return lines.join("\n");
}

export async function summarizeMonth(
  input: MonthInput,
  systemPrompt?: string | null,
): Promise<{ content: string; model: string }> {
  return callOpenRouter([
    { role: "system", content: systemPrompt?.trim() || MONTH_SYSTEM_PROMPT },
    { role: "user", content: buildMonthPrompt(input) },
  ]);
}

// ---------------------------------------------------------------------------
// Разбор свободного текста отчёта (для Telegram-бота) в структуру проектов
// ---------------------------------------------------------------------------

const PARSE_SYSTEM_PROMPT = `Ты разбираешь свободное сообщение сотрудника о рабочей неделе в структурированный отчёт по проектам.

Верни СТРОГО JSON — массив объектов вида:
[{"name": "...", "done": "...", "blockers": "...", "plans": "..."}]

Правила:
- Один объект на проект/направление. Если проект не назван явно — используй "name": "Общее".
- "done" — что сделано, "blockers" — что мешает (пусто, если нет), "plans" — планы на следующую неделю (пусто, если нет).
- Опирайся только на текст, ничего не выдумывай. Сохраняй формулировки автора, только приводи в порядок.
- Никакого текста вне JSON, без пояснений, без markdown-ограждений.`;

/** Достаёт JSON-массив из ответа модели (снимает ```-ограждения и мусор по краям). */
function extractJsonArray(text: string): unknown {
  let s = text.trim();
  const fence = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) s = fence[1].trim();
  const start = s.indexOf("[");
  const end = s.lastIndexOf("]");
  if (start !== -1 && end !== -1 && end > start) s = s.slice(start, end + 1);
  return JSON.parse(s);
}

export type ParsedProject = {
  name: string;
  done: string;
  blockers: string;
  plans: string;
};

/**
 * Превращает свободный текст в список проектов. При сбое разбора возвращает
 * один проект «Общее» со всем текстом в «Сделано» — чтобы бот не терял ввод.
 */
export async function parseReportText(text: string): Promise<ParsedProject[]> {
  const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  try {
    const { content } = await callOpenRouter([
      { role: "system", content: PARSE_SYSTEM_PROMPT },
      { role: "user", content: text },
    ]);
    const parsed = extractJsonArray(content);
    if (Array.isArray(parsed)) {
      const projects = parsed
        .map((p) => {
          const o = (p ?? {}) as Record<string, unknown>;
          return {
            name: str(o.name) || "Общее",
            done: str(o.done),
            blockers: str(o.blockers),
            plans: str(o.plans),
          };
        })
        .filter((p) => p.done || p.blockers || p.plans);
      if (projects.length > 0) return projects;
    }
  } catch (e) {
    console.error("parseReportText:", e instanceof Error ? e.message : e);
  }
  return [{ name: "Общее", done: text.trim(), blockers: "", plans: "" }];
}

// ---------------------------------------------------------------------------
// Подготовка сотрудника к встрече 1:1 с руководителем (личное резюме за период)
// ---------------------------------------------------------------------------

const REVIEW_SYSTEM_PROMPT = `Ты — карьерный ассистент. Помогаешь сотруднику (аналитика данных / веб-разработка) подготовиться к встрече один на один с руководителем. На основе его СОБСТВЕННЫХ недельных отчётов за период собери материалы, чтобы он выступил уверенно, честно и по делу.

Пиши строго по-русски, от первого лица («я сделал», «мне удалось»), уверенно, но без хвастовства и воды. Опирайся ТОЛЬКО на факты из отчётов — ничего не выдумывай и не преувеличивай. Где возможно, переводи процесс в результат и пользу для команды/бизнеса. Если данных мало — честно отметь это и подскажи, что стоит добавить к разговору.

Ответ — в Markdown, ровно с такими разделами (заголовки уровня ##):

## Главные достижения
3–6 пунктов с акцентом на результат и ценность, а не на рутину. Объединяй связанное.

## Вклад по проектам
По каждому значимому проекту — 1–2 фразы: что я двигал и к чему это привело.

## Преодолённые сложности
Блокеры и как я с ними справлялся (это показывает умение решать проблемы). Если блокер не закрыт — скажи честно и предложи план.

## Рост и развитие
Новые области, навыки и зоны ответственности, освоенные за период.

## Планы и амбиции на следующий квартал
Куда хочу расти и что готов взять на себя (на основе планов из отчётов).

## Что обсудить с руководителем
3–5 готовых реплик и вопросов для разговора: где нужна поддержка, ресурсы, обратная связь или развитие. Формулируй так, чтобы можно было произнести вслух.

Уложись в 500 слов. Если дан «Личный акцент» — учти его при расстановке приоритетов, но не в ущерб честности.`;

const REVIEW_EVIDENCE_PROMPT = `Собери краткие фактические заметки из части недельных отчётов сотрудника для итоговой встречи с руководителем. Указывай проекты, недели, конкретные результаты и цифры, решённые и открытые проблемы, новые навыки и планы. Сохрани факты, связанные с личным акцентом, если он указан. Объединяй повторяющиеся записи, опирайся только на отчёты, пиши по-русски, списком до 250 слов.`;

const REVIEW_CHUNK_CHARS = 28_000;
const REVIEW_PARALLEL_CHUNKS = 2;
const REVIEW_HEADINGS = REVIEW_SYSTEM_PROMPT.toLowerCase().match(/^## .+$/gm) ?? [];

export type ReviewInput = {
  periodLabel: string;
  userName: string;
  focus?: string;
  stats: {
    weeksReported: number;
    weeksTotal: number;
    projects: number;
    blockers: number;
  };
  projects: {
    name: string;
    weeks: {
      weekLabel: string;
      done: string;
      blockers: string;
      plans: string;
    }[];
  }[];
};

function buildReviewChunks(projects: ReviewInput["projects"]): string[] {
  const chunks: string[] = [];
  let chunk = "";
  let currentProject = "";

  for (const project of projects) {
    const heading = `### Проект: ${project.name || "—"}\n`;
    for (const week of project.weeks) {
      const details = [
        week.done.trim() && `Сделано: ${week.done.trim()}`,
        week.blockers.trim() && `Блокеры: ${week.blockers.trim()}`,
        week.plans.trim() && `Планы: ${week.plans.trim()}`,
      ].filter(Boolean).join("\n");
      const weekHeading = `Неделя ${week.weekLabel}:\n`;
      const maxDetails = Math.max(1, REVIEW_CHUNK_CHARS - heading.length - weekHeading.length - 2);

      for (let offset = 0; offset < details.length; offset += maxDetails) {
        const entry = weekHeading + details.slice(offset, offset + maxDetails) + "\n\n";
        const newProject = currentProject !== heading;
        if (chunk && chunk.length + entry.length + (newProject ? heading.length : 0) > REVIEW_CHUNK_CHARS) {
          chunks.push(chunk);
          chunk = "";
          currentProject = "";
        }
        if (currentProject !== heading) {
          chunk += heading;
          currentProject = heading;
        }
        chunk += entry;
      }
    }
  }
  if (chunk) chunks.push(chunk);
  return chunks;
}

export async function writeReviewPrep(
  input: ReviewInput,
): Promise<{ content: string; model: string }> {
  const startedAt = Date.now();
  const timeout = abortAfter(110_000);
  const signal = timeout.controller.signal;
  const focus = input.focus?.trim();
  const context = [
    `Сотрудник: ${input.userName}. Период: ${input.periodLabel}.`,
    `За период: сдано отчётов за ${input.stats.weeksReported} из ${input.stats.weeksTotal} недель; проектов — ${input.stats.projects}; записей с блокерами — ${input.stats.blockers}.`,
    ...(focus ? [`Личный акцент от сотрудника: ${focus}`] : []),
  ].join("\n");
  const chunks = buildReviewChunks(input.projects);
  let stage = "итог";

  try {
    let reports = `Недельные отчёты по проектам:\n\n${chunks[0] ?? ""}`;
    let preferredModel: string | undefined;
    if (chunks.length > 1) {
      stage = "анализ частей";
      const summarizeChunk = (chunk: string) => callOpenRouter(
        [
          { role: "system", content: REVIEW_EVIDENCE_PROMPT },
          { role: "user", content: `${context}\n\nЧасть недельных отчётов:\n\n${chunk}` },
        ],
        { maxTokens: 1536, signal, attemptTimeoutMs: 17_000, preferredModel },
      );
      const first = await summarizeChunk(chunks[0]);
      preferredModel = first.requestedModel;
      const notes = [first.content];
      for (let offset = 1; offset < chunks.length; offset += REVIEW_PARALLEL_CHUNKS) {
        const batch = chunks.slice(offset, offset + REVIEW_PARALLEL_CHUNKS);
        const results = await Promise.all(batch.map(summarizeChunk));
        for (const result of results) notes.push(result.content);
        preferredModel = results.at(-1)?.requestedModel ?? preferredModel;
      }
      reports = `Фактические заметки по всем частям периода:\n\n${notes.join("\n\n---\n\n")}`;
    }

    stage = "итог";
    const { content, model } = await callOpenRouter(
      [
        { role: "system", content: REVIEW_SYSTEM_PROMPT },
        { role: "user", content: `${context}\n\n${reports}` },
      ],
      {
        maxTokens: 3072,
        signal,
        preferredModel,
        acceptContent: (content) => {
          const markdown = content.toLowerCase().replaceAll("**", "");
          return REVIEW_HEADINGS.every((heading) => markdown.includes(heading));
        },
      },
    );
    return { content, model };
  } catch (error) {
    console.warn("[review] OpenRouter generation failed", {
      stage,
      chunks: chunks.length,
      elapsedMs: Date.now() - startedAt,
      timeout: error instanceof OpenRouterTimeoutError,
      attempts: error instanceof OpenRouterTimeoutError ? error.attempts : undefined,
    });
    throw error;
  } finally {
    timeout.clear();
    timeout.controller.abort();
  }
}

// ---------------------------------------------------------------------------
// Улучшение формулировок отчёта (кнопка «Улучшить с ИИ»)
// ---------------------------------------------------------------------------

const IMPROVE_SYSTEM_PROMPT = `Ты — редактор рабочих еженедельных отчётов. Тебе дают поля отчёта по проектам: «Сделано» (done), «Блокеры» (blockers), «Планы» (plans). Твоя задача — улучшить ЧИТАЕМОСТЬ и грамотность, СОХРАНИВ всю информацию.

ГЛАВНОЕ ПРАВИЛО: ничего не терять по смыслу. Сохраняй КАЖДЫЙ факт, деталь, название, цифру и пункт из исходного текста. НЕ сокращай, НЕ обобщай, НЕ выбрасывай подробности — даже мелкие. Улучшение — это НЕ сокращение; объём обычно остаётся тем же или чуть больше (за счёт структуры), но не меньше.

Что делать:
- Исправлять грамматику, опечатки, пунктуацию, согласование.
- Делать формулировки понятнее и связнее; убирать только буквальные дубли одного и того же (не содержательные повторы).
- Если в поле несколько разных пунктов — оформлять их списком: каждый пункт с новой строки, начиная с «- », сохраняя ВСЕ пункты.
- «Сделано» — приводить к прошедшему времени: если написано как план (будущее: «сделаю», «планирую», «нужно») — переформулируй в прошедшее («сделал», «подключил»), сохраняя все детали.
- «Планы» — будущее время.

Что НЕЛЬЗЯ:
- Придумывать факты, результаты, цифры, детали, которых нет во входе. Не приукрашивать.
- Удалять или «схлопывать» содержательные детали ради краткости.
- Менять названия проектов.
- Заполнять пустое поле — оставляй пустым (пустая строка).

Верни СТРОГО JSON — массив объектов {"name","done","blockers","plans"} в ТОМ ЖЕ порядке и количестве, что на входе. Никакого текста вне JSON, без markdown-ограждений.`;

export type ImproveProject = {
  name: string;
  done: string;
  blockers: string;
  plans: string;
};

/** Улучшает формулировки полей отчёта, не добавляя новых фактов. */
export async function improveProjects(
  projects: ImproveProject[],
): Promise<ImproveProject[]> {
  const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  const input = projects.map((p) => ({
    name: p.name,
    done: p.done,
    blockers: p.blockers,
    plans: p.plans,
  }));

  const { content } = await callOpenRouter([
    { role: "system", content: IMPROVE_SYSTEM_PROMPT },
    { role: "user", content: JSON.stringify(input) },
  ]);

  const parsed = extractJsonArray(content);
  if (!Array.isArray(parsed) || parsed.length !== projects.length) {
    throw new Error("Модель вернула неожиданный ответ");
  }
  return parsed.map((p, i) => {
    const o = (p ?? {}) as Record<string, unknown>;
    return {
      name: projects[i].name, // имя проекта не трогаем
      done: str(o.done),
      blockers: str(o.blockers),
      plans: str(o.plans),
    };
  });
}
