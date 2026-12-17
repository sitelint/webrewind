import { EventType, record, type eventWithTime } from '../index';
import '../.test-helpers/setup';

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

const ADDED_HTML_PROPERTY = 'addedHtml';
const ANCHOR_ID = 'perf-anchor';
const APPEND_COUNT = 3000;
const ATTRIBUTE_MUTATION_TYPE = 'attributes';
const CHILD_LIST_MUTATION_TYPE = 'childList';
const DRAIN_TIMEOUT_MS = 5000;
const EVENT_TIMEOUT_MS = 5000;
const MAX_MUTATION_CPU_MS = 15;
const MAX_MUTATION_HTML_LENGTH = 4000;
const POLL_INTERVAL_MS = 10;
const REMOVED_HTML_PROPERTY = 'removedHtml';

interface IRecordHarness {
  events: eventWithTime[];
  stop: () => void;
}

const pollUntil = (
  predicate: () => boolean,
  startedAt: number,
  timeoutMs: number,
  resolve: (value: void) => void
): void => {
  if (predicate() || globalThis.Date.now() - startedAt >= timeoutMs) {
    resolve();

    return;
  }

  globalThis.setTimeout((): void => pollUntil(predicate, startedAt, timeoutMs, resolve), POLL_INTERVAL_MS);
};

const waitUntil = (predicate: () => boolean, timeoutMs: number): Promise<void> => {
  return new Promise((resolve) => pollUntil(predicate, globalThis.Date.now(), timeoutMs, resolve));
};

const startRecording = (): IRecordHarness => {
  const events: eventWithTime[] = [];
  const recording = record({
    emit: (event: eventWithTime): void => {
      events.push(event);
    },
    recordDOM: false
  });

  if (recording === undefined) {
    throw new Error('record() returned undefined');
  }

  return { events, stop: recording.stop };
};

const getMutationData = (event: eventWithTime): Record<string, unknown> | null => {
  if (event.type !== EventType.IncrementalSnapshot || typeof event.data !== 'object' || event.data === null) {
    return null;
  }

  return event.data as Record<string, unknown>;
};

const isMutationOfType = (event: eventWithTime, mutationType: string): boolean => {
  const data: Record<string, unknown> | null = getMutationData(event);

  return data !== null && data.mutationType === mutationType;
};

const isAttributeMutation = (event: eventWithTime, attributeName: string): boolean => {
  if (isMutationOfType(event, ATTRIBUTE_MUTATION_TYPE) === false) {
    return false;
  }

  const data: Record<string, unknown> | null = getMutationData(event);

  return data !== null && data.attributeName === attributeName;
};

const getHtmlProperty = (event: eventWithTime, property: string): string | null => {
  if (isMutationOfType(event, CHILD_LIST_MUTATION_TYPE) === false) {
    return null;
  }

  const data: Record<string, unknown> | null = getMutationData(event);

  if (data === null) {
    return null;
  }

  const value: unknown = data[property];

  return typeof value === 'string' && value.length > 0 ? value : null;
};

const findHtmlEvent = (events: eventWithTime[], property: string): eventWithTime | undefined => {
  return events.find((event: eventWithTime): boolean => getHtmlProperty(event, property) !== null);
};

const buildDeepChain = (depth: number, anchorDepth: number): Element => {
  let current: Element = globalThis.document.body;

  for (let index = 0; index < depth; index += 1) {
    const element: HTMLElement = globalThis.document.createElement('div');

    element.className = `perf-level-${index}`;

    if (index === anchorDepth) {
      element.id = ANCHOR_ID;
    }

    current.appendChild(element);
    current = element;
  }

  return current;
};

const buildLargeSubtree = (childCount: number, textLength: number): Element => {
  const container: Element = globalThis.document.createElement('section');

  for (let index = 0; index < childCount; index += 1) {
    const span: HTMLElement = globalThis.document.createElement('span');

    span.textContent = `row-${index}-${'x'.repeat(textLength)}`;
    container.appendChild(span);
  }

  return container;
};

describe('record performance', () => {
  it('anchors selectors at the nearest id instead of walking the whole depth', () => {
    const harness: IRecordHarness = startRecording();
    const leaf: Element = buildDeepChain(500, 495);

    leaf.setAttribute('data-perf', 'anchored');

    const isPerfAttribute = (event: eventWithTime): boolean => isAttributeMutation(event, 'data-perf');
    const hasAttributeEvent = (): boolean => harness.events.some(isPerfAttribute);
    const verifySelector = (): void => {
      harness.stop();

      const attributeEvent: eventWithTime | undefined = harness.events.find(isPerfAttribute);

      assert.ok(attributeEvent !== undefined);

      const selector: string = (attributeEvent.data as Record<string, unknown>).target as string;

      assert.ok(selector.startsWith(`#${ANCHOR_ID}`));
      // 500 unanchored segments would be thousands of characters.
      assert.ok(selector.length < 150);
    };

    return waitUntil(hasAttributeEvent, EVENT_TIMEOUT_MS).then(verifySelector);
  });

  it('bounds serialized html of very large added and removed subtrees', () => {
    const harness: IRecordHarness = startRecording();
    const container: Element = buildLargeSubtree(5000, 80);

    globalThis.document.body.appendChild(container);

    const hasAddedHtml = (): boolean => findHtmlEvent(harness.events, ADDED_HTML_PROPERTY) !== undefined;
    const removeContainer = (): Promise<void> => {
      container.remove();

      const hasRemovedHtml = (): boolean => findHtmlEvent(harness.events, REMOVED_HTML_PROPERTY) !== undefined;

      return waitUntil(hasRemovedHtml, EVENT_TIMEOUT_MS);
    };
    const verifyBoundedHtml = (): void => {
      harness.stop();

      const addedEvent: eventWithTime | undefined = findHtmlEvent(harness.events, ADDED_HTML_PROPERTY);
      const removedEvent: eventWithTime | undefined = findHtmlEvent(harness.events, REMOVED_HTML_PROPERTY);

      assert.ok(addedEvent !== undefined);
      assert.ok(removedEvent !== undefined);

      const addedHtml: string | null = getHtmlProperty(addedEvent, ADDED_HTML_PROPERTY);
      const removedHtml: string | null = getHtmlProperty(removedEvent, REMOVED_HTML_PROPERTY);

      assert.ok(addedHtml !== null);
      assert.ok(removedHtml !== null);
      assert.ok(addedHtml.length <= MAX_MUTATION_HTML_LENGTH);
      assert.ok(removedHtml.length <= MAX_MUTATION_HTML_LENGTH);
    };

    return waitUntil(hasAddedHtml, EVENT_TIMEOUT_MS).then(removeContainer).then(verifyBoundedHtml);
  });

  it('coalesces repeated attribute writes into a single event', () => {
    const harness: IRecordHarness = startRecording();
    const element: HTMLElement = globalThis.document.createElement('div');

    element.id = 'perf-coalesced';
    globalThis.document.body.appendChild(element);

    for (let index = 0; index < 200; index += 1) {
      element.setAttribute('data-tick', `${index}`);
    }

    const isTickAttribute = (event: eventWithTime): boolean => isAttributeMutation(event, 'data-tick');
    const hasTickEvent = (): boolean => harness.events.some(isTickAttribute);
    const verifyCoalesced = (): void => {
      harness.stop();
      element.remove();

      const tickEvents: eventWithTime[] = harness.events.filter(isTickAttribute);

      assert.strictEqual(tickEvents.length, 1);
      assert.strictEqual((tickEvents[0].data as Record<string, unknown>).newValue, '199');
    };

    return waitUntil(hasTickEvent, EVENT_TIMEOUT_MS).then(verifyCoalesced);
  });

  it('keeps processing cost bounded for huge added subtrees', () => {
    const harness: IRecordHarness = startRecording();
    const container: Element = buildLargeSubtree(5, 4_000_000);
    const cpuStart: NodeJS.CpuUsage = globalThis.process.cpuUsage();

    globalThis.document.body.appendChild(container);

    const hasAddedHtml = (): boolean => findHtmlEvent(harness.events, ADDED_HTML_PROPERTY) !== undefined;
    const verifyBoundedCpu = (): void => {
      const cpu: NodeJS.CpuUsage = globalThis.process.cpuUsage(cpuStart);
      const cpuMs: number = (cpu.user + cpu.system) / 1000;

      harness.stop();
      container.remove();

      // Serializing ~20MB of markup would take tens of milliseconds; the
      // bounded serializer stops at MAX_MUTATION_HTML_LENGTH characters.
      assert.ok(cpuMs < MAX_MUTATION_CPU_MS, `mutation processing used ${cpuMs}ms`);
    };

    return waitUntil(hasAddedHtml, EVENT_TIMEOUT_MS).then(verifyBoundedCpu);
  });

  it('yields to the main thread while draining a large mutation backlog', () => {
    const harness: IRecordHarness = startRecording();
    const container: HTMLElement = globalThis.document.createElement('section');
    const subtree: Element = buildLargeSubtree(10, 80);
    const totalRecords = APPEND_COUNT + 1;

    container.id = 'perf-backlog';
    globalThis.document.body.appendChild(container);

    for (let index = 0; index < APPEND_COUNT; index += 1) {
      container.appendChild(subtree.cloneNode(true));
    }

    const hasDrained = (): boolean => harness.events.length === totalRecords;
    const verifyBacklogYield = (): Promise<void> => {
      // Processing is chunked: the first timer tick sees only a slice of
      // the backlog, the rest is drained by later chunks.
      assert.ok(harness.events.length < totalRecords);

      return waitUntil(hasDrained, DRAIN_TIMEOUT_MS);
    };
    const verifyDrained = (): void => {
      harness.stop();

      assert.strictEqual(harness.events.length, totalRecords);
    };

    const checkpoint = (): Promise<void> => {
      return new Promise((resolve) => {
        globalThis.setTimeout((): void => resolve(verifyBacklogYield()), 0);
      });
    };

    return checkpoint().then(verifyDrained);
  });
});
