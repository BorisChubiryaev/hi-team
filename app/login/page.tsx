import Image from "next/image";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import Brand from "@/components/Brand";
import ThemeToggle from "@/components/ThemeToggle";
import LoginForm from "@/components/LoginForm";
import "../public-site.css";

export default async function LoginPage() {
  const session = await auth();
  if (session?.user) redirect("/dashboard");

  return (
    <div className="login-page page-width">
      <header className="public-header">
        <Brand />
        <ThemeToggle />
      </header>
      <main className="login-spread">
        <div className="login-panel">
          <LoginForm />
        </div>
        <aside className="login-cover" aria-label="hi-team">
          <div className="login-art">
            <Image
              src="/images/weekly-folder.webp"
              fill
              sizes="(max-width: 760px) 0px, 42vw"
              alt=""
            />
          </div>
          <p>
            Еженедельные отчёты <em>вашей команды.</em>
          </p>
        </aside>
      </main>
    </div>
  );
}
