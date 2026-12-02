import { record, Replayer } from './index';
import {
  EventType,
  IncrementalSource
} from './index';
import type {
  eventWithTime,
  recordOptions,
  playerConfig,
  SamplingStrategy
} from './index';
import './.test-helpers/setup';

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

describe('types', () => {
  it('record is a function', () => {
    assert.strictEqual(typeof record, 'function');
  });

  it('Replayer is a class', () => {
    assert.strictEqual(typeof Replayer, 'function');
    assert.ok(Replayer.prototype instanceof Object);
    assert.strictEqual(typeof Replayer.prototype.play, 'function');
    assert.strictEqual(typeof Replayer.prototype.pause, 'function');
    assert.strictEqual(typeof Replayer.prototype.resume, 'function');
    assert.strictEqual(typeof Replayer.prototype.destroy, 'function');
    assert.strictEqual(typeof Replayer.prototype.isPlaying, 'function');
  });

  it('type imports resolve without error', () => {
    // These are type-only imports that exist at compile time.
    // At runtime they are undefined, but the import statement itself
    // should not throw. This test verifies the module graph is valid.
    const event: eventWithTime = { type: 0 as EventType, timestamp: 0, data: null };
    const options: recordOptions = { emit: (): void => {}, recordDOM: false };
    const config: playerConfig = {
      blockClass: 'test',
      root: globalThis.document.body,
      showDebug: false,
      showWarning: false,
      speed: 1
    };
    const sampling: SamplingStrategy = { mousemove: 100, scroll: 150, input: 'last' };

    assert.strictEqual(event.type, 0);
    assert.strictEqual(event.timestamp, 0);
    assert.strictEqual(event.data, null);
    assert.strictEqual(typeof options.emit, 'function');
    assert.strictEqual(options.recordDOM, false);
    assert.strictEqual(config.blockClass, 'test');
    assert.strictEqual(config.speed, 1);
    assert.strictEqual(sampling.mousemove, 100);
    assert.strictEqual(sampling.input, 'last');
    assert.strictEqual(IncrementalSource.MouseMove, 0);
    assert.strictEqual(IncrementalSource.Scroll, 2);
  });
});
