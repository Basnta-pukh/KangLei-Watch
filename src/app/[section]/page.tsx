import { AppShell } from "@/components/app-shell";

const sections = ["dashboard", "report", "map", "verification", "cleanup", "monitoring", "evidence", "volunteers", "whatsapp", "satellite"];

export function generateStaticParams() {
  return sections.map((section) => ({ section }));
}

export default async function SectionPage({ params }: { params: Promise<{ section: string }> }) {
  const { section } = await params;
  return <AppShell section={sections.includes(section) ? section : "dashboard"} />;
}
