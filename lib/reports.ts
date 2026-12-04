// Сохранение недельного отчёта — общая логика для веб-формы (server action)
// и Telegram-бота. Валидирует неделю и привязывает строки к проектам.

import { prisma } from "@/lib/db";
import { ensureProject, normalizeProjectName } from "@/lib/projects";
import { EDITABLE_WEEKS, isoDate, recentWeeks } from "@/lib/weeks";

export type ProjectInput = {
  name: string;
  jiraEpic?: string;
  done: string;
  blockers: string;
  plans: string;
};

/**
 * Создаёт/обновляет отчёт пользователя за выбранную неделю. Разрешены только
 * текущая и три прошлые недели. Возвращает число сохранённых проектов.
 */
export async function saveUserReport(
  userId: string,
  weekStartIso: string,
  projects: ProjectInput[],
  // Подкоманда автора (id): если передана — обновляем профиль (сотрудник
  // выбирает её в форме). undefined = не трогаем (бот не передаёт).
  subteamId?: string | null,
): Promise<number> {
  const target = recentWeeks(EDITABLE_WEEKS).find(
    (w) => isoDate(w.start) === weekStartIso,
  );
  if (!target) {
    throw new Error("Эту неделю уже нельзя заполнить");
  }

  // Команда автора — отчёт и проекты привязываем к ней.
  const author = await prisma.user.findUnique({
    where: { id: userId },
    select: { workspaceId: true },
  });
  const workspaceId = author?.workspaceId ?? null;

  // Обновляем подкоманду, только если она принадлежит команде автора (или null).
  if (subteamId !== undefined) {
    let valid: string | null = null;
    if (subteamId) {
      const st = await prisma.subteam.findFirst({
        where: { id: subteamId, workspaceId: workspaceId ?? "" },
        select: { id: true },
      });
      valid = st?.id ?? null;
    }
    await prisma.user.update({
      where: { id: userId },
      data: { subteamId: valid },
    });
  }

  const week = await prisma.week.upsert({
    where: { startDate: target.start },
    update: {},
    create: {
      startDate: target.start,
      endDate: target.end,
      label: target.label,
    },
  });

  const cleaned = projects
    .map((p, i) => ({
      name: normalizeProjectName(p.name),
      jiraEpic: p.jiraEpic?.trim(),
      done: p.done.trim(),
      blockers: p.blockers.trim(),
      plans: p.plans.trim(),
      order: i,
    }))
    .filter((p) => p.name || p.done || p.blockers || p.plans);

  // Резолвим id проекта по одному разу на уникальное имя, последовательно —
  // так исключаем гонку двойного create одного и того же нового проекта.
  const idByName = new Map<string, string | null>();
  for (const p of cleaned) {
    if (p.name && !idByName.has(p.name)) {
      idByName.set(p.name, await ensureProject(p.name, workspaceId));
    }
  }

  await prisma.$transaction(async (tx) => {
    const report = await tx.report.upsert({
      where: { userId_weekId: { userId, weekId: week.id } },
      update: { workspaceId },
      create: { userId, weekId: week.id, workspaceId },
    });

    // Telegram не присылает эпик. Сохраняем выбранный в веб-форме эпик
    // для одноимённых строк отчёта в прежнем порядке.
    const previousEpics = new Map<string, (string | null)[]>();
    if (cleaned.some((p) => p.jiraEpic === undefined)) {
      const previous = await tx.reportProject.findMany({
        where: { reportId: report.id },
        orderBy: { order: "asc" },
        select: { name: true, jiraEpic: true },
      });
      for (const row of previous) {
        const name = normalizeProjectName(row.name).toLowerCase();
        const epics = previousEpics.get(name) ?? [];
        epics.push(row.jiraEpic);
        previousEpics.set(name, epics);
      }
    }

    await tx.reportProject.deleteMany({ where: { reportId: report.id } });
    await tx.reportProject.createMany({
      data: cleaned.map((p) => {
        const previousEpic = previousEpics.get(p.name.toLowerCase())?.shift();
        return {
          reportId: report.id,
          projectId: p.name ? (idByName.get(p.name) ?? null) : null,
          name: p.name,
          jiraEpic: (p.jiraEpic ?? previousEpic) || null,
          done: p.done,
          blockers: p.blockers,
          plans: p.plans,
          order: p.order,
        };
      }),
    });
  });

  return cleaned.length;
}

/**
 * Приватный недельный отчёт руководителя (DIRECTOR). Отдельные таблицы —
 * данные не смешиваются с командными и не привязываются к каталогу проектов.
 */
export async function saveDirectorReport(
  authorId: string,
  weekStartIso: string,
  projects: ProjectInput[],
): Promise<number> {
  const target = recentWeeks(EDITABLE_WEEKS).find(
    (w) => isoDate(w.start) === weekStartIso,
  );
  if (!target) {
    throw new Error("Эту неделю уже нельзя заполнить");
  }

  const week = await prisma.week.upsert({
    where: { startDate: target.start },
    update: {},
    create: {
      startDate: target.start,
      endDate: target.end,
      label: target.label,
    },
  });

  const cleaned = projects
    .map((p, i) => ({
      name: normalizeProjectName(p.name),
      done: p.done.trim(),
      blockers: p.blockers.trim(),
      plans: p.plans.trim(),
      order: i,
    }))
    .filter((p) => p.name || p.done || p.blockers || p.plans);

  const report = await prisma.directorReport.upsert({
    where: { authorId_weekId: { authorId, weekId: week.id } },
    update: {},
    create: { authorId, weekId: week.id },
  });

  await prisma.$transaction([
    prisma.directorReportProject.deleteMany({
      where: { reportId: report.id },
    }),
    prisma.directorReportProject.createMany({
      data: cleaned.map((p) => ({
        reportId: report.id,
        name: p.name,
        done: p.done,
        blockers: p.blockers,
        plans: p.plans,
        order: p.order,
      })),
    }),
  ]);

  return cleaned.length;
}
