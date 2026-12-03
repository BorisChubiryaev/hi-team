import type { Metadata } from "next";
import { Manrope, Lora } from "next/font/google";
import "./globals.css";

const sans = Manrope({
  variable: "--font-manrope",
  subsets: ["latin", "cyrillic"],
  display: "swap",
});

const serif = Lora({
  variable: "--font-lora",
  subsets: ["latin", "cyrillic"],
  style: "italic",
  weight: "500",
  display: "swap",
});

export const metadata: Metadata = {
  title: "hi-team — еженедельные отчёты команды",
  description:
    "Еженедельные отчёты команды и AI-сводки для руководителя. Проекты, аналитика и Telegram-бот — вместо переписок в чатах.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="ru"
      suppressHydrationWarning
      className={`${sans.variable} ${serif.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col bg-canvas text-ink">
        {/* Ставим выбранную тему до отрисовки, чтобы не мигало. */}
        <script
          dangerouslySetInnerHTML={{
            __html:
              "(function(){try{var t=localStorage.getItem('theme');if(t==='light'||t==='dark'){document.documentElement.dataset.theme=t;}}catch(e){}})();",
          }}
        />
        {children}
      </body>
    </html>
  );
}
