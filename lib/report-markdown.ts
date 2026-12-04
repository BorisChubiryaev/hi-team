import type { ProjectInput } from "./reports";

export function reportMarkdown(weekStart: string, projects: ProjectInput[]): string {
  const sections = [`# Недельный отчёт за неделю с ${weekStart}`];
  for (const project of projects) {
    sections.push(`## ${project.name.replace(/[\r\n]+/g, " ")}`);
    for (const [heading, value] of [
      ["Эпик Jira", project.jiraEpic ?? ""],
      ["Сделано", project.done],
      ["Блокеры", project.blockers],
      ["Планы", project.plans],
    ]) {
      if (value.trim()) {
        const quoted = value.trim().split(/\r?\n/).map(line => `> ${line}`).join("\n");
        sections.push(`### ${heading}\n\n${quoted}`);
      }
    }
  }
  return sections.join("\n\n") + "\n";
}
