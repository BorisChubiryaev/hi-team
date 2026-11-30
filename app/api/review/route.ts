// Генерация личной подготовки к встрече 1:1: POST { start, end, label, focus }.

import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { OpenRouterTimeoutError } from "@/lib/openrouter";
import { customPeriod } from "@/lib/periods";
import { generateAndSaveReviewPrep } from "@/lib/review";
import { writesReports } from "@/lib/roles";

export const maxDuration = 180;

export async function POST(req: Request) {
  let body: { start?: unknown; end?: unknown; label?: unknown; focus?: unknown } | null;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Некорректный запрос" }, { status: 400 });
  }

  if (!body || typeof body.start !== "string" || typeof body.end !== "string") {
    return NextResponse.json({ error: "Некорректный период" }, { status: 400 });
  }
  const period = customPeriod(body.start, body.end);
  if (!period) {
    return NextResponse.json({ error: "Некорректный период" }, { status: 400 });
  }

  const focus = typeof body.focus === "string" ? body.focus.slice(0, 500).trim() : "";
  const label = (typeof body.label === "string" ? body.label : period.label).slice(0, 120);

  try {
    const session = await auth();
    const user = session?.user
      ? await prisma.user.findUnique({ where: { id: session.user.id } })
      : null;
    if (!user?.active) {
      return NextResponse.json({ error: "Войдите снова, чтобы подготовить материалы" }, { status: 401 });
    }
    if (!writesReports(user.role)) {
      return NextResponse.json({ error: "Ваша роль не заполняет отчёты" }, { status: 403 });
    }

    const { content, model } = await generateAndSaveReviewPrep({
      userId: user.id,
      userName: user.name ?? user.email,
      start: period.start,
      end: period.end,
      label,
      focus,
    });
    return NextResponse.json({ content, model });
  } catch (e) {
    if (e instanceof OpenRouterTimeoutError) {
      console.warn("[review] Generation timed out", {
        periodDays: Math.round((period.end.getTime() - period.start.getTime()) / 86_400_000) + 1,
      });
      return NextResponse.json({ error: e.message }, { status: 504 });
    }
    const message = e instanceof Error ? e.message : "Ошибка генерации";
    // «Нет отчётов» — ожидаемая ситуация, отдаём 400.
    const status = message.includes("нет отчётов") ? 400 : 502;
    return NextResponse.json({ error: message }, { status });
  }
}
