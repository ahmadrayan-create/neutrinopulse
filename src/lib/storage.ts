import { DEFAULT_QNX_PRESETS } from '../data/presets';
import type { QnxSystemPreset } from '../types/qnx';

const STORAGE_KEY_PRESETS = 'neutrinopulse_presets_v1';
const STORAGE_KEY_ACTIVE_ID = 'neutrinopulse_active_preset_id_v1';

export function loadStoredPresets(): QnxSystemPreset[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY_PRESETS);
    if (!raw) return DEFAULT_QNX_PRESETS;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) {
      return parsed;
    }
    return DEFAULT_QNX_PRESETS;
  } catch {
    return DEFAULT_QNX_PRESETS;
  }
}

export function saveStoredPresets(presets: QnxSystemPreset[]): void {
  try {
    window.localStorage.setItem(STORAGE_KEY_PRESETS, JSON.stringify(presets));
  } catch {
    // Ignore quota errors
  }
}

export function loadActivePresetId(presets: QnxSystemPreset[]): string {
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY_ACTIVE_ID);
    if (stored && presets.some((p) => p.id === stored)) {
      return stored;
    }
  } catch {
    // Ignore storage read errors
  }
  return presets[0]?.id ?? DEFAULT_QNX_PRESETS[0].id;
}

export function saveActivePresetId(id: string): void {
  try {
    window.localStorage.setItem(STORAGE_KEY_ACTIVE_ID, id);
  } catch {
    // Ignore storage write errors
  }
}

export function resetStoredPresets(): QnxSystemPreset[] {
  try {
    window.localStorage.removeItem(STORAGE_KEY_PRESETS);
    window.localStorage.removeItem(STORAGE_KEY_ACTIVE_ID);
  } catch {
    // Ignore storage remove errors
  }
  return DEFAULT_QNX_PRESETS.map((p) => JSON.parse(JSON.stringify(p)));
}
