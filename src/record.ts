import type { eventWithTime, recordOptions, SamplingStrategy } from './types';
import { EventType, IncrementalSource } from './types';

export const RECORDING_START_TIME: number = globalThis.Date.now();
const MAX_BUFFER_EVENTS: number = 5000;
const MAX_MUTATION_HTML_LENGTH: number = 4000;
const MUTATION_TYPE_ATTRIBUTES = 'attributes';
const MUTATION_TYPE_CHILD_LIST = 'childList';
const TRANSPARENT_COLOR = 'rgba(0, 0, 0, 0)';
const TRANSPARENT_KEYWORD = 'transparent';
const _MOUSEMOVE_THROTTLE_MS: number = 100;
const SCROLL_THROTTLE_MS: number = 150;

function getRelativeTime(): number {
  return globalThis.Date.now() - RECORDING_START_TIME;
}

function resolveElement(node: Node | null): Element | null {
  if (node === null) {
    return null;
  }

  if (node instanceof globalThis.Element) {
    return node;
  }

  return node.parentElement;
}

function serializeNode(node: Node): string {
  if (node.nodeType === globalThis.Node.ELEMENT_NODE) {
    return (node as Element).outerHTML;
  }

  return node.textContent ?? '';
}

function collectMutationData(mutation: MutationRecord): Record<string, unknown> {
  const target: Element | null = resolveElement(mutation.target);

  if (mutation.type === MUTATION_TYPE_CHILD_LIST) {
    const nextSibling: Element | null =
      mutation.nextSibling instanceof globalThis.Element ? mutation.nextSibling : null;

    return {
      addedHtml: Array.from(mutation.addedNodes).map(serializeNode).join('').slice(0, MAX_MUTATION_HTML_LENGTH),
      mutationType: mutation.type,
      nextSibling: buildCssSelector(nextSibling),
      removedHtml: Array.from(mutation.removedNodes).map(serializeNode).join('').slice(0, MAX_MUTATION_HTML_LENGTH),
      source: IncrementalSource.MouseMove,
      target: buildCssSelector(target)
    };
  }

  if (mutation.type === MUTATION_TYPE_ATTRIBUTES) {
    const attributeName: string | null = mutation.attributeName;

    return {
      attributeName,
      mutationType: mutation.type,
      newValue: target !== null && attributeName !== null ? target.getAttribute(attributeName) : null,
      oldValue: mutation.oldValue,
      source: IncrementalSource.MouseMove,
      target: buildCssSelector(target)
    };
  }

  return {
    mutationType: mutation.type,
    newValue: mutation.target.textContent ?? '',
    oldValue: mutation.oldValue,
    source: IncrementalSource.MouseMove,
    target: buildCssSelector(target)
  };
}

function createEvent(type: EventType, data: unknown): eventWithTime {
  return {
    data,
    timestamp: getRelativeTime(),
    type
  };
}

const CSS_ESCAPE_REPLACEMENT_CHARACTER = '\uFFFD';

/**
 * Escapes an id or class name for interpolation into a CSS selector, following
 * the CSSOM `CSS.escape()` algorithm. Recorded id/class values are arbitrary
 * strings (e.g. Tailwind classes like `xl:row-start-3`), and raw values make
 * `querySelector` throw when the selector is replayed.
 */
function escapeCssIdentifier(value: string): string {
  if (typeof value !== 'string' || value.length === 0) {
    return '';
  }

  const length: number = value.length;
  const firstCodeUnit: number = value.charCodeAt(0);
  let result = '';
  let index = 0;

  while (index < length) {
    const codeUnit: number = value.charCodeAt(index);
    const isControlCharacter: boolean = (codeUnit >= 0x0001 && codeUnit <= 0x001F) || codeUnit === 0x007F;
    const isLeadingDigit: boolean = index === 0 && codeUnit >= 0x0030 && codeUnit <= 0x0039;
    const isDigitAfterHyphen: boolean =
      index === 1 && codeUnit >= 0x0030 && codeUnit <= 0x0039 && firstCodeUnit === 0x002D;
    const isSafeCharacter: boolean =
      codeUnit >= 0x0080 ||
      codeUnit === 0x002D ||
      codeUnit === 0x005F ||
      (codeUnit >= 0x0030 && codeUnit <= 0x0039) ||
      (codeUnit >= 0x0041 && codeUnit <= 0x005A) ||
      (codeUnit >= 0x0061 && codeUnit <= 0x007A);

    if (codeUnit === 0x0000) {
      result += CSS_ESCAPE_REPLACEMENT_CHARACTER;
    } else if (isControlCharacter || isLeadingDigit || isDigitAfterHyphen) {
      result += `\\${codeUnit.toString(16)} `;
    } else if (index === 0 && length === 1 && codeUnit === 0x002D) {
      result += `\\${value.charAt(index)}`;
    } else if (isSafeCharacter) {
      result += value.charAt(index);
    } else {
      result += `\\${value.charAt(index)}`;
    }

    index += 1;
  }

  return result;
}

function buildCssSelector(target: Element | null): string {
  if (target === null || !(target instanceof Element)) {
    return '';
  }

  const parts: string[] = [];
  let current: Element | null = target;

  while (current !== null && current.nodeType === globalThis.Node.ELEMENT_NODE) {
    let selector: string = current.tagName.toLowerCase();
    // Named form controls can shadow `current.id` with an element (DOM
    // clobbering); the attribute always returns the real string value.
    const idAttribute: string | null = current.getAttribute('id');

    if (idAttribute !== null && idAttribute.length > 0) {
      selector += `#${escapeCssIdentifier(idAttribute)}`;
    }

    const classes: string[] = Array.from(current.classList ?? []);

    if (classes.length > 0) {
      selector += `.${classes.map(escapeCssIdentifier).join('.')}`;
    }

    parts.push(selector);
    current = current.parentElement;
  }

  return parts.reverse().join(' > ');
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

function isOpaqueColor(color: string): boolean {
  if (color.length === 0) {
    return false;
  }

  return color !== TRANSPARENT_KEYWORD && color !== TRANSPARENT_COLOR;
}

/**
 * The wheel of the recorded page must survive into the platform viewer, which
 * may run in the opposite color scheme.
 */
function resolvePageBackgroundColor(): string {
  const bodyColor: string = globalThis.getComputedStyle(globalThis.document.body).backgroundColor;

  if (isOpaqueColor(bodyColor)) {
    return bodyColor;
  }

  const rootColor: string = globalThis.getComputedStyle(globalThis.document.documentElement).backgroundColor;

  return isOpaqueColor(rootColor) ? rootColor : '';
}

function captureFullSnapshot(): unknown {
  return {
    backgroundColor: resolvePageBackgroundColor(),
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

    const onMutations = (mutations: MutationRecord[]): void => {
      if (isRecording === false) {
        return;
      }

      for (const mutation of mutations) {
        emitEvent(createEvent(EventType.IncrementalSnapshot, collectMutationData(mutation)));
      }
    };

    mutationObserver = new globalThis.MutationObserver(onMutations);

    try {
      mutationObserver.observe(globalThis.document.documentElement, {
        attributeOldValue: true,
        attributes: true,
        characterData: true,
        characterDataOldValue: true,
        childList: true,
        subtree: true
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
