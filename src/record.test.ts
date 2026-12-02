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
});
