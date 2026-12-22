import { record, type eventWithTime } from './index';
import './.test-helpers/setup';

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

describe('record', () => {
  it('returns an object with a stop function', () => {
    const events: eventWithTime[] = [];

    const result = record({
      emit: (event: eventWithTime): void => {
        events.push(event);
      },
      recordDOM: true
    });

    assert.ok(result !== undefined);
    assert.ok(typeof result!.stop === 'function');

    result!.stop();
  });

  it('emits a FullSnapshot event when recordDOM is true', () => {
    const events: eventWithTime[] = [];

    const result = record({
      emit: (event: eventWithTime): void => {
        events.push(event);
      },
      recordDOM: true
    });

    assert.ok(result !== undefined);
    result!.stop();

    assert.ok(events.length > 0);
    assert.strictEqual(events[0]!.type, 2); // EventType.FullSnapshot

    const snapshot: Record<string, unknown> = events[0]!.data as Record<string, unknown>;

    assert.strictEqual(typeof snapshot.backgroundColor, 'string');
  });

  it('stops emitting events after stop() is called', () => {
    const events: eventWithTime[] = [];

    const result = record({
      emit: (event: eventWithTime): void => {
        events.push(event);
      },
      recordDOM: false
    });

    const countBeforeStop = events.length;
    result!.stop();

    // Clicking after stop should not add events
    const clickEvent = new globalThis.Event('click');
    globalThis.document.dispatchEvent(clickEvent);

    assert.strictEqual(events.length, countBeforeStop);
  });

  it('accepts sampling options without throwing', () => {
    assert.doesNotThrow(() => {
      const result = record({
        emit: (): void => {
          // noop
        },
        recordDOM: false,
        sampling: {
          mousemove: 100,
          scroll: 150,
          input: 'last'
        }
      });

      assert.ok(result !== undefined);
      result!.stop();
    });
  });

  it('emits events with timestamp and data', () => {
    const events: eventWithTime[] = [];

    const result = record({
      emit: (event: eventWithTime): void => {
        events.push(event);
      },
      recordDOM: false
    });

    // Dispatch a click to generate an event
    const clickEvent = new globalThis.Event('click');
    Object.defineProperty(clickEvent, 'target', {
      value: globalThis.document.body,
      configurable: true
    });
    Object.defineProperty(clickEvent, 'clientX', { value: 100, configurable: true });
    Object.defineProperty(clickEvent, 'clientY', { value: 200, configurable: true });
    globalThis.document.dispatchEvent(clickEvent);

    result!.stop();

    assert.ok(events.length > 0);

    for (const event of events) {
      assert.ok(typeof event.timestamp === 'number');
      assert.ok(event.data !== undefined);
    }
  });

  it('records mutation selectors from root to target', () => {
    const events: eventWithTime[] = [];
    const result = record({
      emit: (event: eventWithTime): void => {
        events.push(event);
      },
      recordDOM: false
    });

    assert.ok(result !== undefined);

    const child = globalThis.document.createElement('div');

    child.id = 'selector-order-child';
    globalThis.document.body.appendChild(child);

    return new Promise<void>((resolve) => {
      globalThis.setTimeout((): void => {
        result.stop();
        child.remove();

        const childListEvent = events.find((event: eventWithTime): boolean => {
          return (
            event.type === 3 &&
            typeof event.data === 'object' &&
            event.data !== null &&
            (event.data as Record<string, unknown>).mutationType === 'childList'
          );
        });

        assert.ok(childListEvent !== undefined);

        const data: Record<string, unknown> = childListEvent.data as Record<string, unknown>;

        assert.strictEqual(data.target, 'html > body');

        resolve();
      }, 50);
    });
  });

  it('escapes special characters in recorded selectors', () => {
    const events: eventWithTime[] = [];
    const result = record({
      emit: (event: eventWithTime): void => {
        events.push(event);
      },
      recordDOM: false
    });

    assert.ok(result !== undefined);

    const child = globalThis.document.createElement('div');

    child.className = 'xl:row-start-3';
    child.id = 'escaped:child';
    globalThis.document.body.appendChild(child);
    child.setAttribute('data-state', 'open');

    return new Promise<void>((resolve) => {
      globalThis.setTimeout((): void => {
        result.stop();

        const attributeEvent = events.find((event: eventWithTime): boolean => {
          return (
            event.type === 3 &&
            typeof event.data === 'object' &&
            event.data !== null &&
            (event.data as Record<string, unknown>).mutationType === 'attributes'
          );
        });

        assert.ok(attributeEvent !== undefined);

        const data: Record<string, unknown> = attributeEvent.data as Record<string, unknown>;
        const selector: string = data.target as string;

        assert.ok(selector.includes('xl\\:row-start-3'));
        assert.strictEqual(globalThis.document.querySelector(selector), child);

        child.remove();
        resolve();
      }, 50);
    });
  });

  it('coalesces consecutive mutations of the same attribute into one event', () => {
    const events: eventWithTime[] = [];
    const result = record({
      emit: (event: eventWithTime): void => {
        events.push(event);
      },
      recordDOM: false
    });

    assert.ok(result !== undefined);

    const element = globalThis.document.createElement('div');

    element.id = 'coalesced-attribute';
    globalThis.document.body.appendChild(element);
    element.setAttribute('data-state', 'first');
    element.setAttribute('data-state', 'second');
    element.setAttribute('data-state', 'third');

    const isDataStateEvent = (event: eventWithTime): boolean => {
      if (event.type !== 3 || typeof event.data !== 'object' || event.data === null) {
        return false;
      }

      const data: Record<string, unknown> = event.data as Record<string, unknown>;

      return data.mutationType === 'attributes' && data.attributeName === 'data-state';
    };

    const verifyCoalescedEvents = (resolve: (value: void) => void): void => {
      result.stop();
      element.remove();

      const attributeEvents: eventWithTime[] = events.filter(isDataStateEvent);

      assert.strictEqual(attributeEvents.length, 1);
      assert.strictEqual((attributeEvents[0].data as Record<string, unknown>).newValue, 'third');

      resolve();
    };

    return new Promise<void>((resolve) => {
      globalThis.setTimeout((): void => verifyCoalescedEvents(resolve), 50);
    });
  });

  it('bounds the serialized html of large added subtrees', () => {
    const events: eventWithTime[] = [];
    const result = record({
      emit: (event: eventWithTime): void => {
        events.push(event);
      },
      recordDOM: false
    });

    assert.ok(result !== undefined);

    const container = globalThis.document.createElement('section');
    const filler = globalThis.document.createElement('span');

    filler.textContent = 'x'.repeat(10000);
    container.appendChild(filler);
    globalThis.document.body.appendChild(container);

    const hasAddedHtml = (event: eventWithTime): boolean => {
      if (event.type !== 3 || typeof event.data !== 'object' || event.data === null) {
        return false;
      }

      const data: Record<string, unknown> = event.data as Record<string, unknown>;
      const addedHtml: unknown = data.addedHtml;

      return data.mutationType === 'childList' && typeof addedHtml === 'string' && addedHtml.length > 0;
    };

    const verifyBoundedHtml = (resolve: (value: void) => void): void => {
      result.stop();
      container.remove();

      const childListEvent = events.find(hasAddedHtml);

      assert.ok(childListEvent !== undefined);

      const addedHtml: string = (childListEvent.data as Record<string, unknown>).addedHtml as string;

      assert.ok(addedHtml.length <= 4000);

      resolve();
    };

    return new Promise<void>((resolve) => {
      globalThis.setTimeout((): void => verifyBoundedHtml(resolve), 50);
    });
  });

  it('anchors selectors at the nearest unique id ancestor', () => {
    const events: eventWithTime[] = [];
    const result = record({
      emit: (event: eventWithTime): void => {
        events.push(event);
      },
      recordDOM: false
    });

    assert.ok(result !== undefined);

    const parent = globalThis.document.createElement('div');
    const child = globalThis.document.createElement('span');

    parent.id = 'anchor-parent';
    globalThis.document.body.appendChild(parent);
    parent.appendChild(child);
    child.setAttribute('data-state', 'open');

    const isAttributeEvent = (event: eventWithTime): boolean => {
      if (event.type !== 3 || typeof event.data !== 'object' || event.data === null) {
        return false;
      }

      return (event.data as Record<string, unknown>).mutationType === 'attributes';
    };

    const verifyAnchoredSelector = (resolve: (value: void) => void): void => {
      result.stop();
      parent.remove();

      const attributeEvent = events.find(isAttributeEvent);

      assert.ok(attributeEvent !== undefined);

      const data: Record<string, unknown> = attributeEvent.data as Record<string, unknown>;

      assert.strictEqual(data.target, '#anchor-parent > span');

      resolve();
    };

    return new Promise<void>((resolve) => {
      globalThis.setTimeout((): void => verifyAnchoredSelector(resolve), 50);
    });
  });

  it('uses the id attribute when the id property is shadowed by a named element', () => {
    const events: eventWithTime[] = [];
    const result = record({
      emit: (event: eventWithTime): void => {
        events.push(event);
      },
      recordDOM: false
    });

    assert.ok(result !== undefined);

    const form: HTMLFormElement = globalThis.document.createElement('form');

    form.id = 'shadowed-form';

    const control: HTMLInputElement = globalThis.document.createElement('input');

    form.appendChild(control);
    globalThis.document.body.appendChild(form);

    // Simulates DOM clobbering: in browsers a named form control shadows form.id.
    Object.defineProperty(form, 'id', {
      configurable: true,
      value: control
    });

    assert.notStrictEqual(typeof form.id, 'string');

    form.setAttribute('data-state', 'open');

    const verifyRecordedSelector = (resolve: (value: void) => void): void => {
      result.stop();

      const attributeEvent = events.find((event: eventWithTime): boolean => {
        return (
          event.type === 3 &&
          typeof event.data === 'object' &&
          event.data !== null &&
          (event.data as Record<string, unknown>).mutationType === 'attributes'
        );
      });

      assert.ok(attributeEvent !== undefined);

      const data: Record<string, unknown> = attributeEvent.data as Record<string, unknown>;
      const selector: string = data.target as string;

      assert.ok(selector.includes('#shadowed-form'));
      assert.strictEqual(globalThis.document.querySelector(selector), form);

      form.remove();
      resolve();
    };

    return new Promise<void>((resolve) => {
      globalThis.setTimeout((): void => verifyRecordedSelector(resolve), 50);
    });
  });

  it('falls back to timer scheduling when requestIdleCallback is unavailable', () => {
    const events: eventWithTime[] = [];
    const idleCallback: typeof globalThis.requestIdleCallback = globalThis.requestIdleCallback;
    const scheduler: typeof globalThis.scheduler = globalThis.scheduler;

    Object.defineProperty(globalThis, 'requestIdleCallback', {
      configurable: true,
      value: undefined,
      writable: true
    });

    Object.defineProperty(globalThis, 'scheduler', {
      configurable: true,
      value: undefined,
      writable: true
    });

    const restoreGlobals = (): void => {
      Object.defineProperty(globalThis, 'requestIdleCallback', {
        configurable: true,
        value: idleCallback,
        writable: true
      });

      Object.defineProperty(globalThis, 'scheduler', {
        configurable: true,
        value: scheduler,
        writable: true
      });
    };

    const result = record({
      emit: (event: eventWithTime): void => {
        events.push(event);
      },
      recordDOM: false
    });

    assert.ok(result !== undefined);

    const element = globalThis.document.createElement('div');

    globalThis.document.body.appendChild(element);
    element.setAttribute('data-fallback', 'timer');

    const isAttributeEvent = (event: eventWithTime): boolean => {
      return (
        event.type === 3 &&
        typeof event.data === 'object' &&
        event.data !== null &&
        (event.data as Record<string, unknown>).mutationType === 'attributes'
      );
    };

    const verifyFallbackEvent = (resolve: (value: void) => void): void => {
      try {
        result.stop();
        element.remove();

        assert.ok(events.find(isAttributeEvent) !== undefined);
        resolve();
      } finally {
        restoreGlobals();
      }
    };

    return new Promise<void>((resolve) => {
      globalThis.setTimeout((): void => verifyFallbackEvent(resolve), 50);
    });
  });

  it('uses background scheduler tasks when requestIdleCallback is unavailable', () => {
    const events: eventWithTime[] = [];
    const idleCallback: typeof globalThis.requestIdleCallback = globalThis.requestIdleCallback;
    const scheduler: typeof globalThis.scheduler = globalThis.scheduler;
    let postTaskCalls = 0;

    Object.defineProperty(globalThis, 'requestIdleCallback', {
      configurable: true,
      value: undefined,
      writable: true
    });

    Object.defineProperty(globalThis, 'scheduler', {
      configurable: true,
      value: {
        postTask: (callback: () => void): Promise<void> => {
          postTaskCalls += 1;
          globalThis.setTimeout(callback, 0);

          return Promise.resolve();
        }
      },
      writable: true
    });

    const restoreGlobals = (): void => {
      Object.defineProperty(globalThis, 'requestIdleCallback', {
        configurable: true,
        value: idleCallback,
        writable: true
      });

      Object.defineProperty(globalThis, 'scheduler', {
        configurable: true,
        value: scheduler,
        writable: true
      });
    };

    const result = record({
      emit: (event: eventWithTime): void => {
        events.push(event);
      },
      recordDOM: false
    });

    assert.ok(result !== undefined);

    const element = globalThis.document.createElement('div');

    globalThis.document.body.appendChild(element);
    element.setAttribute('data-fallback', 'scheduler');

    const isAttributeEvent = (event: eventWithTime): boolean => {
      return (
        event.type === 3 &&
        typeof event.data === 'object' &&
        event.data !== null &&
        (event.data as Record<string, unknown>).mutationType === 'attributes'
      );
    };

    const verifyScheduledEvent = (resolve: (value: void) => void): void => {
      try {
        result.stop();
        element.remove();

        assert.ok(postTaskCalls > 0);
        assert.ok(events.find(isAttributeEvent) !== undefined);
        resolve();
      } finally {
        restoreGlobals();
      }
    };

    return new Promise<void>((resolve) => {
      globalThis.setTimeout((): void => verifyScheduledEvent(resolve), 50);
    });
  });
});
