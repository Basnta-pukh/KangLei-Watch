import { AppData } from "./types";

const now = new Date();
const ago = (days: number, hour = 9) => {
  const date = new Date(now);
  date.setDate(date.getDate() - days);
  date.setHours(hour, 0, 0, 0);
  return date.toISOString();
};
const ahead = (days: number, hour = 9) => {
  const date = new Date(now);
  date.setDate(date.getDate() + days);
  date.setHours(hour, 0, 0, 0);
  return date.toISOString();
};

const reportIds = {
  cheirap: "KW-2026-0418",
  wahengbam: "KW-2026-0419",
  market: "KW-2026-0420",
};
const siteIds = { cheirap: "site-cheirap", wahengbam: "site-wahengbam", market: "site-market" };
const cleanupIds = { cheirap: "cleanup-cheirap", wahengbam: "cleanup-wahengbam" };
const eventAt = ago(37);

export const seedData: AppData = {
  reports: [
    {
      id: reportIds.cheirap, siteId: siteIds.cheirap, locationName: "Cheirap Court underpass",
      description: "Mixed household waste has returned near the eastern entrance.", category: "Mixed waste",
      photos: [], lat: 24.8092, lng: 93.9368, reportedAt: ago(51), reporterName: "Demo resident",
      status: "VERIFIED", verificationHistory: [{ id: "ver-cheirap", reviewer: "N. Singh", decidedAt: ago(50), decision: "APPROVED", reason: "Location and photograph confirmed by volunteer." }], isDemo: true,
    },
    {
      id: reportIds.wahengbam, siteId: siteIds.wahengbam, locationName: "Wahengbam Leikai parking space",
      description: "Plastic packaging and household refuse beside the parking area.", category: "Plastic waste",
      photos: [], lat: 24.8126, lng: 93.9287, reportedAt: ago(23), reporterName: "Demo resident",
      status: "VERIFIED", verificationHistory: [{ id: "ver-wahengbam", reviewer: "R. Devi", decidedAt: ago(22), decision: "APPROVED", reason: "Site reviewed and confirmed." }], isDemo: true,
    },
    {
      id: reportIds.market, siteId: siteIds.market, locationName: "Roadside near Khwairamband market",
      description: "Fresh mixed waste reported at the roadside. Please verify this location.", category: "Household waste",
      photos: [], lat: 24.8107, lng: 93.9394, reportedAt: ago(1), reporterName: "Demo resident",
      status: "PENDING_VERIFICATION", verificationHistory: [], isDemo: true,
    },
  ],
  sites: [
    { id: siteIds.cheirap, reportId: reportIds.cheirap, locationName: "Cheirap Court underpass", lat: 24.8092, lng: 93.9368, status: "REDUMPED", createdAt: ago(51), isDemo: true },
    { id: siteIds.wahengbam, reportId: reportIds.wahengbam, locationName: "Wahengbam Leikai parking space", lat: 24.8126, lng: 93.9287, status: "MONITORING", createdAt: ago(23), isDemo: true },
    { id: siteIds.market, reportId: reportIds.market, locationName: "Roadside near Khwairamband market", lat: 24.8107, lng: 93.9394, status: "PENDING_VERIFICATION", createdAt: ago(1), isDemo: true },
  ],
  volunteers: [
    { id: "vol-n-singh", name: "N. Singh", area: "Imphal West", joinedAt: ago(120), skills: ["Site verification", "Photography"], isDemo: true },
    { id: "vol-r-devi", name: "R. Devi", area: "Imphal East", joinedAt: ago(85), skills: ["Clean-up coordination", "Monitoring"], isDemo: true },
    { id: "vol-t-kumar", name: "T. Kumar", area: "Imphal West", joinedAt: ago(60), skills: ["Waste sorting", "Photography"], isDemo: true },
    { id: "vol-l-meitei", name: "L. Meitei", area: "Imphal", joinedAt: ago(39), skills: ["Community outreach"], isDemo: true },
  ],
  cleanupEvents: [
    {
      id: cleanupIds.cheirap, siteId: siteIds.cheirap, scheduledAt: ago(37), completedAt: eventAt,
      volunteerIds: ["vol-n-singh", "vol-r-devi"], observations: "Cleared mixed waste and documented the roadside edge.",
      wasteKg: 86, beforePhotos: [], afterPhotos: [], status: "COMPLETED", isDemo: true,
    },
    {
      id: cleanupIds.wahengbam, siteId: siteIds.wahengbam, scheduledAt: ago(9),
      volunteerIds: ["vol-r-devi", "vol-t-kumar"], observations: "Scheduled community clean-up.", beforePhotos: [], afterPhotos: [], status: "PLANNED", isDemo: true,
    },
  ],
  inspections: [
    { id: "insp-cheirap-7", siteId: siteIds.cheirap, cleanupEventId: cleanupIds.cheirap, day: 7, dueAt: ago(30), completedAt: ago(30), condition: "CLEAN", observations: "Area remains clear; no fresh dumping observed.", photos: [], volunteerId: "vol-r-devi", isDemo: true },
    { id: "insp-cheirap-14", siteId: siteIds.cheirap, cleanupEventId: cleanupIds.cheirap, day: 14, dueAt: ago(23), completedAt: ago(23), condition: "CLEAN", observations: "Follow-up completed; site remains clean.", photos: [], volunteerId: "vol-n-singh", isDemo: true },
    { id: "insp-cheirap-30", siteId: siteIds.cheirap, cleanupEventId: cleanupIds.cheirap, day: 30, dueAt: ago(7), completedAt: ago(7), condition: "REDUMPED", observations: "Mixed waste has returned at the eastern entrance.", photos: [], volunteerId: "vol-r-devi", isDemo: true },
    { id: "insp-wahengbam-7", siteId: siteIds.wahengbam, cleanupEventId: cleanupIds.wahengbam, day: 7, dueAt: ahead(-2), photos: [], isDemo: true },
    { id: "insp-wahengbam-14", siteId: siteIds.wahengbam, cleanupEventId: cleanupIds.wahengbam, day: 14, dueAt: ahead(5), photos: [], isDemo: true },
    { id: "insp-wahengbam-30", siteId: siteIds.wahengbam, cleanupEventId: cleanupIds.wahengbam, day: 30, dueAt: ahead(21), photos: [], isDemo: true },
  ],
  evidencePackets: [{ id: "packet-demo-cheirap", siteId: siteIds.cheirap, generatedAt: ago(6), isDemo: true }],
  activityLogs: [
    { id: "log-demo-1", action: "Site re-dumped", details: "Cheirap Court underpass flagged at Day 30 inspection.", createdAt: ago(7), isDemo: true },
    { id: "log-demo-2", action: "Clean-up completed", details: "86 kg collected at Cheirap Court underpass.", createdAt: eventAt, isDemo: true },
    { id: "log-demo-3", action: "Report verified", details: "Wahengbam Leikai parking space approved.", createdAt: ago(22), isDemo: true },
  ],
};

export const createId = (prefix: string) =>
  `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
