import Image from "next/image";
import Link from "next/link";
import Brand, { ArrowIcon } from "@/components/Brand";
import WeeklyExample from "@/components/WeeklyExample";
import ThemeToggle from "@/components/ThemeToggle";
import { auth } from "@/lib/auth";
import "./public-site.css";

export const metadata = {
  title: "hi-team — еженедельные отчёты команды и AI-сводки",
  description:
    "Еженедельные отчёты по проектам, AI-сводки для руководителя и материалы к встречам один на один.",
};

const features = [
  [
    "Недельные отчёты",
    "Сделано, блокеры и планы по каждому проекту. Планы прошлой недели уже в черновике.",
  ],
  [
    "Проекты и история",
    "Статусы, участники и изменения по неделям в одном месте.",
  ],
  [
    "Аналитика",
    "Динамика блокеров, активность по проектам и дисциплина сдачи отчётов.",
  ],
  ["Итоги месяца", "Сводка по материалам за месяц и экспорт в Markdown."],
  [
    "Подготовка к встрече",
    "Достижения и темы для разговора с руководителем за выбранный период.",
  ],
  ["Telegram-бот", "Напоминания о дедлайне и отправка отчёта прямо из чата."],
];

export default async function LandingPage() {
  const session = await auth();
  const href = session?.user ? "/dashboard" : "/login";
  const cta = session?.user ? "Открыть дашборд" : "Войти в hi-team";
  return (
    <div className="public-site">
      <header className="public-header page-width">
        <Brand />
        <nav aria-label="Навигация по главной">
          <a href="#how">Как работает</a>
          <a href="#features">Возможности</a>
        </nav>
        <div className="public-actions">
          <ThemeToggle />
          <Link href={href} className="btn btn-ghost">
            {session?.user ? "Дашборд" : "Войти"}
            <ArrowIcon />
          </Link>
        </div>
      </header>
      <main>
        <section className="cover page-width">
          <div className="cover-copy">
            <h1>
              Неделя команды <em>в одном отчёте.</em>
            </h1>
            <p>
              Сотрудники отмечают сделанное, блокеры и планы. hi-team собирает
              записи по проектам в общую сводку для руководителя.
            </p>
            <div className="cover-actions">
              <Link href={href} className="btn btn-primary">
                {cta}
                <ArrowIcon />
              </Link>
              <a href="#how" className="text-action">
                Пример отчёта <ArrowIcon down />
              </a>
            </div>
          </div>
          <div className="cover-art">
            <Image
              src="/images/weekly-folder.webp"
              fill
              preload
              sizes="(max-width: 760px) 94vw, (max-width: 1400px) 48vw, 650px"
              alt=""
            />
          </div>
        </section>

        <section id="how" className="example-section">
          <div className="page-width section-grid">
            <div className="section-lead">
              <h2>
                Как выглядит <br />
                рабочая неделя
              </h2>
              <p>
                Два отчёта и одна общая сводка. Переключите вкладку, чтобы
                увидеть тот же пример глазами руководителя.
              </p>
            </div>
            <WeeklyExample />
          </div>
        </section>
        <section
          className="features-section page-width section-grid"
          id="features"
        >
          <h2>
            Возможности <br />
            hi-team
          </h2>
          <dl className="feature-list">
            {features.map(([name, text]) => (
              <div key={name}>
                <dt>{name}</dt>
                <dd>{text}</dd>
              </div>
            ))}
          </dl>
        </section>
      </main>
      <footer className="public-footer page-width">
        <Brand />
        <span>Еженедельные отчёты команды</span>
        <Link href={href} className="text-action">
          {cta}
          <ArrowIcon />
        </Link>
      </footer>
    </div>
  );
}
