export enum EventType {
  DomContentLoaded = 0,
  Load = 1,
  FullSnapshot = 2,
  IncrementalSnapshot = 3,
  Meta = 4,
  Custom = 5,
  Plugin = 6
}

export enum IncrementalSource {
  MouseMove = 0,
  MouseInteraction = 1,
  Scroll = 2,
  TouchMove = 3,
  Input = 5,
  MediaInteraction = 6,
  StyleSheetRule = 7,
  CanvasMutation = 8,
  Font = 9,
  Log = 10,
  Drag = 11,
  StyleSheetDeclaration = 13,
  Selection = 14,
  AdoptedStyleSheet = 18,
  CanvasTooltipData = 20,
  StyleSheetInsertRule = 21,
  ViewportResize = 22,
  TextSelection = 23
}

export interface eventWithTime {
  data: unknown;
  timestamp: number;
  type: EventType;
}

export interface recordOptions {
  emit: (event: eventWithTime, isCheckout?: boolean) => void;
  recordDOM?: boolean;
  sampling?: SamplingStrategy;
}

export interface SamplingStrategy {
  canvas?: 'all' | number;
  input?: 'all' | 'last';
  media?: number;
  mouseInteraction?: boolean | Record<string, boolean | undefined>;
  mousemove?: boolean | number;
  mousemoveCallback?: number;
  scroll?: number;
}

export interface playerConfig {
  blockClass: string;
  root: Element;
  showDebug: boolean;
  showWarning: boolean;
  speed: number;
}

export interface ReplayerEvents {
  finish: void;
  pause: void;
  resize: { height: number; width: number };
  resume: void;
  start: void;
}

export type ReplayerEventName = keyof ReplayerEvents;

export type ReplayerEventHandler<T extends ReplayerEventName> = (
  event: ReplayerEvents[T]
) => void;
