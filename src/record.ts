import type { eventWithTime, recordOptions, SamplingStrategy } from './types';
import { EventType, IncrementalSource } from './types';

const START_TIME: number = globalThis.Date.now();
const MAX_BUFFER_EVENTS: number = 5000;
const _MOUSEMOVE_THROTTLE_MS: number = 100;
const SCROLL_THROTTLE_MS: number = 150;

function getRelativeTime(): number {
  return globalThis.Date.now() - START_TIME;
}

function createEvent(type: EventType, data: unknown): eventWithTime {
  return {
    data,
    timestamp: getRelativeTime(),
    type
  };
}

function buildCssSelector(target: Element | null): string {
  if (target === null || !(target instanceof Element)) {
    return '';
  }

  const parts: string[] = [];
  let current: Element | null = target;

  while (current !== null && current.nodeType === globalThis.Node.ELEMENT_NODE) {
    let selector: string = current.tagName.toLowerCase();

    if (current.id) {
      selector += `#${current.id}`;
    }

    const classes: string[] = Array.from(current.classList ?? []);

    if (classes.length > 0) {
      selector += `.${classes.join('.')}`;
    }

    parts.push(selector);
    current = current.parentElement;
  }

  return parts.join(' > ');
}

function getAccessibleName(target: Element): string {
  const ariaLabel: string | null = target.getAttribute('aria-label');

  if (ariaLabel !== null && ariaLabel.length > 0) {
    return ariaLabel;
  }

  const ariaLabelledby: string | null = target.getAttribute('aria-labelledby');

  if (ariaLabelledby !== null) {
    const labelledElement: Element | null = globalThis.document.getElementById(ariaLabelledby);

    if (labelledElement !== null) {
      const text: string = labelledElement.textContent ?? '';

      if (text.length > 0) {
        return text.trim();
      }
    }
  }

  const textContent: string | null = target.textContent;

  if (textContent !== null && textContent.trim().length > 0) {
    return textContent.trim().slice(0, 80);
  }

  return target.tagName.toLowerCase();
}

function isSensitiveInput(target: Element): boolean {
  if (target.tagName !== 'INPUT') {
    return false;
  }

  const input: HTMLInputElement = target as HTMLInputElement;
  const type: string = (input.type ?? 'text').toLowerCase();

  return type === 'password' || type === 'search';
}

function captureFullSnapshot(): unknown {
  return {
    html: globalThis.document.documentElement.outerHTML,
    title: globalThis.document.title,
    url: globalThis.location.href,
    viewport: {
      height: globalThis.innerHeight,
      width: globalThis.innerWidth
    }
  };
}

export function record(options: recordOptions): { stop: () => void } | undefined {
  const emit: (event: eventWithTime, isCheckout?: boolean) => void = options.emit;
  const recordDOM: boolean = options.recordDOM ?? true;
  const _sampling: SamplingStrategy = options.sampling ?? {};

  const events: eventWithTime[] = [];
  let isRecording: boolean = true;
  const _lastMouseMoveTime: number = 0;
  let lastScrollTime: number = 0;
  let mutationObserver: MutationObserver | null = null;
  let clickListener: ((event: MouseEvent) => void) | null = null;
  let keydownListener: ((event: KeyboardEvent) => void) | null = null;
  let scrollListener: (() => void) | null = null;
  let visibilityListener: (() => void) | null = null;
  let popStateListener: (() => void) | null = null;

  function emitEvent(event: eventWithTime): void {
    if (isRecording === false) {
      return;
    }

    events.push(event);

    if (events.length > MAX_BUFFER_EVENTS) {
      events.shift();
    }

    emit(event);
  }

  function observeMutations(): void {
    if (mutationObserver !== null) {
      return;
    }

    mutationObserver = new globalThis.MutationObserver((mutations: MutationRecord[]): void => {
      if (isRecording === false) {
        return;
      }

      for (const mutation of mutations) {
        emitEvent(createEvent(EventType.IncrementalSnapshot, {
          attributeName: mutation.attributeName,
          mutationType: mutation.type,
          oldValue: mutation.oldValue,
          source: IncrementalSource.MouseMove,
          target: buildCssSelector(mutation.target as Element)
        }));
      }
    });

    try {
      mutationObserver.observe(globalThis.document.documentElement, {
        attributes: true,
        childList: true,
        subtree: true,
        characterData: true
      });
    } catch (error) {
      console.error('[webrewind.record] MutationObserver failed', error);
    }
  }

  function stopObservers(): void {
    if (mutationObserver !== null) {
      mutationObserver.disconnect();
      mutationObserver = null;
    }

    if (clickListener !== null && globalThis.document !== null) {
      globalThis.document.removeEventListener('click', clickListener, true);
      clickListener = null;
    }

    if (keydownListener !== null && globalThis.document !== null) {
      globalThis.document.removeEventListener('keydown', keydownListener, true);
      keydownListener = null;
    }

    if (scrollListener !== null) {
      globalThis.removeEventListener('scroll', scrollListener, true);
      scrollListener = null;
    }

    if (visibilityListener !== null) {
      globalThis.removeEventListener('visibilitychange', visibilityListener);
      visibilityListener = null;
    }

    if (popStateListener !== null) {
      globalThis.removeEventListener('popstate', popStateListener);
      popStateListener = null;
    }
  }

  clickListener = (event: MouseEvent): void => {
    if (isRecording === false || ((event.target instanceof Element) === false)) {
      return;
    }

    emitEvent(createEvent(EventType.IncrementalSnapshot, {
      clientX: event.clientX,
      clientY: event.clientY,
      isSensitive: isSensitiveInput(event.target),
      label: getAccessibleName(event.target),
      source: IncrementalSource.MouseInteraction,
      target: buildCssSelector(event.target),
      type: 'click'
    }));
  };

  keydownListener = (event: KeyboardEvent): void => {
    if (isRecording === false || ((event.target instanceof Element) === false)) {
      return;
    }

    emitEvent(createEvent(EventType.IncrementalSnapshot, {
      isSensitive: isSensitiveInput(event.target),
      key: event.key,
      source: IncrementalSource.Input,
      target: buildCssSelector(event.target),
      type: 'keydown'
    }));
  };

  scrollListener = (): void => {
    const now: number = globalThis.Date.now();

    if (isRecording === false || now - lastScrollTime < SCROLL_THROTTLE_MS) {
      return;
    }

    lastScrollTime = now;

    emitEvent(createEvent(EventType.IncrementalSnapshot, {
      scrollX: globalThis.scrollX,
      scrollY: globalThis.scrollY,
      source: IncrementalSource.Scroll,
      target: buildCssSelector(globalThis.document.scrollingElement)
    }));
  };

  visibilityListener = (): void => {
    emitEvent(createEvent(EventType.IncrementalSnapshot, {
      source: IncrementalSource.MouseInteraction,
      type: 'visibilitychange',
      visibilityState: globalThis.document.visibilityState
    }));
  };

  popStateListener = (): void => {
    emitEvent(createEvent(EventType.IncrementalSnapshot, {
      source: IncrementalSource.MouseInteraction,
      type: 'popstate',
      url: globalThis.location.href
    }));
  };

  try {
    globalThis.document.addEventListener('click', clickListener, true);
    globalThis.document.addEventListener('keydown', keydownListener, true);
    globalThis.addEventListener('scroll', scrollListener, true);
    globalThis.addEventListener('visibilitychange', visibilityListener);
    globalThis.addEventListener('popstate', popStateListener);
  } catch (error) {
    console.error('[webrewind.record] Failed to attach event listeners', error);
    stopObservers();
    return undefined;
  }

  observeMutations();

  if (recordDOM) {
    emitEvent(createEvent(EventType.FullSnapshot, captureFullSnapshot()));
  }

  return {
    stop: (): void => {
      isRecording = false;
      stopObservers();
    }
  };
}
