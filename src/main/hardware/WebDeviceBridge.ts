import { randomUUID } from 'node:crypto';
import { session, webContents, type HIDDevice, type SerialPort, type USBDevice } from 'electron';
import type {
  DeviceCandidate,
  DeviceKind,
  DevicePermissionRecord,
  PendingDeviceSelection
} from '@shared/types/settings';
import type { LocalStateStore } from '../storage/LocalStateStore';

interface PendingPickerState {
  requestId: string;
  deviceType: DeviceKind;
  origin: string;
  targetWcId?: number;
  ownerInstanceId: number | null;
  session: Electron.Session;
  isIncognito: boolean;
  candidates: Map<string, DeviceCandidate>;
  rawDevices: Map<string, HIDDevice | USBDevice | SerialPort>;
  resolveCallback: (chosenId?: string | null) => void;
}

function normalizeOrigin(rawUrl: string | undefined): string {
  if (!rawUrl) return 'unknown';
  try {
    return new URL(rawUrl).origin;
  } catch {
    return rawUrl;
  }
}

function hidToCandidate(d: HIDDevice): DeviceCandidate {
  return {
    id: d.deviceId,
    name: d.name || `HID 장치 (${d.vendorId.toString(16)}:${d.productId.toString(16)})`,
    vendorId: d.vendorId,
    productId: d.productId,
    serialNumber: d.serialNumber || undefined
  };
}

function usbToCandidate(d: USBDevice): DeviceCandidate {
  return {
    id: d.deviceId,
    name: d.productName || `USB 장치 (${d.vendorId.toString(16)}:${d.productId.toString(16)})`,
    vendorId: d.vendorId,
    productId: d.productId,
    serialNumber: d.serialNumber || undefined
  };
}

function serialToCandidate(p: SerialPort): DeviceCandidate {
  const vid = p.vendorId ? parseInt(p.vendorId, 16) : undefined;
  const pid = p.productId ? parseInt(p.productId, 16) : undefined;
  return {
    id: p.portId,
    name: p.displayName || p.portName || `시리얼 포트 (${p.portId})`,
    vendorId: Number.isFinite(vid) ? vid : undefined,
    productId: Number.isFinite(pid) ? pid : undefined,
    serialNumber: p.serialNumber || undefined
  };
}

export class WebDeviceBridge {
  private readonly attachedSessions = new WeakSet<Electron.Session>();
  private readonly incognitoGrants = new Map<Electron.Session, DevicePermissionRecord[]>();
  private pending: PendingPickerState | null = null;
  private readonly sessionCleanups = new Map<Electron.Session, (() => void)[]>();

  constructor(
    private readonly stateStore: LocalStateStore,
    private readonly onOpenDevicePicker: (targetWcId?: number) => number | null,
    private readonly onCloseOverlay: (ownerInstanceId: number) => void,
    private readonly onStateChange: () => void
  ) {}

  hasOriginGrant(rawUrl: string, ses: Electron.Session): boolean {
    const origin = normalizeOrigin(rawUrl);
    if (!origin || origin === 'unknown') return false;
    const records =
      ses === session.defaultSession
        ? this.stateStore.getDevicePermissions()
        : this.incognitoGrants.get(ses) ?? [];
    return records.some((rec) => rec.origin === origin);
  }

  detachFromSession(ses: Electron.Session): void {
    if (this.pending?.session === ses) this.cancelPending(false);
    for (const fn of this.sessionCleanups.get(ses) ?? []) {
      try {
        fn();
      } catch {
        // Ignore session teardown races
      }
    }
    this.sessionCleanups.delete(ses);
    this.attachedSessions.delete(ses);
    this.incognitoGrants.delete(ses);
  }

  dispose(): void {
    this.cancelPending(false);
    this.incognitoGrants.clear();
    for (const ses of Array.from(this.sessionCleanups.keys())) {
      this.detachFromSession(ses);
    }
  }

  initialize(): void {
    this.attachToSession(session.defaultSession, false);
  }

  attachToSession(ses: Electron.Session, isIncognito = false): void {
    if (this.attachedSessions.has(ses)) return;
    this.attachedSessions.add(ses);

    // Allow VIA / Vial / QMK / Wootility custom HID/vendor USB interfaces
    ses.setUSBProtectedClassesHandler(() => []);

    ses.setDevicePermissionHandler((details) => {
      const origin = normalizeOrigin(details.origin);
      const records = isIncognito
        ? this.incognitoGrants.get(ses) ?? []
        : this.stateStore.getDevicePermissions();

      return records.some((rec) => {
        if (rec.origin !== origin || rec.deviceType !== details.deviceType) return false;
        if (details.deviceType === 'hid') {
          const d = details.device as HIDDevice;
          return (
            rec.vendorId === d.vendorId &&
            rec.productId === d.productId &&
            (!rec.serialNumber || rec.serialNumber === d.serialNumber)
          );
        }
        if (details.deviceType === 'usb') {
          const d = details.device as USBDevice;
          return (
            rec.vendorId === d.vendorId &&
            rec.productId === d.productId &&
            (!rec.serialNumber || rec.serialNumber === d.serialNumber)
          );
        }
        const p = details.device as SerialPort;
        if (rec.deviceInstanceId || p.deviceInstanceId) {
          return Boolean(
            rec.deviceInstanceId &&
              p.deviceInstanceId &&
              rec.deviceInstanceId === p.deviceInstanceId
          );
        }
        const vid = p.vendorId ? parseInt(p.vendorId, 16) : undefined;
        const pid = p.productId ? parseInt(p.productId, 16) : undefined;
        return Boolean(
          rec.serialNumber &&
            p.serialNumber &&
            rec.serialNumber === p.serialNumber &&
            rec.vendorId !== undefined &&
            rec.vendorId === vid &&
            rec.productId !== undefined &&
            rec.productId === pid
        );
      });
    });

    const onSelectHid = (
      event: Electron.Event,
      details: Electron.SelectHidDeviceDetails,
      callback: (deviceId?: string | null) => void
    ) => {
      event.preventDefault();
      const targetWc = details.frame ? webContents.fromFrame(details.frame) : undefined;
      const targetWcId = targetWc?.id;
      this.startPicker(
        'hid',
        normalizeOrigin(details.frame?.url || targetWc?.getURL()),
        targetWcId,
        ses,
        isIncognito,
        details.deviceList,
        hidToCandidate,
        (id) => callback(id || undefined)
      );
    };
    const onHidAdded = (_event: Electron.Event, details: Electron.HidDeviceAddedDetails) => {
      const ownerWcId = details.frame ? webContents.fromFrame(details.frame)?.id : undefined;
      if (
        this.pending?.session === ses &&
        this.pending?.deviceType === 'hid' &&
        this.pending.targetWcId === ownerWcId &&
        details.device
      ) {
        const cand = hidToCandidate(details.device);
        this.pending.candidates.set(cand.id, cand);
        this.pending.rawDevices.set(cand.id, details.device);
        this.onStateChange();
      }
    };
    const onHidRemoved = (_event: Electron.Event, details: Electron.HidDeviceRemovedDetails) => {
      const ownerWcId = details.frame ? webContents.fromFrame(details.frame)?.id : undefined;
      if (
        this.pending?.session === ses &&
        this.pending?.deviceType === 'hid' &&
        this.pending.targetWcId === ownerWcId &&
        details.device
      ) {
        this.pending.candidates.delete(details.device.deviceId);
        this.pending.rawDevices.delete(details.device.deviceId);
        this.onStateChange();
      }
    };

    const onSelectUsb = (
      event: Electron.Event,
      details: Electron.SelectUsbDeviceDetails,
      callback: (deviceId?: string) => void
    ) => {
      event.preventDefault();
      const targetWc = details.frame ? webContents.fromFrame(details.frame) : undefined;
      const targetWcId = targetWc?.id;
      this.startPicker(
        'usb',
        normalizeOrigin(details.frame?.url || targetWc?.getURL()),
        targetWcId,
        ses,
        isIncognito,
        details.deviceList,
        usbToCandidate,
        (id) => callback(id || undefined)
      );
    };
    const onUsbAdded = (
      _event: Electron.Event,
      device: USBDevice,
      owner: Electron.WebContents
    ) => {
      if (
        this.pending?.session === ses &&
        this.pending?.deviceType === 'usb' &&
        this.pending.targetWcId === owner.id &&
        device
      ) {
        const cand = usbToCandidate(device);
        this.pending.candidates.set(cand.id, cand);
        this.pending.rawDevices.set(cand.id, device);
        this.onStateChange();
      }
    };
    const onUsbRemoved = (
      _event: Electron.Event,
      device: USBDevice,
      owner: Electron.WebContents
    ) => {
      if (
        this.pending?.session === ses &&
        this.pending?.deviceType === 'usb' &&
        this.pending.targetWcId === owner.id &&
        device
      ) {
        this.pending.candidates.delete(device.deviceId);
        this.pending.rawDevices.delete(device.deviceId);
        this.onStateChange();
      }
    };

    const onSelectSerial = (
      event: Electron.Event,
      portList: SerialPort[],
      wc: Electron.WebContents,
      callback: (portId: string) => void
    ) => {
      event.preventDefault();
      const origin = normalizeOrigin(wc?.getURL());
      this.startPicker(
        'serial',
        origin,
        wc?.id,
        ses,
        isIncognito,
        portList,
        serialToCandidate,
        (id) => callback(id || '')
      );
    };
    const onSerialAdded = (
      _event: Electron.Event,
      port: SerialPort,
      owner: Electron.WebContents
    ) => {
      if (
        this.pending?.session === ses &&
        this.pending?.deviceType === 'serial' &&
        this.pending.targetWcId === owner.id &&
        port
      ) {
        const cand = serialToCandidate(port);
        this.pending.candidates.set(cand.id, cand);
        this.pending.rawDevices.set(cand.id, port);
        this.onStateChange();
      }
    };
    const onSerialRemoved = (
      _event: Electron.Event,
      port: SerialPort,
      owner: Electron.WebContents
    ) => {
      if (
        this.pending?.session === ses &&
        this.pending?.deviceType === 'serial' &&
        this.pending.targetWcId === owner.id &&
        port
      ) {
        this.pending.candidates.delete(port.portId);
        this.pending.rawDevices.delete(port.portId);
        this.onStateChange();
      }
    };

    ses.on('select-hid-device', onSelectHid);
    ses.on('hid-device-added', onHidAdded);
    ses.on('hid-device-removed', onHidRemoved);
    ses.on('select-usb-device', onSelectUsb);
    ses.on('usb-device-added', onUsbAdded);
    ses.on('usb-device-removed', onUsbRemoved);
    ses.on('select-serial-port', onSelectSerial);
    ses.on('serial-port-added', onSerialAdded);
    ses.on('serial-port-removed', onSerialRemoved);

    this.sessionCleanups.set(ses, [
      () => ses.off('select-hid-device', onSelectHid),
      () => ses.off('hid-device-added', onHidAdded),
      () => ses.off('hid-device-removed', onHidRemoved),
      () => ses.off('select-usb-device', onSelectUsb),
      () => ses.off('usb-device-added', onUsbAdded),
      () => ses.off('usb-device-removed', onUsbRemoved),
      () => ses.off('select-serial-port', onSelectSerial),
      () => ses.off('serial-port-added', onSerialAdded),
      () => ses.off('serial-port-removed', onSerialRemoved)
    ]);
  }

  private startPicker<T extends HIDDevice | USBDevice | SerialPort>(
    deviceType: DeviceKind,
    origin: string,
    targetWcId: number | undefined,
    ses: Electron.Session,
    isIncognito: boolean,
    list: T[],
    mapper: (item: T) => DeviceCandidate,
    resolveCallback: (chosenId?: string | null) => void
  ): void {
    this.cancelPending();
    const candidates = new Map<string, DeviceCandidate>();
    const rawDevices = new Map<string, HIDDevice | USBDevice | SerialPort>();

    for (const item of list) {
      const cand = mapper(item);
      candidates.set(cand.id, cand);
      rawDevices.set(cand.id, item);
    }

    const requestId = randomUUID();
    this.pending = {
      requestId,
      deviceType,
      origin,
      targetWcId,
      ownerInstanceId: null,
      session: ses,
      isIncognito,
      candidates,
      rawDevices,
      resolveCallback
    };

    const ownerInstanceId = this.onOpenDevicePicker(targetWcId);
    if (ownerInstanceId === null) {
      if (this.pending?.requestId === requestId) {
        this.pending = null;
      }
      resolveCallback(undefined);
      return;
    }

    if (this.pending?.requestId === requestId) {
      this.pending.ownerInstanceId = ownerInstanceId;
    }
    this.onStateChange();
  }

  getPendingSelection(ownerInstanceId: number): PendingDeviceSelection | null {
    if (!this.pending || this.pending.ownerInstanceId !== ownerInstanceId) return null;
    return {
      requestId: this.pending.requestId,
      deviceType: this.pending.deviceType,
      origin: this.pending.origin,
      devices: Array.from(this.pending.candidates.values())
    };
  }

  resolvePending(
    ownerInstanceId: number,
    requestId: string,
    deviceId: string | null
  ): boolean {
    if (
      !this.pending ||
      this.pending.ownerInstanceId !== ownerInstanceId ||
      this.pending.requestId !== requestId
    ) {
      return false;
    }
    const current = this.pending;
    this.pending = null;

    if (deviceId && current.candidates.has(deviceId)) {
      const cand = current.candidates.get(deviceId)!;
      const raw = current.rawDevices.get(deviceId);
      const record: DevicePermissionRecord = {
        id: `${current.deviceType}:${current.origin}:${cand.vendorId ?? ''}:${cand.productId ?? ''}:${cand.serialNumber ?? cand.id}`,
        origin: current.origin,
        deviceType: current.deviceType,
        deviceName: cand.name,
        vendorId: cand.vendorId,
        productId: cand.productId,
        serialNumber: cand.serialNumber,
        deviceInstanceId:
          current.deviceType === 'serial'
            ? (raw as SerialPort | undefined)?.deviceInstanceId
            : undefined,
        grantedAt: Date.now()
      };
      if (current.isIncognito) {
        const grants = this.incognitoGrants.get(current.session) ?? [];
        this.incognitoGrants.set(current.session, [
          ...grants.filter((entry) => entry.id !== record.id),
          record
        ]);
      } else {
        this.stateStore.addDevicePermission(record);
      }
      this.onCloseOverlay(ownerInstanceId);
      try {
        current.resolveCallback(deviceId);
      } catch {
        // The requesting frame may have closed while permission was recorded.
      }
      this.onStateChange();
      return true;
    }

    this.onCloseOverlay(ownerInstanceId);
    try {
      current.resolveCallback(undefined);
    } catch {
      // Ignore a requesting frame that closed during selection.
    }
    this.onStateChange();
    return true;
  }

  cancelPending(closeOverlay = true): void {
    if (!this.pending) return;
    const current = this.pending;
    this.pending = null;
    if (closeOverlay && current.ownerInstanceId !== null) {
      this.onCloseOverlay(current.ownerInstanceId);
    }
    try {
      current.resolveCallback(undefined);
    } catch {
      // Ignore stale callback
    }
    this.onStateChange();
  }

  cancelPendingForInstance(ownerInstanceId: number, closeOverlay = true): void {
    if (this.pending?.ownerInstanceId !== ownerInstanceId) return;
    this.cancelPending(closeOverlay);
  }
}
