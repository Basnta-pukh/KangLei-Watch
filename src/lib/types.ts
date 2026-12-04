export type ReportStatus = "PENDING_VERIFICATION" | "VERIFIED" | "REJECTED" | "MORE_INFO";
export type SiteStatus = "REPORTED" | "PENDING_VERIFICATION" | "VERIFIED" | "CLEANED" | "MONITORING" | "REDUMPED" | "REJECTED";
export type WasteCategory = "Plastic waste" | "Household waste" | "Construction waste" | "Mixed waste" | "Other";
export type InspectionCondition = "CLEAN" | "REDUMPED";

export interface VerificationRecord {
  id: string;
  reviewer: string;
  decidedAt: string;
  decision: "APPROVED" | "REJECTED" | "MORE_INFO";
  reason: string;
}

export interface Report {
  id: string;
  siteId?: string;
  locationName: string;
  description: string;
  category: WasteCategory;
  photos: string[];
  lat: number;
  lng: number;
  reportedAt: string;
  reporterName?: string;
  reporterContact?: string;
  status: ReportStatus;
  verificationHistory: VerificationRecord[];
  isDemo?: boolean;
}

export interface Site {
  id: string;
  reportId: string;
  locationName: string;
  lat: number;
  lng: number;
  status: SiteStatus;
  createdAt: string;
  isDemo?: boolean;
}

export interface Volunteer {
  id: string;
  name: string;
  area: string;
  joinedAt: string;
  contact?: string;
  skills: string[];
  isDemo?: boolean;
}

export interface CleanupEvent {
  id: string;
  siteId: string;
  scheduledAt: string;
  completedAt?: string;
  volunteerIds: string[];
  observations: string;
  wasteKg?: number;
  beforePhotos: string[];
  afterPhotos: string[];
  status: "PLANNED" | "COMPLETED";
  isDemo?: boolean;
}

export interface InspectionTask {
  id: string;
  siteId: string;
  cleanupEventId: string;
  day: 7 | 14 | 30;
  dueAt: string;
  completedAt?: string;
  condition?: InspectionCondition;
  observations?: string;
  photos: string[];
  volunteerId?: string;
  isDemo?: boolean;
}

export interface EvidencePacket {
  id: string;
  siteId: string;
  generatedAt: string;
  isDemo?: boolean;
}

export interface ActivityLog {
  id: string;
  action: string;
  details: string;
  createdAt: string;
  isDemo?: boolean;
}

export interface AppData {
  reports: Report[];
  sites: Site[];
  volunteers: Volunteer[];
  cleanupEvents: CleanupEvent[];
  inspections: InspectionTask[];
  evidencePackets: EvidencePacket[];
  activityLogs: ActivityLog[];
}
