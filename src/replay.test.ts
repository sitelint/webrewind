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
      globalThis.setTimeout((): void => {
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
      globalThis.setTimeout((): void => {
        assert.strictEqual(replayer.isPlaying(), false);
        replayer.destroy();
        container.remove();
        resolve();
      }, 50);
    });
  });

  it('renders the recorded full snapshot', () => {
    const container = globalThis.document.createElement('div');
    globalThis.document.body.appendChild(container);

    const events: eventWithTime[] = [
      {
        data: {
          backgroundColor: '#123456',
          html: `<html><head><style>body { color: red; }</style></head><body><h1 id="replay-title">Replay</h1></body></html>`,
          title: 'Replay',
          url: 'https://localhost/',
          viewport: { height: 600, width: 800 }
        },
        timestamp: 0,
        type: 2
      }
    ];

    const replayer = new Replayer(events, {
      root: container,
      speed: 1,
      showWarning: false,
      showDebug: false,
      blockClass: 'auditor-block'
    });

    replayer.play();

    return new Promise<void>((resolve) => {
      globalThis.setTimeout((): void => {
        const content: HTMLElement | ShadowRoot = replayer.wrapper.shadowRoot ?? replayer.wrapper;
        const title: Element | null = content.querySelector('#replay-title');

        assert.ok(title !== null);
        assert.strictEqual(title.textContent, 'Replay');
        assert.strictEqual(replayer.wrapper.style.backgroundColor, 'rgb(18, 52, 86)');

        replayer.destroy();
        container.remove();
        resolve();
      }, 50);
    });
  });

  it('applies attribute, child list, and character data mutations', () => {
    const container = globalThis.document.createElement('div');
    globalThis.document.body.appendChild(container);

    const events: eventWithTime[] = [
      {
        data: {
          html: `<html><body><div id="box" data-state="open"><span id="label">Old</span></div><ul id="list"></ul></body></html>`,
          title: 'Replay',
          url: 'https://localhost/',
          viewport: { height: 600, width: 800 }
        },
        timestamp: 0,
        type: 2
      },
      {
        data: {
          attributeName: 'data-state',
          mutationType: 'attributes',
          newValue: 'closed',
          target: 'html > body > div#box'
        },
        timestamp: 10,
        type: 3
      },
      {
        data: {
          addedHtml: '<li id="added">Added</li>',
          mutationType: 'childList',
          nextSibling: '',
          removedHtml: '',
          target: 'html > body > ul#list'
        },
        timestamp: 20,
        type: 3
      },
      {
        data: {
          mutationType: 'characterData',
          newValue: 'New',
          target: 'html > body > div#box > span#label'
        },
        timestamp: 30,
        type: 3
      }
    ];

    const replayer = new Replayer(events, {
      root: container,
      speed: 1,
      showWarning: false,
      showDebug: false,
      blockClass: 'auditor-block'
    });

    replayer.play();

    return new Promise<void>((resolve) => {
      globalThis.setTimeout((): void => {
        const content: HTMLElement | ShadowRoot = replayer.wrapper.shadowRoot ?? replayer.wrapper;
        const box: Element | null = content.querySelector('#box');
        const label: Element | null = content.querySelector('#label');
        const added: Element | null = content.querySelector('#added');

        assert.ok(box !== null);
        assert.strictEqual(box.getAttribute('data-state'), 'closed');
        assert.ok(label !== null);
        assert.strictEqual(label.textContent, 'New');
        assert.strictEqual(added?.textContent, 'Added');

        replayer.destroy();
        container.remove();
        resolve();
      }, 50);
    });
  });

  it('removes nodes recorded as removed children', () => {
    const container = globalThis.document.createElement('div');
    globalThis.document.body.appendChild(container);

    const events: eventWithTime[] = [
      {
        data: {
          html: `<html><body><ul id="list"><li id="removed">Gone</li></ul></body></html>`,
          title: 'Replay',
          url: 'https://localhost/',
          viewport: { height: 600, width: 800 }
        },
        timestamp: 0,
        type: 2
      },
      {
        data: {
          addedHtml: '',
          mutationType: 'childList',
          nextSibling: '',
          removedHtml: '<li id="removed">Gone</li>',
          target: 'html > body > ul#list'
        },
        timestamp: 10,
        type: 3
      }
    ];

    const replayer = new Replayer(events, {
      root: container,
      speed: 1,
      showWarning: false,
      showDebug: false,
      blockClass: 'auditor-block'
    });

    replayer.play();

    return new Promise<void>((resolve) => {
      globalThis.setTimeout((): void => {
        const content: HTMLElement | ShadowRoot = replayer.wrapper.shadowRoot ?? replayer.wrapper;

        assert.strictEqual(content.querySelector('#removed'), null);

        replayer.destroy();
        container.remove();
        resolve();
      }, 50);
    });
  });

  it('applies mutations with legacy unescaped selectors', () => {
    const container = globalThis.document.createElement('div');
    globalThis.document.body.appendChild(container);

    const events: eventWithTime[] = [
      {
        data: {
          html: `<html><body><div id="box" class="xl:row-start-3 m-2.5" data-state="open"></div></body></html>`,
          title: 'Replay',
          url: 'https://localhost/',
          viewport: { height: 600, width: 800 }
        },
        timestamp: 0,
        type: 2
      },
      {
        data: {
          attributeName: 'data-state',
          mutationType: 'attributes',
          newValue: 'closed',
          target: 'html.dark > body.header-static > div#box.xl:row-start-3.m-2.5'
        },
        timestamp: 10,
        type: 3
      }
    ];

    const replayer = new Replayer(events, {
      root: container,
      speed: 1,
      showWarning: false,
      showDebug: false,
      blockClass: 'auditor-block'
    });

    replayer.play();

    return new Promise<void>((resolve) => {
      globalThis.setTimeout((): void => {
        const content: HTMLElement | ShadowRoot = replayer.wrapper.shadowRoot ?? replayer.wrapper;
        const box: Element | null = content.querySelector('#box');

        assert.ok(box !== null);
        assert.strictEqual(box.getAttribute('data-state'), 'closed');

        replayer.destroy();
        container.remove();
        resolve();
      }, 50);
    });
  });
});
