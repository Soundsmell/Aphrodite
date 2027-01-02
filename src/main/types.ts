import type {
  BrowserSnapshot,
  OverlayMode,
  PendingAutofillPopup,
  SnapshotAudience
} from '@shared/types/settings';
import type { BlockerService } from './adblock/BlockerService';
import type { DownloadManager } from './downloads/DownloadManager';
import type { ExtensionManager } from './extensions/ExtensionManager';
import type { WebDeviceBridge } from './hardware/WebDeviceBridge';
import type { PasswordVault } from './security/PasswordVault';
import type { SiteDataManager } from './privacy/SiteDataManager';
import type { SitePermissionManager } from './privacy/SitePermissionManager';
import type { LocalStateStore } from './storage/LocalStateStore';
import type { TabManager } from './tabs/TabManager';
import type { UpdateService } from './updater/UpdateService';
import type { ViewCoordinator } from './window/ViewCoordinator';
import type { WindowManager } from './window/WindowManager';

export interface PendingAutofillTarget extends PendingAutofillPopup {
  targetWcId: number;
}

export interface BrowserInstance {
  id: number;
  sessionTag: string;
  isIncognito: boolean;
  browserSession: Electron.Session;
  windowManager: WindowManager;
  viewCoordinator: ViewCoordinator;
  tabManager: TabManager;
  overlayMode: OverlayMode;
  commandSeed: string | null;
  pendingAutofill: PendingAutofillTarget | null;
}

export interface AppCoordinatorContext {
  instances: Map<number, BrowserInstance>;
  stateStore: LocalStateStore;
  blockerService: BlockerService;
  webDeviceBridge: WebDeviceBridge;
  extensionManager: ExtensionManager;
  passwordVault: PasswordVault;
  siteDataManager: SiteDataManager;
  sitePermissionManager: SitePermissionManager;
  downloadManager: DownloadManager;
  updateService: UpdateService;
  getAllTabUrls: (wcId: number) => string | undefined;
  isAnyUiWebContents: (wcId: number) => boolean;
  resolveInstanceByWebviewWc: (wcId: number) => BrowserInstance | null;
  buildSnapshot: (inst: BrowserInstance, audience?: SnapshotAudience) => BrowserSnapshot;
  broadcastToInstance: (inst: BrowserInstance) => void;
  broadcastAllInstances: () => void;
  syncAllWindowsAppearance: () => void;
  applyAcceptLanguage: () => void;
  setOverlayMode: (inst: BrowserInstance, next: OverlayMode) => void;
  cycleSidebarMode: (inst: BrowserInstance) => void;
  createBrowserInstance: (isIncognito: boolean) => Promise<BrowserInstance>;
}
