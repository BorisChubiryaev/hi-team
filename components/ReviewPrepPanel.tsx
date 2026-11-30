"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import Markdown from "@/components/Markdown";
import { saveReviewPrep, sendReviewToTelegram } from "@/app/review/actions";

export default function ReviewPrepPanel({
  start,
  end,
  label,
  initialContent,
  initialFocus,
  initialGeneratedAt,
  hasData,
  telegramConnected,
}: {
  start: string;
  end: string;
  label: string;
  initialContent: string | null;
  initialFocus: string;
  initialGeneratedAt: string | null;
  hasData: boolean;
  telegramConnected: boolean;
}) {
  const [focus, setFocus] = useState(initialFocus);
  const [content, setContent] = useState(initialContent ?? "");
  const [generatedAt, setGeneratedAt] = useState(initialGeneratedAt ?? "");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [reportDraft, setReportDraft] = useState("");
  const [copied, setCopied] = useState(false);
  const [tgState, setTgState] = useState<"idle" | "sent">("idle");
  const [tgPending, startTg] = useTransition();
  // Правка сгенерированного текста: draft — редактируемая копия content.
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [savePending, startSave] = useTransition();

  function startEdit() {
    setError("");
    setDraft(content);
    setEditing(true);
  }

  function cancelEdit() {
    setEditing(false);
    setDraft("");
  }

  function saveEdit() {
    setError("");
    startSave(async () => {
      const res = await saveReviewPrep(start, end, draft);
      if (res.ok) {
        setContent(draft.trim());
        setGeneratedAt(new Date().toLocaleDateString("ru-RU"));
        setEditing(false);
      } else {
        setError(res.error);
      }
    });
  }

  function sendToTelegram() {
    setError("");
    setTgState("idle");
    startTg(async () => {
      const res = await sendReviewToTelegram(label, content);
      if (res.ok) {
        setTgState("sent");
        setTimeout(() => setTgState("idle"), 3000);
      } else {
        setError(res.error);
      }
    });
  }

  async function generate() {
    setLoading(true);
    setError("");
    const signal = AbortSignal.timeout(185_000);
    const timeoutMessage = "Сервер не успел подготовить материалы. Попробуйте ещё раз.";
    try {
      const res = await fetch("/api/review", {
        method: "POST",
        signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ start, end, label, focus }),
      });
      const data = await res.json().catch(() => null);
      if (res.ok && typeof data?.draft === "string") {
        setReportDraft(data.draft);
        return;
      }
      if (!res.ok || typeof data?.content !== "string") {
        const fallback = res.status === 504 ? timeoutMessage : "Не удалось подготовить материалы. Попробуйте ещё раз.";
        throw new Error(typeof data?.error === "string" ? data.error : fallback);
      }
      setReportDraft("");
      setContent(data.content);
      setGeneratedAt(new Date().toLocaleDateString("ru-RU"));
    } catch (e) {
      setError(signal.aborted ? timeoutMessage : e instanceof Error ? e.message : "Ошибка генерации");
    } finally {
      setLoading(false);
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(content);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("Не удалось скопировать");
    }
  }

  function download(text: string, fileName: string) {
    const blob = new Blob([text], {
      type: "text/markdown;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="card p-5">
      <p className="mb-4 rounded-lg border border-line bg-panel px-3 py-2 text-xs text-muted">
        👁️ Это резюме видит ваш руководитель — в разделе «Аналитика» за
        соответствующий квартал. Текст можно отредактировать перед встречей.
      </p>
      <label className="block">
        <span className="text-sm font-medium text-ink">
          Личный акцент{" "}
          <span className="font-normal text-muted">(необязательно)</span>
        </span>
        <p className="mb-1.5 mt-0.5 text-xs text-muted">
          Чего хотите добиться на встрече — AI расставит акценты. Напр.: «иду на
          повышение, подчеркни лидерство» или «хочу больше задач по аналитике».
        </p>
        <textarea
          value={focus}
          onChange={(e) => setFocus(e.target.value)}
          rows={4}
          maxLength={500}
          placeholder="Например: хочу показать вклад в проект X и попросить наставничество"
          className="input mt-1 min-h-24 resize-y"
        />
      </label>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={generate}
          disabled={loading || !hasData || editing}
          title={!hasData ? "За этот период у вас нет отчётов" : undefined}
          className="btn btn-primary"
        >
          {loading
            ? "Анализирую отчёты…"
            : content
              ? "Пересобрать"
              : "Собрать материалы к встрече"}
        </button>
        {content && !editing && (
          <>
            <button
              type="button"
              onClick={startEdit}
              className="btn btn-ghost btn-sm"
            >
              Редактировать
            </button>
            <button type="button" onClick={copy} className="btn btn-ghost btn-sm">
              {copied ? "Скопировано ✓" : "Копировать"}
            </button>
            <button
              type="button"
              onClick={() => download(
                `# Подготовка к встрече — ${label}\n\n${content}`,
                `review-${start}_${end}.md`,
              )}
              className="btn btn-ghost btn-sm"
            >
              Скачать .md
            </button>
            {telegramConnected ? (
              <button
                type="button"
                onClick={sendToTelegram}
                disabled={tgPending}
                className="btn btn-ghost btn-sm"
              >
                {tgPending
                  ? "Отправляю…"
                  : tgState === "sent"
                    ? "Отправлено в Telegram ✓"
                    : "В Telegram"}
              </button>
            ) : (
              <Link href="/settings" className="btn btn-ghost btn-sm">
                Подключить Telegram
              </Link>
            )}
          </>
        )}
        {generatedAt && !loading && !editing && (
          <span className="text-xs text-faint">Обновлено: {generatedAt}</span>
        )}
      </div>

      {loading && <p className="mt-2 text-sm text-muted" role="status">За большой период анализ может занять несколько минут.</p>}
      {error && <p className="mt-2 text-sm text-danger">{error}</p>}
      {reportDraft && (
        <section className="mt-4 rounded-lg border border-line bg-panel p-4">
          <p className="text-sm text-muted" role="status">
            ИИ временно недоступен. Ниже черновик из ваших отчётов. Он доступен в этой вкладке.
          </p>
          <button
            type="button"
            onClick={() => download(reportDraft, `review-draft-${start}_${end}.md`)}
            className="btn btn-ghost btn-sm my-2"
          >
            Скачать черновик
          </button>
          <Markdown>{reportDraft}</Markdown>
        </section>
      )}

      {editing ? (
        <div className="mt-5 border-t border-line pt-4">
          <p className="mb-1.5 text-xs text-muted">
            Правьте текст в формате Markdown. Изменения сохранятся в вашем резюме
            к встрече (и увидит руководитель).
          </p>
          <textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            rows={16}
            maxLength={20000}
            className="input min-h-72 w-full resize-y font-mono text-[13px] leading-relaxed"
          />
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={saveEdit}
              disabled={savePending || !draft.trim()}
              className="btn btn-primary btn-sm"
            >
              {savePending ? "Сохраняю…" : "Сохранить"}
            </button>
            <button
              type="button"
              onClick={cancelEdit}
              disabled={savePending}
              className="btn btn-ghost btn-sm"
            >
              Отмена
            </button>
          </div>
        </div>
      ) : content ? (
        <div className="mt-5 border-t border-line pt-4">
          <Markdown>{content}</Markdown>
        </div>
      ) : reportDraft ? null : (
        <p className="mt-4 text-sm text-muted">
          {hasData
            ? "Нажмите «Собрать материалы» — AI подготовит по вашим отчётам достижения, вклад по проектам, преодолённые сложности и темы для разговора с руководителем."
            : "За выбранный период у вас нет отчётов. Выберите другой период выше."}
        </p>
      )}
    </div>
  );
}
