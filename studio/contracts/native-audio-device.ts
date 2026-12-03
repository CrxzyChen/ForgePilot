/** Host-local semantic identities. Native endpoint identifiers never cross this port. */
export type AudioDeviceRow = {
  id: string;
  label: string;
  isDefault: boolean;
  available: boolean;
};
export type AudioDeviceRequest = {
  protocol: 'native-audio-device/1';
  requestId: string;
  hostSession: string;
  inventoryRevision: number;
  operation:
    | { op: 'inventory' }
    | { op: 'close' }
    | { op: 'select' | 'recover'; device: string };
};
export type AudioDeviceReply = {
  protocol: 'native-audio-device/1';
  requestId: string;
  hostSession: string;
  inventoryRevision: number;
  generation: number;
  status: 'ready' | 'unavailable' | 'closed' | 'failed';
  selected: string | null;
  devices: AudioDeviceRow[];
  error: { code: string; device: string | null; generation: number } | null;
};
