import Link from "next/link";
import type { Role } from "@prisma/client";
import { signOut } from "@/lib/auth";
import { canManage, writesReports } from "@/lib/roles";
import Brand from "@/components/Brand";
import ThemeToggle from "@/components/ThemeToggle";

export default function Header({
  email,
  active,
  role = "MEMBER",
  isSuperAdmin = false,
}: {
  email?: string | null;
  active:
    | "dashboard"
    | "report"
    | "review"
    | "projects"
    | "monthly"
    | "analytics"
    | "admin"
    | "guide"
    | "director"
    | "notes"
    | "superadmin"
    | "settings";
  role?: Role;
  isSuperAdmin?: boolean;
}) {
  return (
    <header className="workspace-header">
      <div className="workspace-bar">
        <Brand href="/dashboard" />

        <div className="ml-auto flex items-center gap-3">
          <ThemeToggle />
          {email && (
            <Link
              href="/settings"
              title="Настройки"
              className={`max-w-28 truncate text-xs transition sm:max-w-64 sm:text-sm ${
                active === "settings"
                  ? "font-medium text-ink"
                  : "text-muted hover:text-ink"
              }`}
            >
              <span className="hidden sm:inline">{email}</span>
              <span className="sm:hidden">Настройки</span>
            </Link>
          )}
          <form
            action={async () => {
              "use server";
              await signOut({ redirectTo: "/login" });
            }}
          >
            <button
              type="submit"
              className="rounded-full px-3 py-1.5 text-sm text-muted transition hover:bg-panel hover:text-ink"
            >
              Выйти
            </button>
          </form>
        </div>
      </div>
      <nav aria-label="Разделы команды" className="workspace-nav">
        <Tab href="/dashboard" label="Отчёты" active={active === "dashboard"} />
        {role === "DIRECTOR" && (
          <Tab
            href="/director"
            label="Мои отчёты"
            active={active === "director"}
          />
        )}
        {writesReports(role) && (
          <Tab href="/report" label="Мой отчёт" active={active === "report"} />
        )}
        {writesReports(role) && (
          <Tab href="/review" label="К встрече" active={active === "review"} />
        )}
        <Tab href="/projects" label="Проекты" active={active === "projects"} />
        <Tab href="/monthly" label="Месяц" active={active === "monthly"} />
        <Tab
          href="/analytics"
          label="Аналитика"
          active={active === "analytics"}
        />
        <Tab href="/notes" label="Заметки" active={active === "notes"} />
        {canManage(role) && (
          <Tab href="/admin" label="Команда" active={active === "admin"} />
        )}
        <Tab href="/guide" label="Гид" active={active === "guide"} />
        {isSuperAdmin && (
          <Tab
            href="/superadmin"
            label="Супер-админ"
            active={active === "superadmin"}
          />
        )}
      </nav>
    </header>
  );
}

function Tab({
  href,
  label,
  active,
}: {
  href: string;
  label: string;
  active: boolean;
}) {
  return (
    <Link href={href} aria-current={active ? "page" : undefined}>
      {label}
    </Link>
  );
}
