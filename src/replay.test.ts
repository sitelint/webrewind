import { Replayer, type eventWithTime } from './index';
import './.test-helpers/setup';

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

const sampleEvents: eventWithTime[] = [
  { type: 2, timestamp: 0, data: { html: '<html></html>', title: 'Test', url: 'https://localhost/', viewport: { width: 800, height: 600 } } },
  { type: 3, timestamp: 100, data: { source: 1, type: 'click', target: 'body', clientX: 100, clientY: 200 } }
];

describe('Replayer', () => {
  it('constructs and creates a wrapper element', () => {
    const container = globalThis.document.createElement('div');
    globalThis.document.body.appendChild(container);

    const replayer = new Replayer(sampleEvents, {
      root: container,
      speed: 1,
      showWarning: false,
      showDebug: false,
      blockClass: 'auditor-block'
    });

    assert.ok(replayer.wrapper instanceof HTMLElement);
    assert.strictEqual(replayer.wrapper.parentElement, container);
    assert.strictEqual(replayer.isPlaying(), false);

    replayer.destroy();
    container.remove();
  });

  it('play() sets isPlaying to true', () => {
    const container = globalThis.document.createElement('div');
    globalThis.document.body.appendChild(container);

    const replayer = new Replayer(sampleEvents, {
      root: container,
      speed: 1,
      showWarning: false,
      showDebug: false,
      blockClass: 'auditor-block'
    });

    replayer.play();
    assert.strictEqual(replayer.isPlaying(), true);

    replayer.destroy();
    container.remove();
  });

  it('pause() sets isPlaying to false', () => {
    const container = globalThis.document.createElement('div');
    globalThis.document.body.appendChild(container);

    const replayer = new Replayer(sampleEvents, {
      root: container,
      speed: 1,
      showWarning: false,
      showDebug: false,
      blockClass: 'auditor-block'
    });

    replayer.play();
    assert.strictEqual(replayer.isPlaying(), true);

    replayer.pause();
    assert.strictEqual(replayer.isPlaying(), false);

    replayer.destroy();
    container.remove();
  });

  it('destroy() removes wrapper from DOM', () => {
    const container = globalThis.document.createElement('div');
    globalThis.document.body.appendChild(container);

    const replayer = new Replayer(sampleEvents, {
      root: container,
      speed: 1,
      showWarning: false,
      showDebug: false,
      blockClass: 'auditor-block'
    });

    replayer.destroy();

    assert.strictEqual(replayer.wrapper.parentElement, null);
    assert.strictEqual(replayer.isPlaying(), false);
    assert.strictEqual(container.children.length, 0);

    container.remove();
  });

  it('on/off event handlers work', () => {
    const container = globalThis.document.createElement('div');
    globalThis.document.body.appendChild(container);

    const replayer = new Replayer(sampleEvents, {
      root: container,
      speed: 1,
      showWarning: false,
      showDebug: false,
      blockClass: 'auditor-block'
    });

    let startCalled = false;
    let _finishCalled = false;

    const startHandler = (): void => {
      startCalled = true;
    };

    const finishHandler = (): void => {
      _finishCalled = true;
    };

    replayer.on('start', startHandler);
    replayer.on('finish', finishHandler);

    replayer.play();

    // Wait a tick for events to process
    return new Promise<void>((resolve) => {
      setTimeout((): void => {
        replayer.off('start', startHandler);
        replayer.off('finish', finishHandler);

        assert.strictEqual(startCalled, true);

        replayer.destroy();
        container.remove();
        resolve();
      }, 50);
    });
  });

  it('handles empty events array', () => {
    const container = globalThis.document.createElement('div');
    globalThis.document.body.appendChild(container);

    const replayer = new Replayer([], {
      root: container,
      speed: 1,
      showWarning: false,
      showDebug: false,
      blockClass: 'auditor-block'
    });

    replayer.play();

    return new Promise<void>((resolve) => {
      setTimeout((): void => {
        assert.strictEqual(replayer.isPlaying(), false);
        replayer.destroy();
        container.remove();
        resolve();
      }, 50);
    });
  });
});
