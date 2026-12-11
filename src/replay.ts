import type { eventWithTime, playerConfig, ReplayerEventName, ReplayerEventHandler, ReplayerEvents } from './types';
import { EventType, IncrementalSource } from './types';

type ReplayContainer = ShadowRoot | Element;
type ReplayRoot = ShadowRoot | HTMLElement;

const SELECTOR_SEPARATOR = ' > ';
const SELECTOR_CLASS_MARKER = '.';
const SEGMENT_PATTERN = /^([^#.]*)(?:#([^.]*))?(.*)$/;
const HTML_ROOT_TAG = 'html';
const BODY_TAG = 'body';
const MUTATION_TYPE_ATTRIBUTES = 'attributes';
const MUTATION_TYPE_CHARACTER_DATA = 'characterData';
const MUTATION_TYPE_CHILD_LIST = 'childList';
const EVENT_TYPE_CLICK = 'click';
const EVENT_TYPE_VISIBILITY_CHANGE = 'visibilitychange';
const TRANSPARENT_COLOR = 'rgba(0, 0, 0, 0)';
const TRANSPARENT_KEYWORD = 'transparent';

interface ParsedSelectorSegment {
  classSequence: string;
  id: string | null;
  tagName: string;
}

function createWrapperElement(): HTMLElement {
  const wrapper: HTMLElement = globalThis.document.createElement('div');

  wrapper.style.position = 'relative';
  wrapper.style.width = '100%';
  wrapper.style.height = '100%';
  wrapper.style.overflow = 'auto';
  wrapper.style.fontFamily = 'system-ui, -apple-system, sans-serif';
  wrapper.style.fontSize = '14px';
  wrapper.style.lineHeight = '1.5';

  return wrapper;
}

function createContentRoot(wrapper: HTMLElement): ReplayRoot {
  if (typeof wrapper.attachShadow !== 'function') {
    return wrapper;
  }

  return wrapper.attachShadow({ mode: 'open' });
}

function getHostElement(root: ReplayRoot): Element {
  if (root instanceof globalThis.ShadowRoot) {
    return root.host;
  }

  return root;
}

function readString(source: Record<string, unknown>, key: string): string | null {
  const value: unknown = source[key];

  return typeof value === 'string' ? value : null;
}

function parseSelectorSegment(segment: string): ParsedSelectorSegment {
  const match: RegExpMatchArray | null = segment.match(SEGMENT_PATTERN);

  if (match === null) {
    return {
      classSequence: '',
      id: null,
      tagName: segment.toLowerCase()
    };
  }

  return {
    classSequence: match[3] ?? '',
    id: match[2] ?? null,
    tagName: (match[1] ?? '').toLowerCase()
  };
}

function getSegmentTagName(segment: string): string {
  return parseSelectorSegment(segment).tagName;
}

/**
 * Recorded selectors are absolute (`html > body > ...`). The replay root holds
 * only the body markup, so the document-level segments are dropped. Legacy
 * captures wrote the segments in reverse order, so those are re-ordered first.
 */
function normalizeSelector(selector: string): string {
  const parts: string[] = selector.split(SELECTOR_SEPARATOR);
  const isLegacyOrder: boolean =
    parts.length > 1 &&
    getSegmentTagName(parts[0] ?? '') !== HTML_ROOT_TAG &&
    getSegmentTagName(parts[parts.length - 1] ?? '') === HTML_ROOT_TAG;
  const ordered: string[] = isLegacyOrder ? [...parts].reverse() : parts;
  const isDocumentSelector: boolean =
    ordered.length >= 2 &&
    getSegmentTagName(ordered[0] ?? '') === HTML_ROOT_TAG &&
    getSegmentTagName(ordered[1] ?? '') === BODY_TAG;

  if (isDocumentSelector === false) {
    return ordered.join(SELECTOR_SEPARATOR);
  }

  return ordered.slice(2).join(SELECTOR_SEPARATOR);
}

function findLongestMatchingClass(classNames: string[], value: string): string | null {
  let match: string | null = null;

  for (const className of classNames) {
    if (value.startsWith(className) && (match === null || className.length > match.length)) {
      match = className;
    }
  }

  return match;
}

/**
 * Legacy recordings contain raw class names, so a class like `m-2.5` was
 * captured as `.m-2.5` and cannot be split on dots reliably. Matching the
 * sequence greedily against the element's real class list resolves it without
 * guessing where one class ends and the next begins.
 */
function matchesClassSequence(element: Element, classSequence: string): boolean {
  const classNames: string[] = Array.from(element.classList);
  let remaining: string = classSequence;

  while (remaining.length > 0) {
    if (remaining.startsWith(SELECTOR_CLASS_MARKER) === false) {
      return false;
    }

    const candidate: string = remaining.slice(SELECTOR_CLASS_MARKER.length);
    const match: string | null = findLongestMatchingClass(classNames, candidate);

    if (match === null) {
      return false;
    }

    remaining = candidate.slice(match.length);
  }

  return true;
}

function matchesSelectorSegment(element: Element, segment: ParsedSelectorSegment): boolean {
  if (segment.tagName.length > 0 && element.tagName.toLowerCase() !== segment.tagName) {
    return false;
  }

  if (segment.id !== null && element.id !== segment.id) {
    return false;
  }

  return matchesClassSequence(element, segment.classSequence);
}

function findElementBySegments(root: ReplayContainer, normalizedSelector: string): Element | null {
  const segments: ParsedSelectorSegment[] = normalizedSelector
    .split(SELECTOR_SEPARATOR)
    .map(parseSelectorSegment);
  const firstSegment: ParsedSelectorSegment | undefined = segments[0];

  if (firstSegment === undefined) {
    return null;
  }

  const isFirstSegmentMatch = (element: Element): boolean => matchesSelectorSegment(element, firstSegment);
  let candidates: Element[] = Array.from(root.querySelectorAll('*')).filter(isFirstSegmentMatch);

  for (const segment of segments.slice(1)) {
    candidates = candidates.flatMap((parent: Element): Element[] => {
      return Array.from(parent.children).filter((child: Element): boolean => {
        return matchesSelectorSegment(child, segment);
      });
    });

    if (candidates.length === 0) {
      return null;
    }
  }

  return candidates[0] ?? null;
}

function findElement(root: ReplayContainer, selector: string): Element | null {
  const normalized: string = normalizeSelector(selector);

  if (normalized.length === 0) {
    return null;
  }

  try {
    return root.querySelector(normalized);
  } catch (error) {
    console.error('[webrewind.Replayer] Invalid selector', selector, error);

    return findElementBySegments(root, normalized);
  }
}

function resolveContainer(root: ReplayRoot, selector: string): ReplayContainer | null {
  if (normalizeSelector(selector).length === 0) {
    return root;
  }

  return findElement(root, selector);
}

function serializeNode(node: Node): string {
  if (node.nodeType === globalThis.Node.ELEMENT_NODE) {
    return (node as Element).outerHTML;
  }

  return node.textContent ?? '';
}

function isOpaqueColor(color: string | null): boolean {
  if (color === null || color.length === 0) {
    return false;
  }

  return color !== TRANSPARENT_KEYWORD && color !== TRANSPARENT_COLOR;
}

/**
 * Replay background is data-driven: a recorded light page stays light in the
 * platform's dark mode and vice versa, so no CSS class can express it.
 */
function setHostBackgroundColor(root: ReplayRoot, color: string): void {
  const host: Element = getHostElement(root);

  if (host instanceof globalThis.HTMLElement) {
    host.style.backgroundColor = color;
  }
}

function applyBackgroundColor(root: ReplayRoot, snapshot: Record<string, unknown>): void {
  const recordedColor: string | null = readString(snapshot, 'backgroundColor');

  if (recordedColor !== null && isOpaqueColor(recordedColor)) {
    setHostBackgroundColor(root, recordedColor);

    return;
  }

  const bodyColor: string = globalThis.getComputedStyle(globalThis.document.body).backgroundColor;

  if (isOpaqueColor(bodyColor) === false) {
    return;
  }

  setHostBackgroundColor(root, bodyColor);
}

function renderFullSnapshot(root: ReplayRoot, snapshot: Record<string, unknown>): void {
  applyBackgroundColor(root, snapshot);

  const html: string | null = readString(snapshot, 'html');

  if (html === null || html.length === 0) {
    return;
  }

  const template: HTMLTemplateElement = globalThis.document.createElement('template');

  template.innerHTML = html;
  root.innerHTML = template.innerHTML;
}

function removeMatchingChild(container: ReplayContainer, removedHtml: string): void {
  if (removedHtml.length === 0) {
    return;
  }

  const match: Node | undefined = Array.from(container.childNodes).find((child: Node): boolean => {
    return serializeNode(child) === removedHtml;
  });

  if (match === undefined) {
    return;
  }

  container.removeChild(match);
}

function insertHtml(container: ReplayContainer, addedHtml: string, nextSibling: string | null): void {
  if (addedHtml.length === 0) {
    return;
  }

  const template: HTMLTemplateElement = globalThis.document.createElement('template');

  template.innerHTML = addedHtml;

  const reference: Node | null =
    nextSibling === null || nextSibling.length === 0 ? null : findElement(container, nextSibling);

  container.insertBefore(template.content, reference);
}

function applyAttributeMutation(root: ReplayRoot, record: Record<string, unknown>): void {
  const selector: string | null = readString(record, 'target');

  if (selector === null) {
    return;
  }

  const element: Element | null = findElement(root, selector);
  const attributeName: string | null = readString(record, 'attributeName');

  if (element === null || attributeName === null) {
    return;
  }

  const newValue: string | null = readString(record, 'newValue');

  if (newValue === null) {
    element.removeAttribute(attributeName);

    return;
  }

  element.setAttribute(attributeName, newValue);
}

function applyCharacterDataMutation(root: ReplayRoot, record: Record<string, unknown>): void {
  const selector: string | null = readString(record, 'target');

  if (selector === null) {
    return;
  }

  const element: Element | null = findElement(root, selector);
  const newValue: string | null = readString(record, 'newValue');

  if (element === null || newValue === null) {
    return;
  }

  const textNode: Node | undefined = Array.from(element.childNodes).find((child: Node): boolean => {
    return child.nodeType === globalThis.Node.TEXT_NODE;
  });

  if (textNode === undefined) {
    element.textContent = newValue;

    return;
  }

  textNode.textContent = newValue;
}

function applyChildListMutation(root: ReplayRoot, record: Record<string, unknown>): void {
  const selector: string | null = readString(record, 'target');

  if (selector === null) {
    return;
  }

  const container: ReplayContainer | null = resolveContainer(root, selector);

  if (container === null) {
    return;
  }

  const removedHtml: string | null = readString(record, 'removedHtml');

  if (removedHtml !== null) {
    removeMatchingChild(container, removedHtml);
  }

  const addedHtml: string | null = readString(record, 'addedHtml');

  if (addedHtml === null) {
    return;
  }

  insertHtml(container, addedHtml, readString(record, 'nextSibling'));
}

function createIndicator(text: string, backgroundColor: string, borderColor: string): HTMLElement {
  const indicator: HTMLElement = globalThis.document.createElement('div');

  indicator.textContent = text;
  indicator.style.position = 'absolute';
  indicator.style.backgroundColor = backgroundColor;
  indicator.style.border = `2px solid ${borderColor}`;
  indicator.style.borderRadius = '4px';
  indicator.style.padding = '2px 6px';
  indicator.style.fontSize = '12px';
  indicator.style.zIndex = '10000';
  indicator.style.transform = 'translate(-50%, -50%)';

  return indicator;
}

function applyClickEvent(root: ReplayRoot, record: Record<string, unknown>): void {
  const selector: string | null = readString(record, 'target');

  if (selector === null) {
    return;
  }

  const element: Element | null = findElement(root, selector);

  if (element === null) {
    return;
  }

  const label: string = readString(record, 'label') ?? EVENT_TYPE_CLICK;
  const indicator: HTMLElement = createIndicator(`👆 ${label}`, 'rgba(255, 165, 0, 0.3)', '#ffa500');
  const rect: DOMRect = element.getBoundingClientRect();
  const hostRect: DOMRect = getHostElement(root).getBoundingClientRect();

  indicator.style.left = `${rect.left - hostRect.left + rect.width / 2}px`;
  indicator.style.top = `${rect.top - hostRect.top + rect.height / 2}px`;

  root.appendChild(indicator);

  globalThis.setTimeout((): void => {
    indicator.remove();
  }, 1500);
}

function applyVisibilityEvent(root: ReplayRoot, record: Record<string, unknown>): void {
  const state: string | null = readString(record, 'visibilityState');

  if (state === null) {
    return;
  }

  const indicator: HTMLElement = createIndicator(`👁️ visibility: ${state}`, 'rgba(100, 100, 255, 0.3)', '#6464ff');

  indicator.style.top = '8px';
  indicator.style.right = '8px';
  indicator.style.left = 'auto';
  indicator.style.transform = 'none';

  root.appendChild(indicator);

  globalThis.setTimeout((): void => {
    indicator.remove();
  }, 2000);
}

function applyScrollEvent(root: ReplayRoot, record: Record<string, unknown>): void {
  const host: Element = getHostElement(root);

  host.scrollLeft = Number(record.scrollX ?? 0);
  host.scrollTop = Number(record.scrollY ?? 0);
}

function applyIncrementalEvent(root: ReplayRoot, event: eventWithTime): void {
  const data: unknown = event.data;

  if (data === null || typeof data !== 'object') {
    return;
  }

  const record: Record<string, unknown> = data as Record<string, unknown>;
  const interactionType: string | null = readString(record, 'type');

  if (interactionType === EVENT_TYPE_CLICK) {
    applyClickEvent(root, record);

    return;
  }

  if (interactionType === EVENT_TYPE_VISIBILITY_CHANGE) {
    applyVisibilityEvent(root, record);

    return;
  }

  const mutationType: string | null = readString(record, 'mutationType');

  if (mutationType === MUTATION_TYPE_ATTRIBUTES) {
    applyAttributeMutation(root, record);

    return;
  }

  if (mutationType === MUTATION_TYPE_CHARACTER_DATA) {
    applyCharacterDataMutation(root, record);

    return;
  }

  if (mutationType === MUTATION_TYPE_CHILD_LIST) {
    applyChildListMutation(root, record);

    return;
  }

  if (record.source === IncrementalSource.Scroll) {
    applyScrollEvent(root, record);
  }
}

export class Replayer {
  private animationFrameId: ReturnType<typeof globalThis.requestAnimationFrame> | null;
  private config: playerConfig;
  private contentRoot: ReplayRoot;
  private eventIndex: number;
  private eventListeners: Map<string, Set<ReplayerEventHandler<ReplayerEventName>>>;
  private events: eventWithTime[];
  private isPlayingValue: boolean;
  private startTime: number;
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
    this.animationFrameId = null;
    this.eventIndex = 0;
    this.eventListeners = new Map();
    this.isPlayingValue = false;
    this.startTime = 0;
    this.wrapper = createWrapperElement();
    this.contentRoot = createContentRoot(this.wrapper);

    this.config.root.appendChild(this.wrapper);
  }

  private applyEvent(event: eventWithTime): void {
    const data: unknown = event.data;

    if (data === null || typeof data !== 'object') {
      return;
    }

    if (event.type === EventType.FullSnapshot) {
      renderFullSnapshot(this.contentRoot, data as Record<string, unknown>);

      return;
    }

    applyIncrementalEvent(this.contentRoot, event);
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
    if (this.isPlayingValue === false) {
      return;
    }

    const now: number = globalThis.Date.now();
    const elapsed: number = (now - this.startTime) * this.config.speed;

    while (this.eventIndex < this.events.length && this.events[this.eventIndex]!.timestamp <= elapsed) {
      const event: eventWithTime = this.events[this.eventIndex]!;

      try {
        this.applyEvent(event);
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
