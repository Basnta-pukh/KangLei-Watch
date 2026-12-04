"use client";

import dynamic from "next/dynamic";
import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { ChangeEvent, cloneElement, FormEvent, isValidElement, ReactNode, ReactElement, useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import {
  AlertTriangle, ArrowRight, Bell, CalendarDays, Check, CheckCircle2, ClipboardCheck, FileText, HeartHandshake,
  Download, Home, Info, Leaf, Map as MapIcon, MapPin, Menu, MessageCircle, Navigation, Plus, Printer, RefreshCw, Search,
  ShieldCheck, Satellite, Sparkles, Upload, Users, X,
} from "lucide-react";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { z } from "zod";
import { createId, seedData } from "@/lib/seed";
import { clearDraft, clearOfflineData, listQueuedReports, loadDraft, queueReport, removeQueuedReport, saveDraft } from "@/lib/offline";
import { loadData, resetData, saveData } from "@/lib/storage";
import {
  ActivityLog, AppData, CleanupEvent, EvidencePacket, InspectionCondition, InspectionTask, Report, Site,
  Volunteer, WasteCategory,
} from "@/lib/types";

const MapView = dynamic(() => import("@/components/map-view").then((module) => module.MapView), {
  ssr: false,
  loading: () => <div className="map-canvas empty-state">Loading OpenStreetMap…</div>,
});
const LocationPicker = dynamic(() => import("@/components/location-picker").then((module) => module.LocationPicker), {
  ssr: false,
  loading: () => <div className="map-canvas empty-state">Loading location picker…</div>,
});

const navigation = [
  { heading: "Workspace", items: [
    { path: "dashboard", label: "Dashboard", icon: Home },
    { path: "map", label: "Dumping map", icon: MapIcon },
    { path: "report", label: "Report a location", icon: Plus },
  ] },
  { heading: "Operations", items: [
    { path: "verification", label: "Verification queue", icon: ShieldCheck },
    { path: "cleanup", label: "Clean-up drives", icon: HeartHandshake },
    { path: "monitoring", label: "Continuous monitoring", icon: Navigation },
    { path: "evidence", label: "Evidence centre", icon: FileText },
  ] },
  { heading: "Community", items: [
    { path: "volunteers", label: "Volunteers", icon: Users },
    { path: "whatsapp", label: "WhatsApp prototype", icon: MessageCircle },
    { path: "satellite", label: "Satellite readiness", icon: Satellite },
  ] },
];

const pageInfo: Record<string, { title: string; subtitle: string; eyebrow: string }> = {
  dashboard: { title: "Good morning, team", subtitle: "A clear view of reports, clean-ups, and the places that need a watchful eye.", eyebrow: "Community operations" },
  report: { title: "Report a dumping location", subtitle: "Help the community identify a site. New reports stay private until a volunteer reviews them.", eyebrow: "Spot a location" },
  map: { title: "Dumping locations", subtitle: "Explore reported and monitored sites around Imphal. Demonstration pins are illustrative, not live observations.", eyebrow: "Location overview" },
  verification: { title: "Volunteer verification", subtitle: "Review incoming reports and keep a complete record of each decision.", eyebrow: "Review & verify" },
  cleanup: { title: "Clean-up management", subtitle: "Organise a drive at a verified site, then document the work and schedule follow-up.", eyebrow: "Coordinate action" },
  monitoring: { title: "Continuous monitoring", subtitle: "Follow cleaned locations on Day 7, Day 14, and Day 30. A clean site is a promise to keep watching.", eyebrow: "Watch what happens next" },
  evidence: { title: "Evidence centre", subtitle: "Bring reports, clean-up records, and follow-up observations together for a dated evidence packet.", eyebrow: "Document & prepare" },
  volunteers: { title: "Volunteer community", subtitle: "A local directory for coordinating clean-ups, verification, and follow-up inspections.", eyebrow: "People power" },
  whatsapp: { title: "WhatsApp reporting", subtitle: "A guided prototype of a future chat-based reporting flow.", eyebrow: "Prototype simulation" },
  satellite: { title: "Satellite monitoring readiness", subtitle: "Explore the planned Sentinel-2 integration boundary and its practical limitations.", eyebrow: "Planned integration" },
};

const statusClass: Record<string, string> = {
  REDUMPED: "status-red", PENDING_VERIFICATION: "status-amber", MORE_INFO: "status-amber",
  VERIFIED: "status-blue", CLEANED: "status-green", MONITORING: "status-green", COMPLETED: "status-green",
  PLANNED: "status-blue", REJECTED: "status-gray", CLEAN: "status-green", APPROVED: "status-green",
};

const prettyStatus = (value: string) => value.replaceAll("_", " ").toLowerCase().replace(/(^\w|\s\w)/g, (letter) => letter.toUpperCase());
const dateLabel = (value?: string) => value ? new Date(value).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "—";
const dateTimeLabel = (value?: string) => value ? new Date(value).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "—";
const shortId = (id: string) => id.length > 19 ? `${id.slice(0, 15)}…` : id;
const categorySchema = z.enum(["Plastic waste", "Household waste", "Construction waste", "Mixed waste", "Other"]);

const reportSchema = z.object({
  locationName: z.string().trim().min(3, "Enter a location name.").max(100, "Keep the location name under 100 characters."),
  description: z.string().trim().min(10, "Add at least 10 characters describing the location.").max(1000, "Keep the description under 1,000 characters."),
  category: categorySchema,
  lat: z.coerce.number().min(-90, "Latitude must be between -90 and 90.").max(90, "Latitude must be between -90 and 90."),
  lng: z.coerce.number().min(-180, "Longitude must be between -180 and 180.").max(180, "Longitude must be between -180 and 180."),
  reporterName: z.string().max(80).optional(),
  reporterContact: z.string().max(120).optional(),
});

async function imageData(files: FileList | null, maxImages = 5) {
  if (!files?.length) return [];
  if (files.length > maxImages) throw new Error(`Choose no more than ${maxImages} photographs.`);
  const selected = Array.from(files);
  for (const file of selected) {
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) throw new Error("Upload a JPEG, PNG, or WebP photograph.");
    if (file.size > 5 * 1024 * 1024) throw new Error("Each photograph must be 5 MB or smaller.");
  }
  return Promise.all(selected.map(async (file) => {
    let bitmap: ImageBitmap;
    try { bitmap = await createImageBitmap(file); }
    catch { throw new Error(`Could not decode ${file.name} as an image.`); }
    const scale = Math.min(1, 1280 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d");
    if (!context) { bitmap.close(); throw new Error("This browser cannot prepare image uploads."); }
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((result) => result ? resolve(result) : reject(new Error(`Could not prepare ${file.name}.`)), "image/jpeg", 0.72));
    return new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error(`Could not read ${file.name}.`));
      reader.readAsDataURL(blob);
    });
  }));
}

function addActivity(data: AppData, action: string, details: string): ActivityLog[] {
  return [{ id: createId("activity"), action, details, createdAt: new Date().toISOString() }, ...data.activityLogs];
}

function Pill({ value }: { value: string }) {
  return <span className={`status ${statusClass[value] ?? "status-gray"}`}>{prettyStatus(value)}</span>;
}

function SampleTag({ sample }: { sample?: boolean }) {
  return sample ? <span className="sample-mark">SAMPLE</span> : null;
}

function PageHeading({ section, action }: { section: string; action?: ReactNode }) {
  const info = pageInfo[section] ?? pageInfo.dashboard;
  return (
    <div className="page-heading">
      <div><p className="eyebrow">{info.eyebrow}</p><h1>{info.title}</h1><p className="subheading">{info.subtitle}</p></div>
      {action}
    </div>
  );
}

function Panel({ title, caption, action, children, className = "" }: { title: ReactNode; caption?: string; action?: ReactNode; children: ReactNode; className?: string }) {
  return <section className={`panel ${className}`}><div className="panel-header"><div><h2 className="panel-title">{title}</h2>{caption && <p className="panel-caption">{caption}</p>}</div>{action}</div>{children}</section>;
}

function Notice({ tone = "info", children }: { tone?: "info" | "warn" | "danger"; children: ReactNode }) {
  const Icon = tone === "danger" ? AlertTriangle : tone === "warn" ? Info : CheckCircle2;
  return <div className={`notice notice-${tone}`}><Icon size={15} /> <div>{children}</div></div>;
}

function Field({ label, required, hint, children, full = false }: { label: string; required?: boolean; hint?: string; children: ReactNode; full?: boolean }) {
  const fieldId = useId();
  const isFormControl = isValidElement(children) && ["input", "select", "textarea"].includes(String(children.type));
  const control = isFormControl
    ? cloneElement(children as ReactElement<{ id?: string }>, { id: fieldId })
    : children;
  return <div className={`form-field ${full ? "full" : ""}`}>{isFormControl ? <label className="form-label" htmlFor={fieldId}>{label}{required && <span className="required"> *</span>}</label> : <span className="form-label" id={fieldId}>{label}{required && <span className="required"> *</span>}</span>}{control}{hint && <span className="field-hint">{hint}</span>}</div>;
}

function Empty({ title, message }: { title: string; message: string }) {
  return <div className="empty-state"><strong>{title}</strong>{message}</div>;
}

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><div className="modal" role="dialog" aria-modal="true" aria-label={title}><div className="modal-heading"><div><p className="eyebrow">KangleiWatch workspace</p><h2 className="panel-title">{title}</h2></div><button className="icon-button" aria-label="Close dialog" onClick={onClose}><X size={18} /></button></div>{children}</div></div>;
}

function StatCard({ label, value, note, icon: Icon, tone }: { label: string; value: number; note: string; icon: typeof Home; tone: string }) {
  return <div className="stat-card"><div className="stat-top"><span>{label}</span><span className="stat-icon" style={{ background: `${tone}14`, color: tone }}><Icon size={15} /></span></div><div className="stat-value">{value}</div><div className="stat-foot">{note}</div></div>;
}

function PhotoStrip({ photos }: { photos: string[] }) {
  return photos.length ? <div className="photo-strip">{photos.map((src, index) => <a key={`${src.slice(0, 24)}-${index}`} href={src} target="_blank" rel="noreferrer"><Image src={src} alt={`Uploaded site evidence ${index + 1}`} width={58} height={52} unoptimized style={{ objectFit: "cover" }} /></a>)}</div> : null;
}

function DataTable({ headers, children }: { headers: string[]; children: ReactNode }) {
  return <div className="table-wrap"><table><thead><tr>{headers.map((header) => <th key={header}>{header}</th>)}</tr></thead><tbody>{children}</tbody></table></div>;
}

export function AppShell({ section }: { section: string }) {
  const pathname = usePathname();
  const router = useRouter();
  const [data, setData] = useState<AppData>(seedData);
  const [ready, setReady] = useState(false);
  const [online, setOnline] = useState(true);
  const [mobileNav, setMobileNav] = useState(false);
  const [toast, setToast] = useState("");
  const [queuedCount, setQueuedCount] = useState(0);
  const [search, setSearch] = useState("");
  const [resetOpen, setResetOpen] = useState(false);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const notify = useCallback((message: string) => {
    setToast(message);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(""), 3800);
  }, []);

  useEffect(() => {
    void Promise.resolve().then(() => {
      setData(loadData());
      setReady(true);
      setOnline(navigator.onLine);
    });
    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      if (toastTimer.current) clearTimeout(toastTimer.current);
    };
  }, []);

  const persist = useCallback((change: (current: AppData) => AppData) => {
    if (!ready) return false;
    try {
      const next = change(data);
      saveData(next);
      setData(next);
      return true;
    } catch (error) {
      notify(error instanceof Error && error.name === "QuotaExceededError"
        ? "Browser storage is full. Remove large photos or export your data before continuing."
        : "Could not save this change in browser storage.");
      return false;
    }
  }, [data, notify, ready]);

  const syncQueue = useCallback(async () => {
    if (!navigator.onLine || !ready) return;
    try {
      const queued = await listQueuedReports();
      let synced = 0;
      let updated = data;
      for (const item of queued) {
        const report = item.payload as unknown as Report;
        if (!report.locationName || !report.id || !report.reportedAt) continue;
        const exists = updated.reports.some((existing) => existing.id === report.id);
        if (!exists) updated = { ...updated, reports: [report, ...updated.reports], sites: [{ id: createId("site"), reportId: report.id, locationName: report.locationName, lat: report.lat, lng: report.lng, status: "REPORTED", createdAt: report.reportedAt }, ...updated.sites], activityLogs: addActivity(updated, "Offline report synced", `${report.id} was submitted after connectivity returned.`) };
        saveData(updated);
        await removeQueuedReport(item.id);
        synced += 1;
      }
      setData(updated);
      setQueuedCount((await listQueuedReports()).length);
      if (synced) notify(`${synced} offline report${synced === 1 ? "" : "s"} synced to this workspace.`);
    } catch {
      notify("Offline reports are still queued. They will retry when storage or connectivity is available.");
    }
  }, [data, notify, ready]);

  useEffect(() => {
    if (!ready || !online) return;
    const timer = window.setTimeout(() => { void syncQueue(); }, 0);
    return () => window.clearTimeout(timer);
  }, [online, ready, syncQueue]);

  useEffect(() => {
    if (ready) void listQueuedReports().then((items) => setQueuedCount(items.length)).catch(() => setQueuedCount(0));
  }, [ready]);

  const pendingCount = data.reports.filter((report) => report.status === "PENDING_VERIFICATION" || report.status === "MORE_INFO").length;
  const redumpedSites = data.sites.filter((site) => site.status === "REDUMPED");
  const currentPath = pathname?.split("/")[1] || section;
  const doReset = () => setResetOpen(true);
  const confirmReset = async () => {
    try {
      const seed = resetData();
      await clearOfflineData();
      setData(seed);
      setQueuedCount(0);
      setResetOpen(false);
      notify("Demonstration workspace restored.");
    } catch {
      notify("Could not reset browser storage.");
    }
  };

  if (!ready) return <div style={{ minHeight: "100vh", display: "grid", placeItems: "center", color: "#65736a", fontSize: 12 }}>Loading KangleiWatch workspace…</div>;

  return (
    <div className="app-layout">
      <aside className={`sidebar ${mobileNav ? "open" : ""}`}>
        <Link href="/dashboard" className="brand" onClick={() => setMobileNav(false)}>
          <span className="brand-mark"><Leaf size={21} /></span>
          <span><span className="brand-name">KangleiWatch</span><span className="brand-tag" style={{ display: "block" }}>Clean Today. Monitor Tomorrow.</span></span>
        </Link>
        <div className="demo-tag"><i /> DEMO MODE</div>
        {navigation.map((group) => <div key={group.heading}><div className="nav-caption">{group.heading}</div>{group.items.map(({ path, label, icon: Icon }) =>
          <Link href={`/${path}`} key={path} className={`nav-link ${currentPath === path ? "active" : ""}`} onClick={() => setMobileNav(false)}>
            <Icon size={15} strokeWidth={1.8} /><span>{label}</span>
            {path === "verification" && pendingCount > 0 && <span className="nav-badge">{pendingCount}</span>}
            {path === "evidence" && redumpedSites.length > 0 && <span className="nav-badge">{redumpedSites.length}</span>}
          </Link>)}</div>)}
        <div className="sidebar-bottom">
          <div className="demo-tag" style={{ margin: 0 }}><Sparkles size={12} /> Local demo</div>
          <p>Data stays in this browser. Sample locations are illustrative; no live satellite observations.</p>
          <button className="reset-link" onClick={doReset}><RefreshCw size={11} style={{ verticalAlign: "middle", marginRight: 5 }} />Reset demonstration data</button>
        </div>
      </aside>
      {mobileNav && <button aria-label="Close navigation" onClick={() => setMobileNav(false)} style={{ position: "fixed", inset: 0, border: 0, background: "#10231860", zIndex: 15 }} />}
      <main className="main-area">
        <header className="topbar">
          <div style={{ display: "flex", alignItems: "center", gap: 11 }}><button aria-label="Open menu" className="mobile-menu" onClick={() => setMobileNav(true)}><Menu size={19} /></button><div className="crumbs">KangleiWatch <span style={{ margin: "0 6px", color: "#b1bbb4" }}>/</span> <strong>{pageInfo[section]?.title ?? "Dashboard"}</strong></div></div>
          <div className="top-actions"><div className={`connection ${online ? "" : "offline"}`} title={online ? "Online: changes can be saved to this browser" : "Offline: new reports will remain queued locally"}><span className="connection-dot" /> <span>{online ? "Online" : "Offline"}</span></div>{queuedCount > 0 && <span className="status status-amber">{queuedCount} queued</span>}<button className="icon-button" aria-label="Pending verification reports" title={`${pendingCount} reports pending verification`} onClick={() => router.push("/verification")}><Bell size={16} />{pendingCount > 0 && <span style={{ fontSize: 8, color: "#dc3e36", marginLeft: 2 }}>{pendingCount}</span>}</button><span className="avatar">KW</span></div>
        </header>
        <div className="content">
          {section === "dashboard" && <Dashboard data={data} />}
          {section === "report" && <ReportPage persist={persist} notify={notify} online={online} queuedCount={queuedCount} setQueuedCount={setQueuedCount} />}
          {section === "map" && <MapPage data={data} search={search} setSearch={setSearch} />}
          {section === "verification" && <VerificationPage data={data} persist={persist} notify={notify} />}
          {section === "cleanup" && <CleanupPage data={data} persist={persist} notify={notify} />}
          {section === "monitoring" && <MonitoringPage data={data} persist={persist} notify={notify} />}
          {section === "evidence" && <EvidencePage data={data} persist={persist} notify={notify} />}
          {section === "volunteers" && <VolunteersPage data={data} persist={persist} notify={notify} />}
          {section === "whatsapp" && <WhatsAppPage persist={persist} notify={notify} />}
          {section === "satellite" && <SatellitePage />}
        </div>
      </main>
      {toast && <div role="status" className="toast">{toast}</div>}
      {resetOpen && <Modal title="Reset demonstration data" onClose={() => setResetOpen(false)}><p className="subheading">This clears reports, clean-ups, inspections, evidence packets, local drafts, and queued submissions saved in this browser, then restores the original sample workspace.</p><div className="form-actions"><button className="button button-danger" onClick={() => void confirmReset()}><RefreshCw size={12} /> Reset this browser</button><button className="button button-secondary" onClick={() => setResetOpen(false)}>Cancel</button></div></Modal>}
    </div>
  );
}

function Dashboard({ data }: { data: AppData }) {
  const sitesPending = data.sites.filter((site) => site.status === "PENDING_VERIFICATION").length;
  const verifiedSites = data.sites.filter((site) => !["REPORTED", "PENDING_VERIFICATION", "REJECTED"].includes(site.status)).length;
  const completedEvents = data.cleanupEvents.filter((event) => event.status === "COMPLETED").length;
  const activeMonitoring = data.sites.filter((site) => site.status === "MONITORING").length;
  const completedInspections = data.inspections.filter((inspection) => Boolean(inspection.completedAt)).length;
  const chartData = useMemo(() => Array.from({ length: 6 }, (_, index) => {
    const month = new Date();
    month.setMonth(month.getMonth() - (5 - index), 1);
    const label = month.toLocaleDateString("en-IN", { month: "short" });
    const monthIndex = month.getMonth();
    const year = month.getFullYear();
    return {
      month: label,
      reports: data.reports.filter((report) => { const date = new Date(report.reportedAt); return date.getMonth() === monthIndex && date.getFullYear() === year; }).length,
      inspections: data.inspections.filter((inspection) => { if (!inspection.completedAt) return false; const date = new Date(inspection.completedAt); return date.getMonth() === monthIndex && date.getFullYear() === year; }).length,
    };
  }), [data.reports, data.inspections]);
  const upcoming = [...data.inspections].filter((inspection) => !inspection.completedAt).sort((a, b) => a.dueAt.localeCompare(b.dueAt)).slice(0, 4);
  const recent = [...data.reports].sort((a, b) => b.reportedAt.localeCompare(a.reportedAt)).slice(0, 4);
  const siteName = (id: string) => data.sites.find((site) => site.id === id)?.locationName ?? "Unknown location";

  return <>
    <PageHeading section="dashboard" action={<Link className="button button-primary" href="/report"><Plus size={14} /> New report</Link>} />
    <div className="stats-grid">
      <StatCard label="Reported locations" value={data.reports.length} note="All reports in this workspace" icon={MapPin} tone="#2874c6" />
      <StatCard label="Pending verification" value={data.reports.filter((report) => report.status === "PENDING_VERIFICATION" || report.status === "MORE_INFO").length} note={`${sitesPending} site${sitesPending === 1 ? "" : "s"} awaiting review`} icon={ClipboardCheck} tone="#d48a19" />
      <StatCard label="Verified sites" value={verifiedSites} note="Approved for community action" icon={ShieldCheck} tone="#258254" />
      <StatCard label="Clean-ups completed" value={completedEvents} note="With follow-up schedules" icon={HeartHandshake} tone="#15966b" />
      <StatCard label="Locations being monitored" value={activeMonitoring} note="7 / 14 / 30 day follow-up" icon={Navigation} tone="#4d8c68" />
      <StatCard label="Re-dumped locations" value={data.sites.filter((site) => site.status === "REDUMPED").length} note="Needs evidence and follow-up" icon={AlertTriangle} tone="#d3483e" />
      <StatCard label="Inspections recorded" value={completedInspections} note="Across all clean-up drives" icon={CalendarDays} tone="#647dca" />
      <StatCard label="Evidence packets" value={data.evidencePackets.length} note="Prepared from stored records" icon={FileText} tone="#9a68aa" />
    </div>

    <div className="dashboard-grid">
      <Panel title="Monitoring activity" caption="Reports and completed inspections, by month">
        <div className="panel-body"><div className="chart-wrap"><ResponsiveContainer width="100%" height="100%"><AreaChart data={chartData} margin={{ top: 8, right: 6, left: -20, bottom: 0 }}>
          <defs><linearGradient id="reportsFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#0d9666" stopOpacity={0.17} /><stop offset="95%" stopColor="#0d9666" stopOpacity={0} /></linearGradient><linearGradient id="inspectionFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#4383ca" stopOpacity={0.15} /><stop offset="95%" stopColor="#4383ca" stopOpacity={0} /></linearGradient></defs>
          <CartesianGrid stroke="#eef2ef" vertical={false} /><XAxis dataKey="month" tick={{ fontSize: 9, fill: "#87948b" }} axisLine={false} tickLine={false} /><YAxis allowDecimals={false} tick={{ fontSize: 9, fill: "#87948b" }} axisLine={false} tickLine={false} /><Tooltip contentStyle={{ border: "1px solid #e7ece8", borderRadius: 8, fontSize: 10 }} /><Area type="monotone" dataKey="reports" name="Reports" stroke="#15966b" strokeWidth={2} fill="url(#reportsFill)" /><Area type="monotone" dataKey="inspections" name="Inspections" stroke="#4383ca" strokeWidth={2} fill="url(#inspectionFill)" />
        </AreaChart></ResponsiveContainer></div></div>
      </Panel>
      <Panel title="Upcoming inspections" caption="Your next scheduled site visits" action={<Link href="/monitoring" className="button button-secondary button-small">View schedule <ArrowRight size={12} /></Link>}>
        <div className="panel-body card-list">{upcoming.length ? upcoming.map((task) => <div className="list-row" key={task.id}><div className="list-row-main"><p className="list-row-title">{siteName(task.siteId)}</p><p className="list-row-meta">Day {task.day} check · Due {dateLabel(task.dueAt)}</p></div><Pill value="PLANNED" /></div>) : <Empty title="No upcoming inspections" message="Complete a clean-up to start a monitoring schedule." />}</div>
      </Panel>
    </div>

    <div className="dashboard-lower">
      <Panel title="Recent reports" caption="Latest locations submitted to the community" action={<Link href="/map" className="button button-secondary button-small">All locations <ArrowRight size={12} /></Link>}>
        <DataTable headers={["Location", "Category", "Reported", "Status"]}>{recent.length ? recent.map((report) => <tr key={report.id}><td><div className="primary-cell">{report.locationName}<SampleTag sample={report.isDemo} /></div><div className="secondary-cell">{shortId(report.id)}</div></td><td>{report.category}</td><td>{dateLabel(report.reportedAt)}</td><td><Pill value={report.status} /></td></tr>) : <tr><td colSpan={4}><Empty title="No reports yet" message="New community reports will appear here." /></td></tr>}</DataTable>
      </Panel>
      <Panel title="Quick actions" caption="Keep the spot → verify → clean → watch cycle moving">
        <div className="panel-body quick-grid">
          <Link href="/report" className="quick-action"><span className="quick-action-icon"><MapPin size={15} /></span><span><b>Report a site</b><small>Spot a location</small></span></Link>
          <Link href="/verification" className="quick-action"><span className="quick-action-icon"><ShieldCheck size={15} /></span><span><b>Verify a report</b><small>{pendingCountText(data)}</small></span></Link>
          <Link href="/cleanup" className="quick-action"><span className="quick-action-icon"><HeartHandshake size={15} /></span><span><b>Plan a clean-up</b><small>Coordinate volunteers</small></span></Link>
          <Link href="/monitoring" className="quick-action"><span className="quick-action-icon"><EyeIcon /></span><span><b>Log an inspection</b><small>Keep watching</small></span></Link>
        </div>
      </Panel>
    </div>

    <div style={{ marginTop: 14 }}>
      <Panel title="Locations at a glance" caption="OpenStreetMap · Demonstration records are illustrative, not live observations" action={<Link href="/map" className="button button-secondary button-small">Open map <ArrowRight size={12} /></Link>}>
        <div className="panel-body"><SiteMap data={data} /></div>
      </Panel>
    </div>
    <p className="footer-note">Activity and totals are calculated from the current browser workspace records. No real-time satellite observations are displayed. Evidence is prepared for submission to IMC; KangleiWatch does not issue fines or make enforcement decisions.</p>
  </>;
}

function EyeIcon() { return <Navigation size={15} />; }
function pendingCountText(data: AppData) {
  const count = data.reports.filter((report) => report.status === "PENDING_VERIFICATION" || report.status === "MORE_INFO").length;
  return count ? `${count} awaiting review` : "Queue is up to date";
}

function SiteMap({ data, onSelect }: { data: AppData; onSelect?: (site: Site) => void }) {
  return data.sites.length ? <MapView sites={data.sites} reports={data.reports} inspections={data.inspections} onSelect={onSelect} /> : <div className="map-canvas empty-state">Locations will appear here once they are reported.</div>;
}

function ReportPage({ persist, notify, online, queuedCount, setQueuedCount }: {
  persist: (change: (current: AppData) => AppData) => boolean; notify: (message: string) => void;
  online: boolean; queuedCount: number; setQueuedCount: (count: number | ((current: number) => number)) => void;
}) {
  const [form, setForm] = useState({ locationName: "", description: "", category: "Mixed waste" as WasteCategory, lat: "24.8100", lng: "93.9350", reportedAt: new Date().toISOString().slice(0, 16), reporterName: "", reporterContact: "" });
  const [photos, setPhotos] = useState<string[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [savingDraft, setSavingDraft] = useState(false);
  const [draftStatus, setDraftStatus] = useState("Draft will be saved on this device.");
  const [showMapPicker, setShowMapPicker] = useState(false);
  const hydrated = useRef(false);

  useEffect(() => {
    void loadDraft().then((draft) => {
      if (draft) {
        const payload = draft.payload as { form?: typeof form; photos?: string[] } | undefined;
        if (payload?.form) setForm((current) => ({ ...current, ...payload.form }));
        if (payload?.photos) setPhotos(payload.photos);
      }
      hydrated.current = true;
    }).catch(() => { hydrated.current = true; });
  }, []);
  useEffect(() => {
    if (!hydrated.current) return;
    setSavingDraft(true);
    setDraftStatus("Saving local draft…");
    const timer = setTimeout(() => {
      void saveDraft({ payload: { form, photos } }).then(() => {
        setSavingDraft(false);
        setDraftStatus("Draft saved on this device.");
      }).catch(() => {
        setSavingDraft(false);
        setDraftStatus("Draft could not be saved in this browser.");
      });
    }, 350);
    return () => clearTimeout(timer);
  }, [form, photos]);

  const setField = (key: keyof typeof form, value: string) => setForm((current) => ({ ...current, [key]: value }));
  const updatePhotos = async (event: ChangeEvent<HTMLInputElement>) => {
    try { setPhotos(await imageData(event.target.files)); }
    catch (error) { notify(error instanceof Error ? error.message : "Could not load photographs."); }
    event.target.value = "";
  };
  const locateMe = () => {
    if (!navigator.geolocation) { notify("This browser does not support GPS location."); return; }
    notify("Requesting location permission…");
    navigator.geolocation.getCurrentPosition(
      (position) => setForm((current) => ({ ...current, lat: position.coords.latitude.toFixed(6), lng: position.coords.longitude.toFixed(6) })),
      (error) => notify(error.code === error.PERMISSION_DENIED ? "Location permission was denied. Enter coordinates manually." : "Could not get GPS coordinates. Enter them manually."),
      { enableHighAccuracy: true, timeout: 10000 },
    );
  };
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrors({});
    const parsed = reportSchema.safeParse(form);
    if (!parsed.success) {
      const nextErrors: Record<string, string> = {};
      parsed.error.issues.forEach((issue) => { const key = String(issue.path[0]); nextErrors[key] ??= issue.message; });
      setErrors(nextErrors);
      notify("Please correct the highlighted fields.");
      return;
    }
    if (!Number.isFinite(new Date(form.reportedAt).getTime()) || new Date(form.reportedAt).getTime() > Date.now()) { setErrors({ reportedAt: "Choose a valid date and time that is not in the future." }); return; }
    const report: Report = {
      id: `KW-${new Date().getFullYear()}-${createId("report").slice(-8).toUpperCase()}`,
      locationName: parsed.data.locationName,
      description: parsed.data.description,
      category: parsed.data.category,
      photos,
      lat: parsed.data.lat,
      lng: parsed.data.lng,
      reportedAt: new Date(form.reportedAt).toISOString(),
      reporterName: parsed.data.reporterName || undefined,
      reporterContact: parsed.data.reporterContact || undefined,
      status: "PENDING_VERIFICATION",
      verificationHistory: [],
    };
    if (!online) {
      try {
        await queueReport({ id: report.id, createdAt: new Date().toISOString(), payload: report as unknown as Record<string, unknown> });
        setQueuedCount((current) => current + 1);
        try { await clearDraft(); } catch { notify("Report was queued, but the saved form draft could not be cleared."); return; }
        setForm({ locationName: "", description: "", category: "Mixed waste", lat: "24.8100", lng: "93.9350", reportedAt: new Date().toISOString().slice(0, 16), reporterName: "", reporterContact: "" });
        setPhotos([]);
        setDraftStatus("Report queued locally. Waiting for connectivity.");
        notify(`Report ${report.id} saved on this device. It is not submitted until connectivity returns.`);
      } catch {
        notify("Could not save this report offline. Your draft is still in the form; try again or reconnect.");
      }
      return;
    }
    const saved = persist((current) => ({ ...current, reports: [report, ...current.reports], sites: [{ id: createId("site"), reportId: report.id, locationName: report.locationName, lat: report.lat, lng: report.lng, status: "REPORTED", createdAt: report.reportedAt }, ...current.sites], activityLogs: addActivity(current, "Report submitted", `${report.id} entered the volunteer verification queue.`) }));
    if (!saved) return;
    try { await clearDraft(); } catch { notify("Report submitted; the saved draft could not be cleared."); return; }
    setForm({ locationName: "", description: "", category: "Mixed waste", lat: "24.8100", lng: "93.9350", reportedAt: new Date().toISOString().slice(0, 16), reporterName: "", reporterContact: "" });
    setPhotos([]);
    notify(`Report ${report.id} submitted for volunteer verification.`);
  };

  return <>
    <PageHeading section="report" />
    <div style={{ maxWidth: 850 }}>
      <Notice tone={online ? "info" : "warn"}>{online ? "This local demo stores submissions in the current browser only. Reporter contact details are not shown on the public map." : "You are offline. Submit to save a private queued copy on this device; it will not appear as a submitted report until it syncs."}</Notice>
      <form className="form-card" style={{ padding: 18 }} onSubmit={submit}>
        <div className="form-grid">
          <Field label="Location name" required hint="Use a nearby landmark that volunteers can recognise.">
            <input className="input" value={form.locationName} onChange={(event) => setField("locationName", event.target.value)} placeholder="e.g. Cheirap Court underpass" required aria-invalid={Boolean(errors.locationName)} />
            {errors.locationName && <span className="field-hint" style={{ color: "#b6322d" }}>{errors.locationName}</span>}
          </Field>
          <Field label="Waste category" required><select className="select" value={form.category} onChange={(event) => setField("category", event.target.value)}>{categorySchema.options.map((category) => <option key={category}>{category}</option>)}</select></Field>
          <Field label="Description" required full hint="Describe what is visible and how to find the spot. Avoid identifying or accusing people.">
            <textarea className="textarea" value={form.description} onChange={(event) => setField("description", event.target.value)} placeholder="What kind of waste is present? Which side of the road or landmark?" required />
            {errors.description && <span className="field-hint" style={{ color: "#b6322d" }}>{errors.description}</span>}
          </Field>
          <Field label="Latitude" required hint="Decimal degrees. GPS is optional; coordinates can be entered manually."><input className="input" type="number" step="any" min="-90" max="90" value={form.lat} onChange={(event) => setField("lat", event.target.value)} required />{errors.lat && <span className="field-hint" style={{ color: "#b6322d" }}>{errors.lat}</span>}</Field>
          <Field label="Longitude" required hint="Decimal degrees."><input className="input" type="number" step="any" min="-180" max="180" value={form.lng} onChange={(event) => setField("lng", event.target.value)} required />{errors.lng && <span className="field-hint" style={{ color: "#b6322d" }}>{errors.lng}</span>}</Field>
          <div className="form-field full"><div className="form-actions" style={{ marginTop: 0 }}><button type="button" className="button button-secondary button-small" onClick={locateMe}><Navigation size={13} /> Use my current location</button><button type="button" className="button button-secondary button-small" onClick={() => setShowMapPicker((current) => !current)}><MapPin size={13} /> {showMapPicker ? "Close map picker" : "Choose on map"}</button></div>{showMapPicker && <div style={{ marginTop: 9 }}><p className="field-hint">Select a point on the map to set the report coordinates. Map tiles require an internet connection.</p><LocationPicker lat={Number(form.lat) || 24.81} lng={Number(form.lng) || 93.935} onSelect={(lat, lng) => setForm((current) => ({ ...current, lat: lat.toFixed(6), lng: lng.toFixed(6) }))} /></div>}</div>
          <Field label="Date and time" required><input className="input" type="datetime-local" value={form.reportedAt} max={new Date().toISOString().slice(0, 16)} onChange={(event) => setField("reportedAt", event.target.value)} required />{errors.reportedAt && <span className="field-hint" style={{ color: "#b6322d" }}>{errors.reportedAt}</span>}</Field>
          <Field label="Photographs" hint="Up to 5 JPEG, PNG, or WebP images, max 5 MB each. Images are resized for local storage; review faces and number plates before public sharing.">
            <input className="input" type="file" accept="image/jpeg,image/png,image/webp" multiple onChange={updatePhotos} aria-label="Upload report photographs" />
          </Field>
          {photos.length > 0 && <div className="form-field full"><div className="photo-preview">{photos.map((photo, index) => <Image key={index} src={photo} alt={`Report photo preview ${index + 1}`} width={75} height={65} unoptimized style={{ objectFit: "cover" }} />)}</div></div>}
          <Field label="Your name" hint="Optional. Reporter details are not displayed on the map."><input className="input" value={form.reporterName} onChange={(event) => setField("reporterName", event.target.value)} autoComplete="name" /></Field>
          <Field label="Contact details" hint="Optional. Kept with the report record in this browser."><input className="input" value={form.reporterContact} onChange={(event) => setField("reporterContact", event.target.value)} autoComplete="tel" /></Field>
        </div>
        <div className="form-actions"><button className="button button-primary" type="submit"><Upload size={13} /> {online ? "Submit for verification" : "Queue report on this device"}</button><span className="field-hint">{savingDraft ? "Saving local draft…" : draftStatus}{queuedCount > 0 ? ` · ${queuedCount} queued report${queuedCount === 1 ? "" : "s"}` : ""}</span></div>
      </form>
      <p className="footer-note">Submission creates a unique reference ID and starts at <b>Pending verification</b>. In this credential-free demo, local storage is device-only and is not an authenticated or shared service.</p>
    </div>
  </>;
}

function MapPage({ data, search, setSearch }: { data: AppData; search: string; setSearch: (value: string) => void }) {
  const filtered = data.sites.filter((site) => `${site.locationName} ${site.status}`.toLowerCase().includes(search.toLowerCase()));
  const reportFor = (site: Site) => data.reports.find((report) => report.id === site.reportId);
  const lastInspection = (site: Site) => data.inspections.filter((inspection) => inspection.siteId === site.id && inspection.completedAt).sort((a, b) => b.completedAt!.localeCompare(a.completedAt!))[0];
  return <>
    <PageHeading section="map" />
    <Notice tone="warn">These pins are illustrative demonstration records or reports submitted in this browser. They are not real-time satellite observations.</Notice>
    <Panel title="Imphal community map" caption="OpenStreetMap · Public view excludes reporter contact details" action={    <span className="map-legend"><span className="legend-item"><i className="legend-dot" style={{ background: "#dc3e36" }} />Re-dumped</span><span className="legend-item"><i className="legend-dot" style={{ background: "#d48a19" }} />Awaiting review</span><span className="legend-item"><i className="legend-dot" style={{ background: "#059669" }} />Cleaned / monitoring</span><span className="legend-item"><i className="legend-dot" style={{ background: "#2874c6" }} />New / verified</span></span>}>
      <div className="panel-body">
        <div className="map-grid"><div>{filtered.length ? <MapView sites={filtered} reports={data.reports} inspections={data.inspections} /> : <div className="map-canvas empty-state">No locations match this search.</div>}</div><div><div style={{ position: "relative", marginBottom: 9 }}><Search size={14} style={{ position: "absolute", left: 10, top: 10, color: "#849087" }} /><input aria-label="Search locations" className="input" style={{ paddingLeft: 30 }} placeholder="Search locations…" value={search} onChange={(event) => setSearch(event.target.value)} /></div><div className="map-list">{filtered.map((site) => {
          const report = reportFor(site);
          const inspection = lastInspection(site);
          return <div className="map-list-item" key={site.id}><strong>{site.locationName}<SampleTag sample={site.isDemo} /></strong><Pill value={site.status} /><small style={{ display: "block", marginTop: 7 }}>{site.lat.toFixed(5)}, {site.lng.toFixed(5)}</small><small style={{ display: "block", marginTop: 4 }}>Report: {report?.id ?? "—"} · {report?.category ?? "—"}</small><small style={{ display: "block", marginTop: 4 }}>Latest inspection: {inspection ? `${dateLabel(inspection.completedAt)} · ${prettyStatus(inspection.condition ?? "—")}` : "None recorded"}</small><small className="field-hint" style={{ display: "block", marginTop: 4 }}>{report?.photos.length ? `${report.photos.length} photo${report.photos.length === 1 ? "" : "s"} available to reviewers` : "No report photo"}</small></div>
        })}</div></div></div>
      </div>
    </Panel>
    <p className="footer-note">Map tiles are provided by OpenStreetMap when online. Location coordinates are those entered with reports; approximate reporting may be appropriate where precise GPS would create a privacy risk.</p>
  </>;
}

function VerificationPage({ data, persist, notify }: { data: AppData; persist: (change: (current: AppData) => AppData) => boolean; notify: (message: string) => void }) {
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const pending = data.reports.filter((report) => report.status === "PENDING_VERIFICATION" || report.status === "MORE_INFO").sort((a, b) => b.reportedAt.localeCompare(a.reportedAt));
  const history = data.reports.filter((report) => report.verificationHistory.length).sort((a, b) => (b.verificationHistory[0]?.decidedAt ?? "").localeCompare(a.verificationHistory[0]?.decidedAt ?? ""));
  const decide = (report: Report, decision: "APPROVED" | "REJECTED" | "MORE_INFO") => {
    const reason = reasons[report.id]?.trim() ?? "";
    if (decision !== "APPROVED" && reason.length < 5) { notify("Add a short reason (at least 5 characters) for this decision."); return; }
    const record = { id: createId("verification"), reviewer: "Demo volunteer", decidedAt: new Date().toISOString(), decision, reason: reason || "Location reviewed and approved." };
    const saved = persist((current) => {
      const reportList = current.reports.map((item) => item.id === report.id ? { ...item, status: decision === "APPROVED" ? "VERIFIED" as const : decision === "REJECTED" ? "REJECTED" as const : "MORE_INFO" as const, verificationHistory: [record, ...item.verificationHistory] } : item);
      if (decision !== "APPROVED") return {
        ...current,
        reports: reportList,
        sites: decision === "REJECTED" ? current.sites.map((item) => item.reportId === report.id ? { ...item, status: "REJECTED" } : item) : current.sites,
        activityLogs: addActivity(current, `Report ${decision.toLowerCase().replace("_", " ")}`, `${report.id}: ${record.reason}`),
      };
      const existing = current.sites.find((site) => site.reportId === report.id);
      const site: Site = existing
        ? { ...existing, status: decision === "APPROVED" ? "VERIFIED" : decision === "REJECTED" ? "REJECTED" : existing.status }
        : { id: createId("site"), reportId: report.id, locationName: report.locationName, lat: report.lat, lng: report.lng, status: decision === "APPROVED" ? "VERIFIED" : decision === "REJECTED" ? "REJECTED" : "REPORTED", createdAt: new Date().toISOString() };
      return { ...current, reports: reportList, sites: existing ? current.sites.map((item) => item.id === existing.id ? site : item) : [site, ...current.sites], activityLogs: addActivity(current, "Report verified", `${report.id} approved by ${record.reviewer}.`) };
    });
    if (saved) notify(decision === "APPROVED" ? "Report verified. The site is now available for clean-up planning." : `Decision recorded: ${prettyStatus(decision)}.`);
  };
  return <>
    <PageHeading section="verification" />
    <Notice>Approving a report creates or updates a verified site. Rejections and requests for information require a recorded reason. Reporter contact details are not shown in this queue.</Notice>
    <Panel title={`Awaiting review (${pending.length})`} caption="Review the visible evidence and record an accountable decision">
      <div className="panel-body card-list">{pending.length ? pending.map((report) => <article className="list-row" style={{ alignItems: "flex-start" }} key={report.id}>
        <div className="list-row-main" style={{ flex: 1 }}>
          <p className="list-row-title">{report.locationName}<SampleTag sample={report.isDemo} /></p>
          <p className="list-row-meta">{report.id} · {report.category} · Submitted {dateTimeLabel(report.reportedAt)}<br />{report.description}<br />{report.lat.toFixed(5)}, {report.lng.toFixed(5)}</p>
          <PhotoStrip photos={report.photos} />
          <div className="form-actions">
            <input className="input" style={{ maxWidth: 340 }} placeholder="Reason for rejection / more information" value={reasons[report.id] ?? ""} onChange={(event) => setReasons((current) => ({ ...current, [report.id]: event.target.value }))} />
            <span className="row-actions">
              <button className="button button-primary button-small" onClick={() => decide(report, "APPROVED")}><Check size={12} /> Approve</button>
              <button className="button button-secondary button-small" onClick={() => decide(report, "MORE_INFO")}>Request info</button>
              <button className="button button-danger button-small" onClick={() => decide(report, "REJECTED")}>Reject</button>
            </span>
          </div>
        </div>
        <Pill value={report.status} />
      </article>) : <Empty title="The queue is clear" message="New reports will appear here for volunteer review." />}</div>
    </Panel>
    <div style={{ marginTop: 14 }}><Panel title="Decision history" caption="Audit records are retained with each report">
      <DataTable headers={["Location", "Reviewer", "Decision", "Reason", "Recorded"]}>{history.length ? history.flatMap((report) => report.verificationHistory.map((record) => <tr key={record.id}><td><div className="primary-cell">{report.locationName}<SampleTag sample={report.isDemo} /></div><div className="secondary-cell">{report.id}</div></td><td>{record.reviewer}</td><td><Pill value={record.decision} /></td><td>{record.reason}</td><td>{dateTimeLabel(record.decidedAt)}</td></tr>)) : <tr><td colSpan={5}><Empty title="No review decisions yet" message="Completed decisions remain visible here." /></td></tr>}</DataTable>
    </Panel></div>
  </>;
}

function CleanupPage({ data, persist, notify }: { data: AppData; persist: (change: (current: AppData) => AppData) => boolean; notify: (message: string) => void }) {
  const eligibleSites = data.sites.filter((site) => site.status === "VERIFIED" || site.status === "REDUMPED");
  const [form, setForm] = useState({ siteId: eligibleSites[0]?.id ?? "", scheduledAt: "", observations: "", wasteKg: "" });
  const [volunteerIds, setVolunteerIds] = useState<string[]>([]);
  const [beforePhotos, setBeforePhotos] = useState<string[]>([]);
  const [afterPhotos, setAfterPhotos] = useState<string[]>([]);
  const [uploadError, setUploadError] = useState("");
  const [confirmEvent, setConfirmEvent] = useState<CleanupEvent | null>(null);
  const siteName = (id: string) => data.sites.find((site) => site.id === id)?.locationName ?? "Unknown site";
  const updatePhotoGroup = async (event: ChangeEvent<HTMLInputElement>, setter: (photos: string[]) => void) => {
    try { setter(await imageData(event.target.files)); setUploadError(""); }
    catch (error) { setUploadError(error instanceof Error ? error.message : "Could not load photographs."); }
    event.target.value = "";
  };
  const createEvent = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!form.siteId) { notify("Verify a site before planning a clean-up drive."); return; }
    const weight = form.wasteKg ? Number(form.wasteKg) : undefined;
    if (weight !== undefined && (!Number.isFinite(weight) || weight < 0)) { notify("Estimated waste quantity must be zero or more kilograms."); return; }
    const cleanup: CleanupEvent = {
      id: createId("cleanup"), siteId: form.siteId, scheduledAt: new Date(form.scheduledAt).toISOString(), volunteerIds,
      observations: form.observations.trim(), wasteKg: weight, beforePhotos, afterPhotos, status: "PLANNED",
    };
    if (persist((current) => ({ ...current, cleanupEvents: [cleanup, ...current.cleanupEvents], activityLogs: addActivity(current, "Clean-up planned", `A community clean-up was scheduled for ${siteName(cleanup.siteId)}.`) }))) {
      setForm({ siteId: eligibleSites[0]?.id ?? "", scheduledAt: "", observations: "", wasteKg: "" });
      setVolunteerIds([]);
      setBeforePhotos([]);
      setAfterPhotos([]);
      notify("Clean-up drive created and volunteers assigned.");
    }
  };
  const completeEvent = (event: CleanupEvent) => {
    if (event.status === "COMPLETED" || data.inspections.some((task) => task.cleanupEventId === event.id)) {
      notify("Monitoring schedule already exists for this clean-up.");
      return;
    }
    setConfirmEvent(event);
  };
  const confirmCompletion = () => {
    if (!confirmEvent) return;
    const event = confirmEvent;
    const completedAt = new Date();
    const inspections: InspectionTask[] = ([7, 14, 30] as const).map((day) => {
      const dueAt = new Date(completedAt);
      dueAt.setDate(dueAt.getDate() + day);
      return { id: createId(`inspection-day-${day}`), siteId: event.siteId, cleanupEventId: event.id, day, dueAt: dueAt.toISOString(), photos: [] };
    });
    const saved = persist((current) => ({
      ...current,
      cleanupEvents: current.cleanupEvents.map((item) => item.id === event.id ? { ...item, status: "COMPLETED", completedAt: completedAt.toISOString() } : item),
      inspections: [...inspections, ...current.inspections],
      sites: current.sites.map((site) => site.id === event.siteId ? { ...site, status: "MONITORING" } : site),
      activityLogs: addActivity(current, "Clean-up completed", `${siteName(event.siteId)} was cleaned; Day 7, 14 and 30 follow-up tasks were created.`),
    }));
    if (saved) {
      setConfirmEvent(null);
      notify("Clean-up completed. Day 7, 14 and 30 inspections are now scheduled.");
    }
  };
  const planned = [...data.cleanupEvents].sort((a, b) => b.scheduledAt.localeCompare(a.scheduledAt));
  return <>
    <PageHeading section="cleanup" />
    <Notice>When a drive is marked complete, KangleiWatch schedules follow-up inspections for 7, 14, and 30 days after the actual completion timestamp. Repeating the action cannot duplicate those tasks.</Notice>
    <div className="dashboard-grid" style={{ alignItems: "start" }}>
      <Panel title="Plan a community clean-up" caption="Select a verified site and coordinate the team">
        <form className="panel-body" onSubmit={createEvent}>
          <div className="form-grid">
            <Field label="Verified dumping site" required full><select className="select" value={form.siteId} onChange={(event) => setForm((current) => ({ ...current, siteId: event.target.value }))} required disabled={!eligibleSites.length}><option value="">Select a site…</option>{eligibleSites.map((site) => <option key={site.id} value={site.id}>{site.locationName} · {prettyStatus(site.status)}</option>)}</select>{!eligibleSites.length && <span className="field-hint">Only verified or previously re-dumped sites can be scheduled.</span>}</Field>
            <Field label="Event date and time" required><input className="input" type="datetime-local" value={form.scheduledAt} onChange={(event) => setForm((current) => ({ ...current, scheduledAt: event.target.value }))} required /></Field>
            <Field label="Estimated waste (kg)"><input className="input" type="number" min="0" step="0.1" value={form.wasteKg} onChange={(event) => setForm((current) => ({ ...current, wasteKg: event.target.value }))} placeholder="Optional" /></Field>
            <Field label="Observations" full><textarea className="textarea" value={form.observations} onChange={(event) => setForm((current) => ({ ...current, observations: event.target.value }))} placeholder="Access notes, equipment needs, or work plan…" /></Field>
            <Field label="Assign volunteers" full><div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>{data.volunteers.map((volunteer) => <label key={volunteer.id} className="status status-gray" style={{ cursor: "pointer", gap: 5 }}><input type="checkbox" checked={volunteerIds.includes(volunteer.id)} onChange={(event) => setVolunteerIds((current) => event.target.checked ? [...current, volunteer.id] : current.filter((id) => id !== volunteer.id))} />{volunteer.name}</label>)}</div></Field>
            <Field label="Before photographs" hint="Images stay in this browser in demo mode."><input className="input" type="file" accept="image/jpeg,image/png,image/webp" multiple onChange={(event) => void updatePhotoGroup(event, setBeforePhotos)} /></Field>
              <Field label="After photographs" hint="You may add these before marking the drive complete."><input className="input" type="file" accept="image/jpeg,image/png,image/webp" multiple onChange={(event) => void updatePhotoGroup(event, setAfterPhotos)} /></Field>
          </div>
          {uploadError && <p className="field-hint" style={{ color: "#b6322d", marginTop: 9 }}>{uploadError}</p>}
          {(beforePhotos.length > 0 || afterPhotos.length > 0) && <div style={{ marginTop: 8 }}><PhotoStrip photos={[...beforePhotos, ...afterPhotos]} /></div>}
          <div className="form-actions"><button className="button button-primary" disabled={!eligibleSites.length}><Plus size={13} /> Create clean-up drive</button></div>
        </form>
      </Panel>
      <Panel title="Drive summary" caption="The monitoring cycle starts at completion">
        <div className="panel-body"><div className="timeline">
          {[{ title: "Plan", detail: "Select a verified site, date, and volunteer team." }, { title: "Document", detail: "Add observations, estimated quantity, and before/after photos." }, { title: "Complete", detail: "Record the actual clean-up completion timestamp." }, { title: "Keep watch", detail: "Day 7, 14, and 30 tasks are generated automatically." }].map((item) => <div key={item.title} className="timeline-item"><span className="timeline-dot" /><div><h4>{item.title}</h4><p>{item.detail}</p></div></div>)}
        </div></div>
      </Panel>
    </div>
    <div style={{ marginTop: 14 }}><Panel title="Clean-up activity" caption={`${planned.length} event${planned.length === 1 ? "" : "s"} recorded`}>
      <div className="panel-body card-list">{planned.length ? planned.map((event) => <div key={event.id} className="list-row" style={{ alignItems: "flex-start" }}><div className="list-row-main"><p className="list-row-title">{siteName(event.siteId)}<SampleTag sample={event.isDemo} /></p><p className="list-row-meta">{event.id} · {event.status === "COMPLETED" ? `Completed ${dateTimeLabel(event.completedAt)}` : `Scheduled ${dateTimeLabel(event.scheduledAt)}`}<br />{event.observations || "No observations added."}<br />Team: {event.volunteerIds.map((id) => data.volunteers.find((v) => v.id === id)?.name).filter(Boolean).join(", ") || "No volunteers assigned"}{event.wasteKg !== undefined ? ` · ${event.wasteKg} kg estimated` : ""}</p><PhotoStrip photos={[...event.beforePhotos, ...event.afterPhotos]} /></div><div className="row-actions"><Pill value={event.status} />{event.status === "PLANNED" && <button className="button button-primary button-small" onClick={() => completeEvent(event)}><Check size={12} /> Mark completed</button>}</div></div>) : <Empty title="No clean-ups yet" message="Create a drive when a site has been verified." />}</div>
    </Panel></div>
    {confirmEvent && <Modal title="Complete this clean-up?" onClose={() => setConfirmEvent(null)}><p className="subheading">Mark the drive at <b>{siteName(confirmEvent.siteId)}</b> complete now? The actual completion time will be recorded and Day 7, 14, and 30 monitoring tasks will be created.</p><div className="form-actions"><button className="button button-primary" onClick={confirmCompletion}><Check size={12} /> Confirm completion</button><button className="button button-secondary" onClick={() => setConfirmEvent(null)}>Cancel</button></div></Modal>}
  </>;
}

function MonitoringPage({ data, persist, notify }: { data: AppData; persist: (change: (current: AppData) => AppData) => boolean; notify: (message: string) => void }) {
  const [activeTask, setActiveTask] = useState<InspectionTask | null>(null);
  const [condition, setCondition] = useState<InspectionCondition>("CLEAN");
  const [observations, setObservations] = useState("");
  const [photos, setPhotos] = useState<string[]>([]);
  const [inspectorId, setInspectorId] = useState(data.volunteers[0]?.id ?? "");
  const [error, setError] = useState("");
  const siteById = (id: string) => data.sites.find((site) => site.id === id);
  const completedEvents = data.cleanupEvents.filter((event) => event.status === "COMPLETED").sort((a, b) => (b.completedAt ?? "").localeCompare(a.completedAt ?? ""));
  const openTask = (task: InspectionTask) => {
    setActiveTask(task);
    setCondition("CLEAN");
    setObservations("");
    setPhotos([]);
    setInspectorId(data.volunteers[0]?.id ?? "");
    setError("");
  };
  const submitInspection = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!activeTask) return;
    if (observations.trim().length < 5) { setError("Add at least 5 characters describing the current site condition."); return; }
    const completedAt = new Date().toISOString();
    const updatedTask = { ...activeTask, completedAt, condition, observations: observations.trim(), photos, volunteerId: inspectorId || undefined };
    const site = siteById(activeTask.siteId);
    const saved = persist((current) => ({
      ...current,
      inspections: current.inspections.map((task) => task.id === activeTask.id ? updatedTask : task),
      sites: current.sites.map((item) => item.id === activeTask.siteId ? { ...item, status: condition === "REDUMPED" ? "REDUMPED" : "MONITORING" } : item),
      activityLogs: addActivity(current, condition === "REDUMPED" ? "Site re-dumped" : "Inspection completed", `${site?.locationName ?? "Location"} · Day ${activeTask.day}: ${observations.trim()}`),
    }));
    if (saved) {
      setActiveTask(null);
      notify(condition === "REDUMPED" ? "Re-dumping recorded. The site is flagged for evidence follow-up." : "Inspection saved; the location remains under monitoring.");
    }
  };
  const updateInspectionPhotos = async (event: ChangeEvent<HTMLInputElement>) => {
    try { setPhotos(await imageData(event.target.files)); setError(""); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Could not load photographs."); }
    event.target.value = "";
  };
  const inspectionCount = data.inspections.filter((inspection) => Boolean(inspection.completedAt)).length;
  return <>
    <PageHeading section="monitoring" />
    <Notice>Phone photographs are the primary monitoring evidence for small roadside locations. Previous inspections are retained when a site is flagged as re-dumped.</Notice>
    <div className="stats-grid" style={{ gridTemplateColumns: "repeat(3, minmax(0,1fr))" }}>
      <StatCard label="Sites in follow-up" value={completedEvents.length} note="After a completed clean-up" icon={Navigation} tone="#258254" />
      <StatCard label="Inspections completed" value={inspectionCount} note="Historical records retained" icon={CheckCircle2} tone="#2874c6" />
      <StatCard label="Re-dumped" value={data.sites.filter((site) => site.status === "REDUMPED").length} note="Evidence queue updated" icon={AlertTriangle} tone="#d3483e" />
    </div>
    {completedEvents.length ? completedEvents.map((event) => {
      const site = siteById(event.siteId);
      const tasks = data.inspections.filter((task) => task.cleanupEventId === event.id).sort((a, b) => a.day - b.day);
      return <div key={event.id} style={{ marginTop: 13 }}><Panel title={<>{site?.locationName ?? "Unknown location"}<SampleTag sample={event.isDemo || site?.isDemo} /></>} caption={`Clean-up completed ${dateTimeLabel(event.completedAt)} · ${tasks.filter((task) => task.completedAt).length}/${tasks.length} inspections completed`} action={<Pill value={site?.status ?? "MONITORING"} />}>
        <DataTable headers={["Checkpoint", "Due date", "Status", "Current condition", "Evidence / observations", "Action"]}>{tasks.map((task) => <tr key={task.id}>
          <td><div className="primary-cell">Day {task.day}<SampleTag sample={task.isDemo} /></div></td><td>{dateLabel(task.dueAt)}</td><td><Pill value={task.completedAt ? "COMPLETED" : "PLANNED"} /></td><td>{task.condition ? <Pill value={task.condition} /> : "—"}</td><td><span>{task.observations || "—"}</span><PhotoStrip photos={task.photos} /></td><td>{task.completedAt ? <span className="field-hint">Logged {dateLabel(task.completedAt)}</span> : <button className="button button-primary button-small" onClick={() => openTask(task)}>Open inspection</button>}</td>
        </tr>)}</DataTable>
        <div className="panel-body" style={{ borderTop: "1px solid #edf0ed" }}><div className="field-hint">Before: {event.beforePhotos.length || "No"} photos · After: {event.afterPhotos.length || "No"} photos · Volunteers: {event.volunteerIds.map((id) => data.volunteers.find((v) => v.id === id)?.name).filter(Boolean).join(", ") || "None assigned"}</div><PhotoStrip photos={[...event.beforePhotos, ...event.afterPhotos]} /></div>
      </Panel></div>;
    }) : <Panel title="Monitoring schedules"><Empty title="No locations under follow-up yet" message="Mark a clean-up drive complete to automatically create Day 7, 14, and 30 tasks." /></Panel>}
    {activeTask && <Modal title={`Day ${activeTask.day} inspection`} onClose={() => setActiveTask(null)}>
      <form onSubmit={submitInspection}><Notice tone="warn">Record the observed condition at {siteById(activeTask.siteId)?.locationName}. Mark a site re-dumped only when the inspection evidence supports that observation.</Notice>
        <div className="form-grid"><Field label="Current site condition" required full><select className="select" value={condition} onChange={(event) => setCondition(event.target.value as InspectionCondition)}><option value="CLEAN">Clean — no fresh dumping observed</option><option value="REDUMPED">Re-dumped — waste has returned</option></select></Field>
          <Field label="Observation" required full><textarea className="textarea" value={observations} onChange={(event) => setObservations(event.target.value)} placeholder="Describe what you observed at the site…" required /></Field>
          <Field label="Volunteer" full><select className="select" value={inspectorId} onChange={(event) => setInspectorId(event.target.value)}><option value="">Select a volunteer…</option>{data.volunteers.map((volunteer) => <option key={volunteer.id} value={volunteer.id}>{volunteer.name}</option>)}</select></Field>
          <Field label="Fresh photographs" full hint="Maximum 5 JPEG, PNG, or WebP photographs; up to 5 MB each."><input className="input" type="file" accept="image/jpeg,image/png,image/webp" multiple onChange={(event) => void updateInspectionPhotos(event)} /></Field></div>
        {photos.length > 0 && <PhotoStrip photos={photos} />}{error && <p className="field-hint" style={{ color: "#b6322d", marginTop: 8 }}>{error}</p>}
        <div className="form-actions"><button className="button button-primary"><Check size={13} /> Submit inspection</button><button type="button" className="button button-secondary" onClick={() => setActiveTask(null)}>Cancel</button></div>
      </form>
    </Modal>}
  </>;
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[character] ?? character));
}

async function buildEvidencePdf(data: AppData, site: Site, packet: EvidencePacket) {
  const { jsPDF } = await import("jspdf");
  const pdf = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const margin = 16;
  const textWidth = pageWidth - margin * 2;
  let cursor = 20;
  const report = data.reports.find((item) => item.id === site.reportId);

  const ensureRoom = (height: number) => {
    if (cursor + height > pageHeight - margin) {
      pdf.addPage();
      cursor = margin;
    }
  };
  const addText = (text: string, size = 10, bold = false, color: [number, number, number] = [41, 54, 46]) => {
    pdf.setFont("helvetica", bold ? "bold" : "normal");
    pdf.setFontSize(size);
    pdf.setTextColor(...color);
    const lines = pdf.splitTextToSize(text || "—", textWidth);
    const height = lines.length * (size * 0.48) + 2;
    ensureRoom(height);
    pdf.text(lines, margin, cursor);
    cursor += height;
  };
  const addSection = (title: string) => {
    ensureRoom(13);
    cursor += 2;
    pdf.setDrawColor(220, 230, 221);
    pdf.line(margin, cursor, pageWidth - margin, cursor);
    cursor += 6;
    addText(title, 12, true, [22, 101, 52]);
  };
  const addPhotos = (photos: string[], caption: string) => {
    for (const [index, photo] of photos.entries()) {
      const image = pdf.getImageProperties(photo);
      const maxWidth = Math.min(78, textWidth);
      const maxHeight = 48;
      const scale = Math.min(maxWidth / image.width, maxHeight / image.height);
      const width = image.width * scale;
      const height = image.height * scale;
      ensureRoom(height + 12);
      pdf.addImage(photo, "JPEG", margin, cursor, width, height, undefined, "FAST");
      cursor += height + 2;
      addText(`${caption}${photos.length > 1 ? ` ${index + 1}` : ""}`, 8, false, [96, 108, 99]);
    }
  };

  pdf.setProperties({ title: `KangleiWatch evidence packet - ${site.locationName}`, subject: "Community environmental monitoring record", author: "KangleiWatch" });
  pdf.setFillColor(22, 101, 52);
  pdf.rect(0, 0, pageWidth, 39, "F");
  pdf.setTextColor(255, 255, 255);
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(19);
  pdf.text("KangleiWatch", margin, 17);
  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(10);
  pdf.text("Site evidence packet · Clean Today. Monitor Tomorrow.", margin, 25);
  pdf.setFontSize(8);
  pdf.text(`Prepared ${dateTimeLabel(packet.generatedAt)} · ${packet.id}`, margin, 32);
  cursor = 48;

  addSection("Location information");
  addText(site.locationName, 12, true);
  addText(`Coordinates: ${site.lat.toFixed(6)}, ${site.lng.toFixed(6)} · Current status: ${prettyStatus(site.status)}`);
  addText(`Original report reference: ${report?.id ?? "Unavailable"} · Reported: ${dateTimeLabel(report?.reportedAt)}`);

  type TimelineEntry = { at: string; title: string; details: string; photos: string[]; photoLabel: string };
  const timeline: TimelineEntry[] = [];
  if (report) timeline.push({ at: report.reportedAt, title: "Original report", details: `${report.category}. ${report.description}`, photos: report.photos, photoLabel: "Original report photograph" });
  for (const record of report?.verificationHistory ?? []) {
    timeline.push({ at: record.decidedAt, title: `Verification · ${prettyStatus(record.decision)} · ${record.reviewer}`, details: record.reason, photos: [], photoLabel: "" });
  }
  for (const event of data.cleanupEvents.filter((item) => item.siteId === site.id)) {
    timeline.push({
      at: event.completedAt ?? event.scheduledAt,
      title: `Clean-up · ${prettyStatus(event.status)}`,
      details: `${event.observations || "No observations recorded."}${event.wasteKg !== undefined ? ` Estimated waste: ${event.wasteKg} kg.` : ""} Volunteers: ${event.volunteerIds.map((id) => data.volunteers.find((volunteer) => volunteer.id === id)?.name).filter(Boolean).join(", ") || "Not recorded"}.`,
      photos: [...event.beforePhotos, ...event.afterPhotos],
      photoLabel: "Clean-up photograph",
    });
  }
  for (const inspection of data.inspections.filter((item) => item.siteId === site.id)) {
    timeline.push({
      at: inspection.completedAt ?? inspection.dueAt,
      title: `Day ${inspection.day} inspection${inspection.condition ? ` · ${prettyStatus(inspection.condition)}` : " · Scheduled"}`,
      details: `${inspection.observations ?? "No observation recorded."}${inspection.volunteerId ? ` Volunteer: ${data.volunteers.find((volunteer) => volunteer.id === inspection.volunteerId)?.name ?? "Unknown"}.` : ""}`,
      photos: inspection.photos,
      photoLabel: `Day ${inspection.day} inspection photograph`,
    });
  }
  timeline.sort((a, b) => a.at.localeCompare(b.at));
  addSection("Chronological event history");
  for (const entry of timeline) {
    addText(`${dateTimeLabel(entry.at)} · ${entry.title}`, 10, true);
    addText(entry.details, 9);
    if (entry.photos.length) addPhotos(entry.photos, entry.photoLabel);
  }

  addSection("Evidence preparation and legal note");
  addText(`Packet prepared ${dateTimeLabel(packet.generatedAt)} from records stored in the KangleiWatch workspace.`);
  addText("This packet documents community observations for submission to the Imphal Municipal Corporation (IMC). KangleiWatch does not issue fines, identify suspected dumpers, or determine enforcement action. Any enforcement decision remains with the authorised municipal authority.");
  addText("Reporter contact details are excluded. Review photographs for faces and number plates before public sharing.", 9, false, [96, 108, 99]);

  const pageCount = pdf.getNumberOfPages();
  for (let page = 1; page <= pageCount; page += 1) {
    pdf.setPage(page);
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(8);
    pdf.setTextColor(125, 137, 128);
    pdf.text(`KangleiWatch · ${page} / ${pageCount}`, pageWidth - margin, pageHeight - 8, { align: "right" });
  }
  return pdf;
}

function EvidencePage({ data, persist, notify }: { data: AppData; persist: (change: (current: AppData) => AppData) => boolean; notify: (message: string) => void }) {
  const [selectedId, setSelectedId] = useState("");
  const redumped = data.sites.filter((site) => site.status === "REDUMPED");
  const selected = redumped.find((site) => site.id === selectedId) ?? redumped[0];
  const report = selected ? data.reports.find((item) => item.id === selected.reportId) : undefined;
  const cleanups = selected ? data.cleanupEvents.filter((item) => item.siteId === selected.id).sort((a, b) => (a.completedAt ?? a.scheduledAt).localeCompare(b.completedAt ?? b.scheduledAt)) : [];
  const inspections = selected ? data.inspections.filter((item) => item.siteId === selected.id).sort((a, b) => a.dueAt.localeCompare(b.dueAt)) : [];
  const verification = report?.verificationHistory ?? [];
  const image = (photo: string, label: string) => `<figure><img src="${photo}" alt="${escapeHtml(label)}" style="max-width:320px;max-height:220px;object-fit:contain;border:1px solid #ddd;border-radius:6px" /><figcaption>${escapeHtml(label)}</figcaption></figure>`;
  const printPacket = (packetId: string, target: Site | undefined = selected) => {
    if (!target) return;
    const selected = target;
    const report = data.reports.find((item) => item.id === target.reportId);
    const cleanups = data.cleanupEvents.filter((item) => item.siteId === target.id).sort((a, b) => (a.completedAt ?? a.scheduledAt).localeCompare(b.completedAt ?? b.scheduledAt));
    const inspections = data.inspections.filter((item) => item.siteId === target.id).sort((a, b) => a.dueAt.localeCompare(b.dueAt));
    const lastRedump = inspections.filter((item) => item.condition === "REDUMPED").sort((a, b) => (b.completedAt ?? "").localeCompare(a.completedAt ?? ""))[0];
    const verification = report?.verificationHistory ?? [];
    const reportHistory = report ? `<section><h2>Original report</h2><p><strong>Reference:</strong> ${escapeHtml(report.id)} · <strong>Reported:</strong> ${escapeHtml(dateTimeLabel(report.reportedAt))}</p><p><strong>Category:</strong> ${escapeHtml(report.category)}</p><p>${escapeHtml(report.description)}</p><div class="photos">${report.photos.map((photo) => image(photo, "Original report photograph")).join("")}</div></section>` : "";
    const verifyHistory = verification.map((record) => `<p><strong>${escapeHtml(record.decision)}</strong> · ${escapeHtml(record.reviewer)} · ${escapeHtml(dateTimeLabel(record.decidedAt))}<br>${escapeHtml(record.reason)}</p>`).join("");
    const cleanupHistory = cleanups.map((event) => `<section><h2>Clean-up · ${escapeHtml(dateTimeLabel(event.completedAt ?? event.scheduledAt))}</h2><p><strong>Status:</strong> ${escapeHtml(event.status)} · <strong>Estimated waste:</strong> ${event.wasteKg === undefined ? "Not recorded" : `${event.wasteKg} kg`}</p><p>${escapeHtml(event.observations || "No observations recorded.")}</p><p><strong>Volunteers:</strong> ${escapeHtml(event.volunteerIds.map((id) => data.volunteers.find((volunteer) => volunteer.id === id)?.name).filter(Boolean).join(", ") || "Not recorded")}</p><div class="photos">${event.beforePhotos.map((photo) => image(photo, "Clean-up before photograph")).join("")}${event.afterPhotos.map((photo) => image(photo, "Clean-up after photograph")).join("")}</div></section>`).join("");
    const inspectionHistory = inspections.map((inspection) => `<section><h2>Day ${inspection.day} inspection · ${escapeHtml(dateTimeLabel(inspection.completedAt ?? inspection.dueAt))}</h2><p><strong>Status:</strong> ${escapeHtml(inspection.completedAt ? "Completed" : "Scheduled")} · <strong>Condition:</strong> ${escapeHtml(inspection.condition ?? "Not recorded")}</p><p>${escapeHtml(inspection.observations ?? "No observation recorded.")}</p><p><strong>Volunteer:</strong> ${escapeHtml(data.volunteers.find((volunteer) => volunteer.id === inspection.volunteerId)?.name ?? "Not recorded")}</p><div class="photos">${inspection.photos.map((photo) => image(photo, `Day ${inspection.day} inspection photograph`)).join("")}</div></section>`).join("");
    const html = `<!doctype html><html><head><meta charset="utf-8"><title>KangleiWatch evidence ${escapeHtml(selected.locationName)}</title><style>body{font:14px/1.55 Arial,sans-serif;color:#1c2a21;max-width:900px;margin:35px auto;padding:0 24px}header{border-bottom:3px solid #166534;padding-bottom:15px;margin-bottom:20px}h1{font-size:25px;margin:0;color:#166534}h2{font-size:17px;margin:16px 0 7px;color:#166534}section{border-bottom:1px solid #dfe6e0;padding:10px 0 15px;page-break-inside:avoid}.photos{display:flex;flex-wrap:wrap;gap:12px}figure{margin:5px 0}figcaption{font-size:11px;color:#58665e}.meta{color:#5f6b63;font-size:12px}.legal{background:#f2f6f2;border-left:3px solid #166534;padding:10px 14px;margin-top:18px;font-size:12px}@media print{body{margin:0 auto}}</style></head><body><header><h1>KangleiWatch · Site evidence packet</h1><p class="meta">Prepared ${escapeHtml(dateTimeLabel(new Date().toISOString()))} · Packet ${escapeHtml(packetId)}</p><p class="meta">Clean Today. Monitor Tomorrow.</p></header><section><h2>Location information</h2><p><strong>${escapeHtml(selected.locationName)}</strong></p><p>Coordinates: ${selected.lat.toFixed(6)}, ${selected.lng.toFixed(6)} · Current status: ${escapeHtml(prettyStatus(selected.status))}</p></section>${reportHistory}<section><h2>Verification record</h2>${verifyHistory || "<p>No verification record found.</p>"}</section>${cleanupHistory || "<section><h2>Clean-up history</h2><p>No clean-up recorded.</p></section>"}${inspectionHistory || "<section><h2>Follow-up inspections</h2><p>No inspection records found.</p></section>"}<section><h2>Re-dumping observation</h2>${lastRedump ? `<p>Recorded ${escapeHtml(dateTimeLabel(lastRedump.completedAt))} · ${escapeHtml(lastRedump.observations ?? "")}</p><div class="photos">${lastRedump.photos.map((photo) => image(photo, "Re-dumping evidence photograph")).join("")}</div>` : "<p>Site is flagged re-dumped; no matching inspection record was found in the stored history.</p>"}</section><p class="legal">This packet documents community observations for submission to the Imphal Municipal Corporation (IMC). KangleiWatch does not issue fines, identify suspected dumpers, or determine enforcement action. Any enforcement decision remains with the authorised municipal authority. Uploaded images should be reviewed for faces and number plates before public sharing.</p><script>window.addEventListener("load",()=>window.print())</script></body></html>`;
    const printWindow = window.open("", "_blank");
    if (!printWindow) { notify("Allow pop-ups to open the printable evidence packet."); return; }
    printWindow.opener = null;
    printWindow.document.open();
    printWindow.document.write(html);
    printWindow.document.close();
  };
  const generate = async () => {
    if (!selected) return;
    const packet: EvidencePacket = { id: createId("packet"), siteId: selected.id, generatedAt: new Date().toISOString(), isDemo: selected.isDemo };
    let pdf;
    try {
      pdf = await buildEvidencePdf(data, selected, packet);
    } catch (error) {
      notify(error instanceof Error ? `Could not build PDF: ${error.message}` : "Could not build the evidence PDF.");
      return;
    }
    if (persist((current) => ({ ...current, evidencePackets: [packet, ...current.evidencePackets], activityLogs: addActivity(current, "Evidence packet generated", `A dated packet was prepared for ${selected.locationName}.`) }))) {
      try {
        pdf.save(`kangleiwatch-evidence-${selected.id}.pdf`);
        notify("Evidence packet downloaded as PDF. Use “Print again” to open the print view.");
      } catch {
        notify("The packet record was saved, but the PDF download failed. Use “Print again” to print or save it.");
      }
    }
  };
  return <>
    <PageHeading section="evidence" />
    <Notice tone="warn">Evidence packets are prepared for submission to the Imphal Municipal Corporation (IMC). Volunteers have no enforcement authority; the application does not issue fines. Any enforcement action remains with the authorised municipal authority.</Notice>
    {!redumped.length ? <Panel title="Evidence queue"><Empty title="No re-dumped sites" message="When a monitoring inspection documents waste returning, its location and history will appear here." /></Panel> : <>
      <div className="map-grid" style={{ alignItems: "start" }}>
        <Panel title="Evidence queue" caption={`${redumped.length} location${redumped.length === 1 ? "" : "s"} flagged for follow-up`}>
          <div className="panel-body card-list">{redumped.map((site) => <button key={site.id} className="map-list-item" style={{ borderColor: selected?.id === site.id ? "#7eb58f" : undefined }} onClick={() => setSelectedId(site.id)}><strong>{site.locationName}<SampleTag sample={site.isDemo} /></strong><Pill value="REDUMPED" /><small style={{ display: "block", marginTop: 6 }}>{site.lat.toFixed(5)}, {site.lng.toFixed(5)} · Report {data.reports.find((item) => item.id === site.reportId)?.id ?? "—"}</small></button>)}</div>
        </Panel>
        {selected && <Panel title={<>{selected.locationName}<SampleTag sample={selected.isDemo} /></>} caption={`Original report ${report?.id ?? "unavailable"} · ${selected.lat.toFixed(5)}, ${selected.lng.toFixed(5)}`} action={<button className="button button-primary button-small" onClick={generate}><Download size={12} /> Download PDF</button>}>
          <div className="panel-body">
            <div className="timeline">
              <div className="timeline-item"><span className="timeline-dot" /><div><h4>Original report · {dateTimeLabel(report?.reportedAt)}</h4><p>{report?.description ?? "Original report details are unavailable."}<br />{report?.category ?? "Category not recorded"} · {report?.id ?? "No report reference"}</p><PhotoStrip photos={report?.photos ?? []} /></div></div>
              {verification.map((record) => <div className="timeline-item" key={record.id}><span className="timeline-dot" /><div><h4>Verification · {prettyStatus(record.decision)} · {dateTimeLabel(record.decidedAt)}</h4><p>{record.reviewer}: {record.reason}</p></div></div>)}
              {cleanups.map((event) => <div className="timeline-item" key={event.id}><span className="timeline-dot" /><div><h4>Clean-up · {dateTimeLabel(event.completedAt ?? event.scheduledAt)}</h4><p>{event.observations || "No observations recorded."}{event.wasteKg !== undefined ? ` · ${event.wasteKg} kg estimated` : ""}<br />Volunteers: {event.volunteerIds.map((id) => data.volunteers.find((volunteer) => volunteer.id === id)?.name).filter(Boolean).join(", ") || "Not recorded"}</p><PhotoStrip photos={[...event.beforePhotos, ...event.afterPhotos]} /></div></div>)}
              {inspections.map((inspection) => <div className="timeline-item" key={inspection.id}><span className="timeline-dot" style={{ borderColor: inspection.condition === "REDUMPED" ? "#dc3e36" : undefined, background: inspection.condition === "REDUMPED" ? "#fff0ef" : undefined }} /><div><h4>Day {inspection.day} inspection · {inspection.completedAt ? dateTimeLabel(inspection.completedAt) : `Due ${dateLabel(inspection.dueAt)}`}</h4><p>{inspection.condition ? `${prettyStatus(inspection.condition)} · ` : ""}{inspection.observations || "No observation recorded yet."}</p><PhotoStrip photos={inspection.photos} /></div></div>)}
            </div>
            <p className="footer-note">Packets generated: {data.evidencePackets.filter((packet) => packet.siteId === selected.id).length} · Reporter contact details are excluded from the printable packet.</p>
          </div>
        </Panel>}
      </div>
      <div style={{ marginTop: 14 }}><Panel title="Prepared packets" caption="Each packet is built from the current stored record history">
        <DataTable headers={["Packet reference", "Location", "Prepared", "Action"]}>{data.evidencePackets.length ? data.evidencePackets.map((packet) => <tr key={packet.id}><td>{shortId(packet.id)}<SampleTag sample={packet.isDemo} /></td><td>{data.sites.find((site) => site.id === packet.siteId)?.locationName ?? "Removed site"}</td><td>{dateTimeLabel(packet.generatedAt)}</td><td><button className="button button-secondary button-small" onClick={() => { const site = redumped.find((item) => item.id === packet.siteId); if (site) { setSelectedId(site.id); printPacket(packet.id, site); } else notify("This packet's site is no longer in the evidence queue."); }}><Printer size={11} /> Print again</button></td></tr>) : <tr><td colSpan={4}><Empty title="No packets generated" message="Choose a re-dumped location and generate a packet from its stored records." /></td></tr>}</DataTable>
      </Panel></div>
    </>}
    <p className="footer-note">Generate evidence packet downloads a PDF built from stored records. “Print again” opens a printable view for the selected site.</p>
  </>;
}

function VolunteersPage({ data, persist, notify }: { data: AppData; persist: (change: (current: AppData) => AppData) => boolean; notify: (message: string) => void }) {
  const [showForm, setShowForm] = useState(false);
  const [name, setName] = useState("");
  const [area, setArea] = useState("");
  const [skills, setSkills] = useState("");
  const [activityVolunteer, setActivityVolunteer] = useState<Volunteer | null>(null);
  const addVolunteer = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (name.trim().length < 2 || area.trim().length < 2) { notify("Enter a volunteer name and area."); return; }
    const volunteer: Volunteer = { id: createId("volunteer"), name: name.trim(), area: area.trim(), joinedAt: new Date().toISOString(), skills: skills.split(",").map((skill) => skill.trim()).filter(Boolean) };
    if (persist((current) => ({ ...current, volunteers: [volunteer, ...current.volunteers], activityLogs: addActivity(current, "Volunteer added", `${volunteer.name} joined the local demo directory.`) }))) {
      setName(""); setArea(""); setSkills(""); setShowForm(false); notify("Volunteer added to the local directory.");
    }
  };
  const assignedCleanups = (id: string) => data.cleanupEvents.filter((event) => event.volunteerIds.includes(id));
  const assignedInspections = (id: string) => data.inspections.filter((task) => task.volunteerId === id);
  const completedActivity = (id: string) => assignedCleanups(id).filter((event) => event.status === "COMPLETED").length + assignedInspections(id).filter((task) => Boolean(task.completedAt)).length;
  const selectedEvents = activityVolunteer ? assignedCleanups(activityVolunteer.id) : [];
  const selectedTasks = activityVolunteer ? assignedInspections(activityVolunteer.id) : [];
  return <>
    <PageHeading section="volunteers" action={<button className="button button-primary" onClick={() => setShowForm(true)}><Plus size={13} /> Add volunteer</button>} />
    <Notice>Contact details are intentionally excluded from the directory view. This demo has no authentication; do not enter sensitive personal information.</Notice>
    <div className="volunteer-grid">{data.volunteers.map((volunteer) => <article key={volunteer.id} className="volunteer-card">
      <div className="volunteer-card-top"><div className="volunteer-avatar">{volunteer.name.split(" ").map((word) => word[0]).slice(0, 2).join("")}</div><div><h3>{volunteer.name}<SampleTag sample={volunteer.isDemo} /></h3><p>{volunteer.area} · Joined {dateLabel(volunteer.joinedAt)}</p></div></div>
      <div className="skill-tags">{volunteer.skills.length ? volunteer.skills.map((skill) => <span className="skill-tag" key={skill}>{skill}</span>) : <span className="skill-tag">Community volunteer</span>}</div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 13, paddingTop: 10, borderTop: "1px solid #eef1ee" }}><span className="field-hint">{assignedCleanups(volunteer.id).length} drives · {assignedInspections(volunteer.id).length} inspections · {completedActivity(volunteer.id)} completed</span><button className="button button-secondary button-small" onClick={() => setActivityVolunteer(volunteer)}>Activity</button></div>
    </article>)}</div>
    <div style={{ marginTop: 15 }}><Panel title="Recent community activity" caption="Activity records linked to clean-up and monitoring work">
      <DataTable headers={["Volunteer", "Activity", "Date", "Outcome"]}>{data.volunteers.flatMap((volunteer) => [
        ...assignedCleanups(volunteer.id).map((event) => <tr key={`${volunteer.id}-${event.id}`}><td>{volunteer.name}</td><td>Clean-up · {data.sites.find((site) => site.id === event.siteId)?.locationName ?? "site"}</td><td>{dateLabel(event.completedAt ?? event.scheduledAt)}</td><td><Pill value={event.status} /></td></tr>),
        ...assignedInspections(volunteer.id).map((task) => <tr key={`${volunteer.id}-${task.id}`}><td>{volunteer.name}</td><td>Day {task.day} inspection · {data.sites.find((site) => site.id === task.siteId)?.locationName ?? "site"}</td><td>{dateLabel(task.completedAt ?? task.dueAt)}</td><td>{task.condition ? <Pill value={task.condition} /> : <Pill value="PLANNED" />}</td></tr>),
      ])}</DataTable>
    </Panel></div>
    {showForm && <Modal title="Add a volunteer" onClose={() => setShowForm(false)}><form onSubmit={addVolunteer}><div className="form-grid"><Field label="Display name" required full><input className="input" value={name} onChange={(event) => setName(event.target.value)} autoComplete="off" required maxLength={80} /></Field><Field label="Area" required full><input className="input" value={area} onChange={(event) => setArea(event.target.value)} placeholder="e.g. Imphal West" required maxLength={100} /></Field><Field label="Skills" full hint="Optional comma-separated skills."><input className="input" value={skills} onChange={(event) => setSkills(event.target.value)} placeholder="Photography, clean-up coordination" /></Field></div><div className="form-actions"><button className="button button-primary"><Check size={12} /> Add volunteer</button></div></form></Modal>}
    {activityVolunteer && <Modal title={`${activityVolunteer.name} · Activity`} onClose={() => setActivityVolunteer(null)}><div className="timeline">{[...selectedEvents.map((event) => ({ title: `Clean-up · ${data.sites.find((site) => site.id === event.siteId)?.locationName ?? "site"}`, time: event.completedAt ?? event.scheduledAt, detail: `${prettyStatus(event.status)}${event.wasteKg !== undefined ? ` · ${event.wasteKg} kg recorded` : ""}` })), ...selectedTasks.map((task) => ({ title: `Day ${task.day} inspection · ${data.sites.find((site) => site.id === task.siteId)?.locationName ?? "site"}`, time: task.completedAt ?? task.dueAt, detail: task.condition ? `${prettyStatus(task.condition)} · ${task.observations ?? ""}` : "Scheduled inspection" }))].sort((a, b) => b.time.localeCompare(a.time)).map((item, index) => <div className="timeline-item" key={`${item.title}-${index}`}><span className="timeline-dot" /><div><h4>{item.title}</h4><p>{item.detail}</p><time>{dateTimeLabel(item.time)}</time></div></div>)}</div>{!selectedEvents.length && !selectedTasks.length && <Empty title="No assigned activities" message="This volunteer has no clean-up or inspection assignments yet." />}</Modal>}
  </>;
}

function WhatsAppPage({ persist, notify }: { persist: (change: (current: AppData) => AppData) => boolean; notify: (message: string) => void }) {
  const [step, setStep] = useState(0);
  const [locationName, setLocationName] = useState("");
  const [photo, setPhoto] = useState<string[]>([]);
  const [reference, setReference] = useState("");
  const steps = [
    { from: "bot", text: "Hello! I can help you submit a dumping location report. This is a prototype simulation." },
    { from: "bot", text: "Where is the dumping location? Please share a nearby landmark." },
    { from: "bot", text: "Thanks. Please attach a photograph of the location. Avoid sharing identifiable people or number plates." },
    { from: "bot", text: "Photo received. I will submit the report to the volunteer verification queue." },
  ];
  const addSimulationReport = () => {
    if (!locationName.trim()) { notify("Enter a location for the simulation."); return; }
    if (!photo.length) { notify("Add a sample photograph before submitting this simulation."); return; }
    const reportId = `KW-${new Date().getFullYear()}-${createId("report").slice(-8).toUpperCase()}`;
    const report: Report = { id: reportId, locationName: locationName.trim(), description: "Submitted through the WhatsApp prototype simulation.", category: "Mixed waste", photos: photo, lat: 24.81, lng: 93.935, reportedAt: new Date().toISOString(), status: "PENDING_VERIFICATION", verificationHistory: [], isDemo: true };
    if (persist((current) => ({ ...current, reports: [report, ...current.reports], sites: [{ id: createId("site"), reportId, locationName: report.locationName, lat: report.lat, lng: report.lng, status: "REPORTED", createdAt: report.reportedAt, isDemo: true }, ...current.sites], activityLogs: addActivity(current, "WhatsApp prototype report", `${reportId} entered the local volunteer verification queue.`) }))) {
      setReference(reportId); setStep(4); notify("Prototype report created in the local verification queue.");
    }
  };
  const changePhoto = async (event: ChangeEvent<HTMLInputElement>) => {
    try { setPhoto(await imageData(event.target.files, 1)); }
    catch (error) { notify(error instanceof Error ? error.message : "Could not load photograph."); }
    event.target.value = "";
  };
  return <>
    <PageHeading section="whatsapp" />
    <Notice tone="warn"><strong>Prototype simulation only.</strong> No WhatsApp Business API, phone number, messaging service, or live bot is connected. Submitting below creates a local demo report.</Notice>
    <div style={{ maxWidth: 660, margin: "0 auto" }}><Panel title="Chat-based reporting preview" caption="Simulated conversation · Not connected to WhatsApp">
      <div style={{ padding: 18, background: "#f5f8f5", minHeight: 295 }}>
        <div style={{ borderRadius: 9, background: "#155e3b", color: "white", padding: "10px 12px", margin: "-18px -18px 16px", display: "flex", justifyContent: "space-between", fontSize: 10 }}><span><MessageCircle size={13} style={{ verticalAlign: "middle", marginRight: 7 }} />KangleiWatch reporting prototype</span><span>DEMO</span></div>
        {step === 0 && <div className="list-row" style={{ maxWidth: "85%" }}><div className="list-row-main"><p className="list-row-title">KangleiWatch bot</p><p className="list-row-meta">{steps[0].text}</p></div></div>}
        {step > 0 && <div className="card-list">{steps.slice(0, Math.min(step + 1, 4)).map((message, index) => <div key={index} className="list-row" style={{ maxWidth: "85%", alignSelf: "flex-start", background: "#fff" }}><div className="list-row-main"><p className="list-row-title">{message.from === "bot" ? "KangleiWatch bot" : "You"}</p><p className="list-row-meta">{message.text}</p></div></div>)}{step >= 2 && locationName && <div className="list-row" style={{ maxWidth: "75%", alignSelf: "flex-end", background: "#eaf5ee" }}><div className="list-row-main"><p className="list-row-title">You</p><p className="list-row-meta">{locationName}</p></div></div>}{step >= 3 && photo.length > 0 && <div className="list-row" style={{ maxWidth: "75%", alignSelf: "flex-end", background: "#eaf5ee" }}><div className="list-row-main"><p className="list-row-title">You · Photograph attached</p><PhotoStrip photos={photo} /></div></div>}</div>}
        {step === 0 && <button className="button button-primary" style={{ marginTop: 14 }} onClick={() => setStep(1)}>Start a report <ArrowRight size={13} /></button>}
        {step === 1 && <div className="form-actions"><input className="input" aria-label="Prototype location" placeholder="Nearby landmark" value={locationName} onChange={(event) => setLocationName(event.target.value)} /><button className="button button-primary" disabled={locationName.trim().length < 3} onClick={() => setStep(2)}>Send location</button></div>}
        {step === 2 && <div className="form-actions"><input className="input" aria-label="Prototype photograph" type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => void changePhoto(event)} /><button className="button button-primary" disabled={!photo.length} onClick={() => setStep(3)}>Send photograph</button></div>}
        {step === 3 && <div className="form-actions"><button className="button button-primary" onClick={addSimulationReport}><Check size={12} /> Confirm & submit simulation</button></div>}
        {step === 4 && <div className="notice notice-info" style={{ marginTop: 14 }}><CheckCircle2 size={15} /><div>Report received. Reference <b>{reference}</b> · Pending volunteer verification. <Link href="/verification" style={{ textDecoration: "underline" }}>Open queue</Link></div></div>}
      </div>
    </Panel>
    <Panel title="Integration boundary" caption="Future official channel, not active in this MVP" ><div className="panel-body"><p className="subheading" style={{ margin: 0 }}>A future WhatsApp Business integration should be implemented as a server-side adapter for webhook verification, message delivery, media retrieval, consent, and retry handling. Credentials and business tokens must never be embedded in the browser. The current simulation submits only to this browser&apos;s local workspace.</p></div></Panel>
    </div>
  </>;
}

function SatellitePage() {
  return <>
    <PageHeading section="satellite" />
    <Notice tone="warn">Planned integration only. This interface contains no live Sentinel-2 imagery, detections, or satellite-derived site condition.</Notice>
    <div className="dashboard-grid" style={{ alignItems: "start" }}>
      <Panel title="Sentinel-2 monitoring readiness" caption="Free satellite imagery is a future integration source">
        <div className="panel-body"><div className="satellite-illustration"><span><Satellite size={31} /><br /><b style={{ display: "block", marginTop: 7, fontSize: 12 }}>Sample monitoring view</b><small style={{ fontSize: 9 }}>No live imagery or observations loaded</small></span></div><div className="form-grid"><div className="queue-card"><b>Approx. five-day revisit</b><br />Sentinel-2 satellites provide frequent repeat coverage; cloud cover and acquisition availability affect usable observations.</div><div className="queue-card"><b>Best suited to larger sites</b><br />Potentially useful for larger dumping locations, expanding sites, and riverbank change monitoring.</div></div></div>
      </Panel>
      <Panel title="Practical limits" caption="Satellite data complements field work; it does not replace it"><div className="panel-body"><div className="timeline">
        <div className="timeline-item"><span className="timeline-dot" /><div><h4>Small roadside piles</h4><p>Often too small or visually mixed to reliably distinguish from surrounding surfaces at satellite resolution.</p></div></div>
        <div className="timeline-item"><span className="timeline-dot" /><div><h4>Clouds and revisit timing</h4><p>Cloud cover, image availability, and processing delay mean a nominal five-day revisit does not guarantee a clear usable observation every five days.</p></div></div>
        <div className="timeline-item"><span className="timeline-dot" /><div><h4>Field photographs remain primary</h4><p>Volunteer phone photographs and dated observations are the main evidence for small locations and day 7 / 14 / 30 checks.</p></div></div>
        <div className="timeline-item"><span className="timeline-dot" /><div><h4>Integration boundary</h4><p>Future satellite data should be linked to coordinates and acquisition dates, labelled as source imagery, and reviewed by people before any site status changes.</p></div></div>
      </div></div></Panel>
    </div>
    <div style={{ marginTop: 14 }}><Panel title="Sample information" caption="Explicitly illustrative; no live observation shown"><DataTable headers={["Layer", "Source", "Current state", "Planned use"]}><tr><td>Optical imagery</td><td>Sentinel-2 (planned)</td><td><Pill value="PLANNED" /></td><td>Context for larger sites and riverbanks</td></tr><tr><td>Small-site evidence</td><td>Volunteer phone photographs</td><td><Pill value="MONITORING" /></td><td>Primary source for local inspection records</td></tr></DataTable></Panel></div>
  </>;
}
