import type { eventWithTime, recordOptions, SamplingStrategy } from './types';
import { EventType, IncrementalSource } from './types';

export const RECORDING_START_TIME: number = globalThis.Date.now();
const MAX_MUTATION_HTML_LENGTH: number = 4000;
const MUTATION_PROCESS_BUDGET_MS: number = 8;
const MUTATION_PROCESS_DELAY_MS: number = 0;
const MUTATION_PROCESS_IDLE_TIMEOUT_MS: number = 1000;
const MUTATION_TASK_PRIORITY_BACKGROUND = 'background';
const SELECTOR_CACHE_MAX_SIZE: number = 2000;
const SELECTOR_SEPARATOR = ' > ';
const MUTATION_TYPE_ATTRIBUTES = 'attributes';
const MUTATION_TYPE_CHARACTER_DATA = 'characterData';
const MUTATION_TYPE_CHILD_LIST = 'childList';
const TRANSPARENT_COLOR = 'rgba(0, 0, 0, 0)';
const TRANSPARENT_KEYWORD = 'transparent';
const _MOUSEMOVE_THROTTLE_MS: number = 100;
const SCROLL_THROTTLE_MS: number = 150;

interface IOpenElement {
  childIndex: number;
  element: Element;
}

interface IPendingEmission {
  mutation: MutationRecord;
  oldValue: string | null;
}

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

function escapeAttributeValue(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
}

function escapeTextContent(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/**
 * Serializes an element subtree but stops once `maxLength` characters were
 * produced. `outerHTML` builds the complete markup first (a single added node
 * on an SPA can be megabytes) and the caller only slices it afterwards, which
 * blocks the page for no benefit.
 */
function serializeElementBounded(root: Element, maxLength: number): string {
  const parts: string[] = [];
  let remaining: number = maxLength;

  const append = (chunk: string): boolean => {
    if (remaining <= 0 || chunk.length === 0) {
      return remaining > 0;
    }

    const piece: string = chunk.length > remaining ? chunk.slice(0, remaining) : chunk;

    parts.push(piece);
    remaining -= piece.length;

    return remaining > 0;
  };

  const appendOpenTag = (element: Element): boolean => {
    if (append(`<${element.tagName.toLowerCase()}`) === false) {
      return false;
    }

    const attributes: NamedNodeMap = element.attributes;

    for (let index = 0; index < attributes.length; index += 1) {
      const attribute: Attr = attributes[index];

      if (append(` ${attribute.name}="${escapeAttributeValue(attribute.value)}"`) === false) {
        return false;
      }
    }

    return append('>');
  };

  if (appendOpenTag(root) === false) {
    return parts.join('');
  }

  const stack: IOpenElement[] = [{ childIndex: 0, element: root }];

  while (stack.length > 0 && remaining > 0) {
    const frame: IOpenElement | undefined = stack.at(-1);

    if (frame === undefined) {
      break;
    }

    const children: NodeListOf<ChildNode> = frame.element.childNodes;

    if (frame.childIndex >= children.length) {
      stack.pop();
      append(`</${frame.element.tagName.toLowerCase()}>`);
      continue;
    }

    const child: ChildNode = children[frame.childIndex];

    frame.childIndex += 1;

    if (child.nodeType === globalThis.Node.ELEMENT_NODE) {
      const childElement: Element = child as Element;

      if (appendOpenTag(childElement) === false) {
        break;
      }

      stack.push({ childIndex: 0, element: childElement });
      continue;
    }

    append(escapeTextContent(child.textContent ?? ''));
  }

  return parts.join('');
}

function serializeNode(node: Node): string {
  if (node.nodeType === globalThis.Node.ELEMENT_NODE) {
    return serializeElementBounded(node as Element, MAX_MUTATION_HTML_LENGTH);
  }

  const text: string = node.textContent ?? '';

  return text.length > MAX_MUTATION_HTML_LENGTH ? text.slice(0, MAX_MUTATION_HTML_LENGTH) : text;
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

function buildElementSegment(element: Element): string {
  let selector: string = element.tagName.toLowerCase();
  // Named form controls can shadow `current.id` with an element (DOM
  // clobbering); the attribute always returns the real string value.
  const idAttribute: string | null = element.getAttribute('id');

  if (idAttribute !== null && idAttribute.length > 0) {
    selector += `#${escapeCssIdentifier(idAttribute)}`;
  }

  const classes: string[] = Array.from(element.classList ?? []);

  if (classes.length > 0) {
    selector += `.${classes.map(escapeCssIdentifier).join('.')}`;
  }

  return selector;
}

/**
 * A unique id is a stable anchor: recording it alone keeps selectors short no
 * matter how deep the DOM is, and it stays valid when classes change. The
 * document root and body are excluded because the replayer strips them from
 * absolute selectors. `getElementById` returning the element guarantees
 * `querySelector('#' + id)` resolves to it even with duplicate ids.
 */
function getAnchorSelector(element: Element): string | null {
  const idAttribute: string | null = element.getAttribute('id');

  if (idAttribute === null || idAttribute.length === 0) {
    return null;
  }

  if (element === globalThis.document.documentElement || element === globalThis.document.body) {
    return null;
  }

  if (globalThis.document.getElementById(idAttribute) !== element) {
    return null;
  }

  return `#${escapeCssIdentifier(idAttribute)}`;
}

function resolveAncestorSelector(element: Element, selectorCache: Map<Element, string>): string {
  const cachedSelector: string | undefined = selectorCache.get(element);

  if (cachedSelector !== undefined) {
    return cachedSelector;
  }

  const anchorSelector: string | null = getAnchorSelector(element);
  let selector: string;

  if (anchorSelector !== null) {
    selector = anchorSelector;
  } else {
    const segment: string = buildElementSegment(element);
    const parent: Element | null = element.parentElement;

    selector =
      parent === null ? segment : `${resolveAncestorSelector(parent, selectorCache)}${SELECTOR_SEPARATOR}${segment}`;
  }

  selectorCache.set(element, selector);

  return selector;
}

function buildCssSelector(target: Element | null, selectorCache?: Map<Element, string>): string {
  if (target === null || (target instanceof globalThis.Element) === false) {
    return '';
  }

  const cache: Map<Element, string> = selectorCache ?? new Map();
  const targetSegment: string = buildElementSegment(target);
  const parent: Element | null = target.parentElement;

  if (parent === null) {
    return targetSegment;
  }

  return `${resolveAncestorSelector(parent, cache)}${SELECTOR_SEPARATOR}${targetSegment}`;
}

function collectMutationData(
  mutation: MutationRecord,
  selectorCache: Map<Element, string>,
  oldValue: string | null
): Record<string, unknown> {
  const target: Element | null = resolveElement(mutation.target);

  if (mutation.type === MUTATION_TYPE_CHILD_LIST) {
    const nextSibling: Element | null =
      mutation.nextSibling instanceof globalThis.Element ? mutation.nextSibling : null;

    return {
      addedHtml: Array.from(mutation.addedNodes).map(serializeNode).join('').slice(0, MAX_MUTATION_HTML_LENGTH),
      mutationType: mutation.type,
      nextSibling: buildCssSelector(nextSibling, selectorCache),
      removedHtml: Array.from(mutation.removedNodes).map(serializeNode).join('').slice(0, MAX_MUTATION_HTML_LENGTH),
      source: IncrementalSource.MouseMove,
      target: buildCssSelector(target, selectorCache)
    };
  }

  if (mutation.type === MUTATION_TYPE_ATTRIBUTES) {
    const attributeName: string | null = mutation.attributeName;

    return {
      attributeName,
      mutationType: mutation.type,
      newValue: target !== null && attributeName !== null ? target.getAttribute(attributeName) : null,
      oldValue,
      source: IncrementalSource.MouseMove,
      target: buildCssSelector(target, selectorCache)
    };
  }

  return {
    mutationType: mutation.type,
    newValue: mutation.target.textContent ?? '',
    oldValue,
    source: IncrementalSource.MouseMove,
    target: buildCssSelector(target, selectorCache)
  };
}

function createEvent(type: EventType, data: unknown): eventWithTime {
  return {
    data,
    timestamp: getRelativeTime(),
    type
  };
}

function canMergeMutations(pendingMutation: MutationRecord, mutation: MutationRecord): boolean {
  if (pendingMutation.type !== mutation.type || pendingMutation.target !== mutation.target) {
    return false;
  }

  if (mutation.type === MUTATION_TYPE_ATTRIBUTES) {
    return pendingMutation.attributeName === mutation.attributeName;
  }

  return mutation.type === MUTATION_TYPE_CHARACTER_DATA;
}

/**
 * The wheel of the recorded page must survive into the platform viewer, which
 * may run in the opposite color scheme.
 */
function isOpaqueColor(color: string): boolean {
  if (color.length === 0) {
    return false;
  }

  return color !== TRANSPARENT_KEYWORD && color !== TRANSPARENT_COLOR;
}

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

export function record(options: recordOptions): { stop: () => void } | undefined {
  const emit: (event: eventWithTime, isCheckout?: boolean) => void = options.emit;
  const recordDOM: boolean = options.recordDOM ?? true;
  const _sampling: SamplingStrategy = options.sampling ?? {};

  const pendingMutations: MutationRecord[] = [];
  const selectorCache: Map<Element, string> = new Map();
  let isRecording: boolean = true;
  const _lastMouseMoveTime: number = 0;
  let lastScrollTime: number = 0;
  let mutationObserver: MutationObserver | null = null;
  let mutationProcessingIdleHandle: number | null = null;
  let mutationProcessingTaskScheduled: boolean = false;
  let mutationProcessingTimer: ReturnType<typeof globalThis.setTimeout> | null = null;
  let pendingEmission: IPendingEmission | null = null;
  let pendingMutationOffset: number = 0;
  let clickListener: ((event: MouseEvent) => void) | null = null;
  let keydownListener: ((event: KeyboardEvent) => void) | null = null;
  let scrollListener: (() => void) | null = null;
  let visibilityListener: (() => void) | null = null;
  let popStateListener: (() => void) | null = null;

  function emitEvent(event: eventWithTime): void {
    if (isRecording === false) {
      return;
    }

    emit(event);
  }

  function flushPendingEmission(): void {
    const emission: IPendingEmission | null = pendingEmission;

    if (emission === null) {
      return;
    }

    pendingEmission = null;
    processMutation(emission.mutation, emission.oldValue);
  }

  function processMutation(mutation: MutationRecord, oldValue: string | null): void {
    const target: Element | null = resolveElement(mutation.target);

    if (mutation.type === MUTATION_TYPE_ATTRIBUTES) {
      if (target === null || target.isConnected === false) {
        return;
      }

      const attributeName: string | null = mutation.attributeName;

      if (attributeName !== null && target.getAttribute(attributeName) === oldValue) {
        return;
      }
    } else if (mutation.type === MUTATION_TYPE_CHARACTER_DATA) {
      if (mutation.target.isConnected === false) {
        return;
      }

      if ((mutation.target.textContent ?? '') === oldValue) {
        return;
      }
    }

    emitEvent(createEvent(EventType.IncrementalSnapshot, collectMutationData(mutation, selectorCache, oldValue)));
  }

  function processPendingMutations(budgetMs: number): void {
    if (isRecording === false) {
      pendingMutations.length = 0;
      pendingMutationOffset = 0;
      pendingEmission = null;
      selectorCache.clear();

      return;
    }

    const startTime: number = globalThis.Date.now();

    while (pendingMutationOffset < pendingMutations.length) {
      const mutation: MutationRecord = pendingMutations[pendingMutationOffset];

      pendingMutationOffset += 1;

      const pending: IPendingEmission | null = pendingEmission;

      if (pending !== null && canMergeMutations(pending.mutation, mutation)) {
        pendingEmission = { mutation, oldValue: pending.oldValue };
      } else {
        flushPendingEmission();
        pendingEmission = { mutation, oldValue: mutation.oldValue };
      }

      if (globalThis.Date.now() - startTime >= budgetMs) {
        break;
      }
    }

    flushPendingEmission();

    if (pendingMutationOffset >= pendingMutations.length) {
      pendingMutations.length = 0;
      pendingMutationOffset = 0;
      selectorCache.clear();

      return;
    }

    // Drop the processed prefix; the rest stays queued in order.
    pendingMutations.splice(0, pendingMutationOffset);
    pendingMutationOffset = 0;

    if (selectorCache.size > SELECTOR_CACHE_MAX_SIZE) {
      selectorCache.clear();
    }

    scheduleMutationProcessing();
  }

  function processMutationsInIdle(deadline: IdleDeadline): void {
    mutationProcessingIdleHandle = null;

    const availableMs: number = deadline.didTimeout ? MUTATION_PROCESS_BUDGET_MS : deadline.timeRemaining();
    const budgetMs: number = Math.min(MUTATION_PROCESS_BUDGET_MS, availableMs);

    processPendingMutations(budgetMs);
  }

  function processMutationsOnTask(): void {
    mutationProcessingTaskScheduled = false;

    processPendingMutations(MUTATION_PROCESS_BUDGET_MS);
  }

  function processMutationsOnTimer(): void {
    mutationProcessingTimer = null;

    processPendingMutations(MUTATION_PROCESS_BUDGET_MS);
  }

  function onBackgroundTaskError(error: unknown): void {
    console.error('[webrewind.record] Background mutation processing failed', error);
  }

  function scheduleMutationProcessing(): void {
    if (
      mutationProcessingTimer !== null ||
      mutationProcessingIdleHandle !== null ||
      mutationProcessingTaskScheduled
    ) {
      return;
    }

    if (typeof globalThis.requestIdleCallback === 'function' && typeof globalThis.cancelIdleCallback === 'function') {
      // The timeout keeps the backlog draining on pages that never go idle.
      mutationProcessingIdleHandle = globalThis.requestIdleCallback(processMutationsInIdle, {
        timeout: MUTATION_PROCESS_IDLE_TIMEOUT_MS
      });

      return;
    }

    if (typeof globalThis.scheduler === 'object' && globalThis.scheduler !== null && typeof globalThis.scheduler.postTask === 'function') {
      mutationProcessingTaskScheduled = true;
      globalThis.scheduler
        .postTask(processMutationsOnTask, { priority: MUTATION_TASK_PRIORITY_BACKGROUND })
        .catch(onBackgroundTaskError);

      return;
    }

    mutationProcessingTimer = globalThis.setTimeout(processMutationsOnTimer, MUTATION_PROCESS_DELAY_MS);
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
        pendingMutations.push(mutation);
      }

      scheduleMutationProcessing();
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

    if (mutationProcessingIdleHandle !== null) {
      globalThis.cancelIdleCallback(mutationProcessingIdleHandle);
      mutationProcessingIdleHandle = null;
    }

    if (mutationProcessingTimer !== null) {
      globalThis.clearTimeout(mutationProcessingTimer);
      mutationProcessingTimer = null;
    }

    pendingMutations.length = 0;
    pendingMutationOffset = 0;
    pendingEmission = null;
    mutationProcessingTaskScheduled = false;
    selectorCache.clear();

    if (
      typeof clickListener === 'function' &&
      typeof globalThis.document === 'object' &&
      globalThis.document !== null
    ) {
      globalThis.document.removeEventListener('click', clickListener, true);
      clickListener = null;
    }

    if (
      typeof keydownListener === 'function' &&
      typeof globalThis.document === 'object' &&
      globalThis.document !== null
    ) {
      globalThis.document.removeEventListener('keydown', keydownListener, true);
      keydownListener = null;
    }

    if (typeof scrollListener === 'function') {
      globalThis.removeEventListener('scroll', scrollListener, true);
      scrollListener = null;
    }

    if (typeof visibilityListener === 'function') {
      globalThis.removeEventListener('visibilitychange', visibilityListener);
      visibilityListener = null;
    }

    if (typeof popStateListener === 'function') {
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
