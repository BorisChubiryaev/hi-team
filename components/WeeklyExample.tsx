"use client";

import { useState } from "react";

const reports = [
  {
    project: "Дашборд аналитики",
    author: "Аня",
    done: "Собрала витрину метрик и сверила данные с бэкендом.",
    blocker: "Ждём доступ к проду от DevOps.",
    plan: "Запустить бету для трёх команд.",
  },
  {
    project: "Биллинг",
    author: "Игорь",
    done: "Закончил миграцию тарифов. Тесты проходят.",
    plan: "Подключить вебхуки для возвратов.",
  },
];

export default function WeeklyExample() {
  const [summary, setSummary] = useState(false);
  return (
    <div className="example-sheet">
      <div className="example-controls" role="group" aria-label="Вид примера">
        <button
          type="button"
          aria-pressed={!summary}
          onClick={() => setSummary(false)}
        >
          Отчёты команды
        </button>
        <button
          type="button"
          aria-pressed={summary}
          onClick={() => setSummary(true)}
        >
          AI-сводка
        </button>
      </div>
      {summary ? (
        <div className="example-summary">
          <h3>Итоги недели</h3>
          <p>
            Команда подготовила витрину метрик и завершила миграцию тарифов.
            Запуск беты аналитики зависит от доступа к проду.
          </p>
          <p>
            На следующей неделе — бета для трёх команд и вебхуки для возвратов.
          </p>
        </div>
      ) : (
        <div className="example-entries">
          {reports.map((r) => (
            <article key={r.project}>
              <div className="entry-heading">
                <h3>{r.project}</h3>
                <span>{r.author}</span>
              </div>
              <dl>
                <dt>Сделано</dt>
                <dd>{r.done}</dd>
                {r.blocker && (
                  <>
                    <dt className="text-danger">Блокер</dt>
                    <dd>{r.blocker}</dd>
                  </>
                )}
                <dt>Планы</dt>
                <dd>{r.plan}</dd>
              </dl>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
