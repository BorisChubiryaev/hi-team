"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { improveReport, saveReport } from "@/app/report/actions";
import type { ProjectInput } from "@/lib/reports";
import ProjectCombobox from "@/components/ProjectCombobox";
import { subteamTag, type SubteamLite } from "@/lib/subteam";

const EMPTY: ProjectInput = { name: "", done: "", blockers: "", plans: "" };

export default function ReportForm({
  weekStartIso,
  initialProjects,
  projectNames = [],
  epicNames,
  draftFromLabel = null,
  initialSubteamId = null,
  subteams = [],
  showSubteam = false,
  doneAndPlansRows,
  save = saveReport,
}: {
  weekStartIso: string;
  initialProjects: ProjectInput[];
  projectNames?: string[];
  epicNames?: string[];
  draftFromLabel?: string | null;
  // Текущая подкоманда автора (id) и набор подкоманд команды; нужно ли
  // показывать выбор (только командный отчёт; раздел руководителя — нет).
  initialSubteamId?: string | null;
  subteams?: SubteamLite[];
  showSubteam?: boolean;
  doneAndPlansRows?: number;
  // Функция сохранения (server action). По умолчанию — командный отчёт;
  // раздел руководителя передаёт свою (приватный отчёт).
  save?: (
    weekStartIso: string,
    projects: ProjectInput[],
    subteamId?: string | null,
  ) => Promise<{ ok: true } | { ok: false; error: string }>;
}) {
  const [projects, setProjects] = useState<ProjectInput[]>(
    initialProjects.length ? initialProjects : [{ ...EMPTY }],
  );
  const [subteamId, setSubteamId] = useState<string | null>(initialSubteamId);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");
  const [improving, setImproving] = useState<number | "all" | null>(null);
  const [pending, startTransition] = useTransition();
  const router = useRouter();
  const busy = pending || improving !== null;

  async function improveAll() {
    setError("");
    setImproving("all");
    try {
      const res = await improveReport(projects);
      if (res.ok) {
        setProjects((prev) =>
          prev.map((p, i) => ({ ...res.projects[i], name: p.name, jiraEpic: p.jiraEpic })),
        );
        setSaved(false);
      } else {
        setError(res.error);
      }
    } finally {
      setImproving(null);
    }
  }

  async function improveOne(i: number) {
    setError("");
    setImproving(i);
    try {
      const res = await improveReport([projects[i]]);
      if (res.ok && res.projects[0]) {
        const improved = res.projects[0];
        setProjects((prev) =>
          prev.map((p, idx) =>
            idx === i ? { ...improved, name: p.name, jiraEpic: p.jiraEpic } : p,
          ),
        );
        setSaved(false);
      } else if (!res.ok) {
        setError(res.error);
      }
    } finally {
      setImproving(null);
    }
  }

  function update(i: number, field: keyof ProjectInput, value: string) {
    setProjects((prev) =>
      prev.map((p, idx) => (idx === i ? { ...p, [field]: value } : p)),
    );
    setSaved(false);
  }

  function addProject() {
    setProjects((prev) => [...prev, { ...EMPTY }]);
  }

  function removeProject(i: number) {
    setProjects((prev) => prev.filter((_, idx) => idx !== i));
  }

  function onSave() {
    setError("");
    startTransition(async () => {
      const res = await save(
        weekStartIso,
        projects,
        showSubteam ? subteamId : undefined,
      );
      if (res.ok) {
        setSaved(true);
        router.refresh();
      } else {
        setError(res.error);
      }
    });
  }

  return (
    <div className="space-y-6">
      {draftFromLabel && !saved && (
        <p className="rounded-lg border border-warn/25 bg-warn-bg px-4 py-3 text-sm text-warn">
          Черновик заполнен вашими планами с недели {draftFromLabel} (перенесены
          в «Сделано»). Отметьте, что реально сделано, — или нажмите «Улучшить с
          ИИ»: перепишет как выполненное, в прошедшем времени.
        </p>
      )}
      {showSubteam && (
        <div className="card p-5">
          <span className="block text-xs font-medium uppercase tracking-wide text-muted">
            Подкоманда
          </span>
          <p className="mt-1 text-sm text-muted">
            Выберите направление — по нему отчёт попадёт в нужный раздел
            AI-сводки недели.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            {subteams.map((s) => {
              const active = subteamId === s.id;
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => {
                    setSubteamId(active ? null : s.id);
                    setSaved(false);
                  }}
                  aria-pressed={active}
                  title={s.label}
                  className={`rounded-full px-4 py-1.5 text-sm font-medium transition ${
                    active
                      ? "bg-ink text-card"
                      : "border border-line bg-card text-muted hover:bg-panel hover:text-ink"
                  }`}
                >
                  {subteamTag(s.key)}
                </button>
              );
            })}
          </div>
        </div>
      )}
      {projects.map((p, i) => (
        <div key={i} className="card p-5">
          <div className="flex items-center justify-between gap-3">
            <ProjectCombobox
              value={p.name}
              onChange={(v) => update(i, "name", v)}
              options={projectNames}
              placeholder="Название проекта / направления"
            />
            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                onClick={() => improveOne(i)}
                disabled={busy}
                title="Улучшить формулировки этого проекта с помощью ИИ"
                className="rounded-full px-2.5 py-1 text-sm text-accent transition hover:bg-panel disabled:opacity-50"
              >
                {improving === i ? "Улучшаю…" : "✨ Улучшить"}
              </button>
              {projects.length > 1 && (
                <button
                  type="button"
                  onClick={() => removeProject(i)}
                  disabled={busy}
                  className="rounded-full px-2 py-1 text-sm text-danger transition hover:bg-danger-bg disabled:opacity-50"
                  aria-label="Удалить проект"
                >
                  Удалить
                </button>
              )}
            </div>
          </div>

          <div className="mt-4 space-y-4">
            {epicNames && (
              <div>
                <span className="mb-1 block text-sm font-medium text-ink">Эпик Jira (необязательно)</span>
                <ProjectCombobox
                  value={p.jiraEpic ?? ""}
                  onChange={(v) => update(i, "jiraEpic", v)}
                  options={epicNames}
                  placeholder="Ключ, ссылка или название эпика"
                  ariaLabel="Эпик Jira (необязательно)"
                  showOptionsLabel="Показать сохранённые эпики"
                />
              </div>
            )}
            <Field
              label="Сделано"
              rows={doneAndPlansRows}
              value={p.done}
              onChange={(v) => update(i, "done", v)}
            />
            <Field
              label="Блокеры"
              value={p.blockers}
              onChange={(v) => update(i, "blockers", v)}
            />
            <Field
              label="Планы"
              rows={doneAndPlansRows}
              value={p.plans}
              onChange={(v) => update(i, "plans", v)}
            />
          </div>
        </div>
      ))}

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={addProject}
          disabled={busy}
          className="btn btn-ghost"
        >
          + Добавить проект
        </button>
        <button
          type="button"
          onClick={improveAll}
          disabled={busy}
          title="Переписать все поля чище и читаемее, без выдумок"
          className="btn btn-ghost"
        >
          {improving === "all" ? "Улучшаю…" : "✨ Улучшить весь отчёт"}
        </button>
        <button
          type="button"
          onClick={onSave}
          disabled={busy}
          className="btn btn-primary"
        >
          {pending ? "Сохранение…" : "Сохранить отчёт"}
        </button>
        {saved && !pending && (
          <span className="text-sm text-success">Сохранено ✓</span>
        )}
      </div>

      {error && (
        <p className="rounded-lg border border-danger/25 bg-danger-bg px-4 py-3 text-sm text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

function Field({
  label,
  rows = 4,
  value,
  onChange,
}: {
  label: string;
  rows?: number;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <label className="block">
      <span className="block text-xs font-medium uppercase tracking-wide text-muted">
        {label}
      </span>
      <textarea
        value={value}
        onChange={(e) => onChange(e.target.value)}
        rows={rows}
        className="input mt-1 min-h-28 resize-y"
      />
    </label>
  );
}
