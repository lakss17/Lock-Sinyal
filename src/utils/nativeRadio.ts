import type { NativeRadioSnapshot } from './nativeParser';

interface RadioMonitorNativePlugin {
  checkRadioPermissions(): Promise<{ granted: boolean }>;
  requestRadioPermissions(): Promise<{ granted: boolean }>;
  getRadioSnapshot(options: {
    simSlot: number;
    includeRootDumpsys?: boolean;
  }): Promise<NativeRadioSnapshot>;
  openHiddenMenu(options: {
    target: 'radioInfo' | 'samsungBand' | 'mtkBand';
  }): Promise<{ opened: string; component?: string; code?: string }>;
  checkRootAccess(): Promise<{ hasRoot: boolean; output: string }>;
  executeRootCommand(options: {
    command: string;
  }): Promise<{ success: boolean; exitCode: number; output: string }>;
}

interface CapacitorWindow extends Window {
  Capacitor?: {
    isNativePlatform?: () => boolean;
    Plugins?: {
      RadioMonitor?: RadioMonitorNativePlugin;
    };
  };
}

export function getNativeRadioPlugin(): RadioMonitorNativePlugin | null {
  if (typeof window === 'undefined') return null;
  const cap = (window as CapacitorWindow).Capacitor;
  if (!cap?.isNativePlatform?.()) return null;
  return cap.Plugins?.RadioMonitor ?? null;
}

export function isRunningInsideAndroidApk(): boolean {
  return getNativeRadioPlugin() !== null;
}
