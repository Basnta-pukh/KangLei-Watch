import { AppData } from "./types";
import { seedData } from "./seed";

const STORAGE_KEY = "kangleiwatch.records.v1";

export function loadData(): AppData {
  if (typeof window === "undefined") return seedData;
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    return saved ? (JSON.parse(saved) as AppData) : seedData;
  } catch {
    return seedData;
  }
}

export function saveData(data: AppData) {
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
}

export function resetData() {
  window.localStorage.removeItem(STORAGE_KEY);
  return seedData;
}
