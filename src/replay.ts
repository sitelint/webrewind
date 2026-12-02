import type { eventWithTime, playerConfig, ReplayerEventName, ReplayerEventHandler, ReplayerEvents } from './types';

function createWrapperElement(): HTMLElement {
  const wrapper: HTMLElement = globalThis.document.createElement('div');

  wrapper.style.position = 'relative';
  wrapper.style.width = '100%';
  wrapper.style.height = '100%';
  wrapper.style.overflow = 'auto';
  wrapper.style.backgroundColor = '#ffffff';
  wrapper.style.fontFamily = 'system-ui, -apple-system, sans-serif';
  wrapper.style.fontSize = '14px';
  wrapper.style.lineHeight = '1.5';

  return wrapper;
}

function applyIncrementalEvent(wrapper: HTMLElement, event: eventWithTime): void {
  const data: unknown = event.data;

  if (data === null || typeof data !== 'object') {
    return;
  }

  const recordData: Record<string, unknown> = data as Record<string, unknown>;

  if (recordData.type === 'click' && recordData.target) {
    const selector: string | undefined = recordData.target as string | undefined;

    if (typeof selector !== 'string') {
      return;
    }

    const element: Element | null = wrapper.querySelector(selector);

    if (element !== null) {
      const clickIndicator: HTMLElement = globalThis.document.createElement('div');

      clickIndicator.textContent = `👆 ${recordData.label ?? 'click'}`;
      clickIndicator.style.position = 'absolute';
      clickIndicator.style.backgroundColor = 'rgba(255, 165, 0, 0.3)';
      clickIndicator.style.border = '2px solid #ffa500';
      clickIndicator.style.borderRadius = '4px';
      clickIndicator.style.padding = '2px 6px';
      clickIndicator.style.fontSize = '12px';
      clickIndicator.style.zIndex = '10000';
      clickIndicator.style.left = `${Number(recordData.clientX ?? 0)}px`;
      clickIndicator.style.top = `${Number(recordData.clientY ?? 0)}px`;
      clickIndicator.style.transform = 'translate(-50%, -50%)';

      const rect: DOMRect | null = element.getBoundingClientRect();
      const wrapperRect: DOMRect = wrapper.getBoundingClientRect();

      if (rect !== null) {
        clickIndicator.style.left = `${rect.left - wrapperRect.left + rect.width / 2}px`;
        clickIndicator.style.top = `${rect.top - wrapperRect.top + rect.height / 2}px`;
      }

      wrapper.appendChild(clickIndicator);

      globalThis.setTimeout((): void => {
        clickIndicator.remove();
      }, 1500);
    }
  }

  if (recordData.type === 'visibilitychange') {
    const state: string | undefined = recordData.visibilityState as string | undefined;

    if (typeof state === 'string') {
      const indicator: HTMLElement = globalThis.document.createElement('div');

      indicator.textContent = `👁️ visibility: ${state}`;
      indicator.style.position = 'absolute';
      indicator.style.backgroundColor = 'rgba(100, 100, 255, 0.3)';
      indicator.style.border = '1px solid #6464ff';
      indicator.style.borderRadius = '4px';
      indicator.style.padding = '4px 8px';
      indicator.style.fontSize = '12px';
      indicator.style.zIndex = '10000';
      indicator.style.top = '8px';
      indicator.style.right = '8px';

      wrapper.appendChild(indicator);

      globalThis.setTimeout((): void => {
        indicator.remove();
      }, 2000);
    }
  }
}

export class Replayer {
  private events: eventWithTime[];
  private config: playerConfig;
  private isPlayingValue: boolean;
  private animationFrameId: ReturnType<typeof globalThis.requestAnimationFrame> | null;
  private startTime: number;
  private eventIndex: number;
  private eventListeners: Map<string, Set<ReplayerEventHandler<ReplayerEventName>>>;
  public wrapper: HTMLElement;

  constructor(events: Array<eventWithTime | string>, config: Partial<playerConfig>) {
    const defaultConfig: playerConfig = {
      blockClass: 'auditor-block',
      root: globalThis.document.body,
      showDebug: false,
      showWarning: false,
      speed: 1
    };

    this.events = events.filter((e): e is eventWithTime => typeof e === 'object' && e !== null && 'type' in e && 'timestamp' in e);
    this.config = { ...defaultConfig, ...config } as playerConfig;
    this.isPlayingValue = false;
    this.animationFrameId = null;
    this.startTime = 0;
    this.eventIndex = 0;
    this.eventListeners = new Map();
    this.wrapper = createWrapperElement();

    this.config.root.appendChild(this.wrapper);
  }

  private emit<T extends ReplayerEventName>(event: T, payload: ReplayerEvents[T]): void {
    const key: string = event;
    const handlers: Set<ReplayerEventHandler<ReplayerEventName>> | undefined = this.eventListeners.get(key);

    if (handlers !== undefined) {
      for (const handler of handlers) {
        try {
          handler(payload as ReplayerEvents[T]);
        } catch (error) {
          console.error('[webrewind.Replayer] Event handler error', error);
        }
      }
    }
  }

  private tick(): void {
    if (!this.isPlayingValue) {
      return;
    }

    const now: number = globalThis.Date.now();
    const elapsed: number = (now - this.startTime) * this.config.speed;

    while (this.eventIndex < this.events.length && this.events[this.eventIndex]!.timestamp <= elapsed) {
      const event: eventWithTime = this.events[this.eventIndex]!;

      try {
        applyIncrementalEvent(this.wrapper, event);
      } catch (error) {
        console.error('[webrewind.Replayer] Failed to apply event', error);
      }

      this.eventIndex += 1;
    }

    if (this.eventIndex < this.events.length) {
      this.animationFrameId = globalThis.requestAnimationFrame((): void => {
        this.tick();
      });
    } else {
      this.isPlayingValue = false;
      this.emit('finish', undefined);
    }
  }

  public destroy(): void {
    this.pause();

    if (this.wrapper.parentElement !== null) {
      this.wrapper.parentElement.removeChild(this.wrapper);
    }

    this.eventListeners.clear();
    this.events = [];
  }

  public isPlaying(): boolean {
    return this.isPlayingValue;
  }

  public off<T extends ReplayerEventName>(event: T, handler: ReplayerEventHandler<T>): this {
    const key: string = event;
    const handlers: Set<ReplayerEventHandler<ReplayerEventName>> | undefined = this.eventListeners.get(key);

    if (handlers !== undefined) {
      handlers.delete(handler as ReplayerEventHandler<ReplayerEventName>);
    }

    return this;
  }

  public on<T extends ReplayerEventName>(event: T, handler: ReplayerEventHandler<T>): this {
    const key: string = event;
    let handlers: Set<ReplayerEventHandler<ReplayerEventName>> | undefined = this.eventListeners.get(key);

    if (handlers === undefined) {
      handlers = new Set();
      this.eventListeners.set(key, handlers);
    }

    handlers.add(handler as ReplayerEventHandler<ReplayerEventName>);

    return this;
  }

  public pause(_timeOffset?: number): void {
    if (this.isPlayingValue === false) {
      return;
    }

    this.isPlayingValue = false;

    if (this.animationFrameId !== null) {
      globalThis.cancelAnimationFrame(this.animationFrameId);
      this.animationFrameId = null;
    }

    this.emit('pause', undefined);
  }

  public play(timeOffset?: number): void {
    if (this.isPlayingValue === true) {
      return;
    }

    this.isPlayingValue = true;
    this.startTime = globalThis.Date.now() - (timeOffset ?? 0);
    this.eventIndex = 0;

    this.emit('start', undefined);

    this.animationFrameId = globalThis.requestAnimationFrame((): void => {
      this.tick();
    });
  }

  public resume(_timeOffset?: number): void {
    if (this.isPlayingValue === true) {
      return;
    }

    this.isPlayingValue = true;
    this.startTime = globalThis.Date.now() - (_timeOffset ?? 0);

    this.emit('resume', undefined);

    this.animationFrameId = globalThis.requestAnimationFrame((): void => {
      this.tick();
    });
  }
}
