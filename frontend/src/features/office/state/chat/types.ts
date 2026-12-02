export type WarRoomTone = 'info' | 'action' | 'warn' | 'success' | 'danger';

export type WarRoomDeepLinkTab = 'summary' | 'shield' | 'evidence' | 'trace';

export interface WarRoomMessage {
  id: string;
  incidentId: string;
  incidentTitle: string;
  sequenceNumber: number;
  timestamp: string;
  roleTitle: string;
  eventType: string;
  tone: WarRoomTone;
  text: string;
  modelId?: string;
  tokens?: number;
  deepLinkTab?: WarRoomDeepLinkTab;
}

export interface WarRoomMessageItem {
  message: WarRoomMessage;
  isFirstInRun: boolean;
  isLastInRun: boolean;
  showIncidentQuote: boolean;
}

export interface WarRoomDaySection {
  dayKey: string;
  dayLabel: string;
  items: WarRoomMessageItem[];
}

export type CreateWarRoomMessage = (
  roleTitle: string,
  tone: WarRoomTone,
  text: string,
  deepLinkTab?: WarRoomDeepLinkTab,
) => WarRoomMessage;
