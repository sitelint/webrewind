import { JSDOM, type DOMWindow } from 'jsdom';

const dom = new JSDOM('', {
  contentType: 'text/html',
  url: 'https://localhost/'
});

const domWindow = dom.window as DOMWindow & typeof globalThis;

Object.defineProperty(globalThis, 'window', {
  configurable: true,
  value: domWindow,
  writable: true
});

Object.defineProperty(globalThis, 'document', {
  configurable: true,
  value: domWindow.document,
  writable: true
});

Object.defineProperty(globalThis, 'addEventListener', {
  configurable: true,
  value: domWindow.addEventListener.bind(domWindow),
  writable: true
});

Object.defineProperty(globalThis, 'removeEventListener', {
  configurable: true,
  value: domWindow.removeEventListener.bind(domWindow),
  writable: true
});

Object.defineProperty(globalThis, 'dispatchEvent', {
  configurable: true,
  value: domWindow.dispatchEvent.bind(domWindow),
  writable: true
});

Object.defineProperty(globalThis, 'Event', {
  configurable: true,
  value: domWindow.Event,
  writable: true
});

Object.defineProperty(globalThis, 'MutationObserver', {
  configurable: true,
  value: domWindow.MutationObserver,
  writable: true
});

Object.defineProperty(globalThis, 'requestAnimationFrame', {
  configurable: true,
  value: (cb: (time: number) => void): number => {
    return globalThis.setTimeout((): void => cb(0), 0) as unknown as number;
  },
  writable: true
});

Object.defineProperty(globalThis, 'cancelAnimationFrame', {
  configurable: true,
  value: (id: number): void => {
    globalThis.clearTimeout(id);
  },
  writable: true
});

const IDLE_CALLBACK_BUDGET_MS = 8;

const runIdleCallback = (callback: (deadline: IdleDeadline) => void): void => {
  const deadlineStart: number = globalThis.Date.now();

  callback({
    didTimeout: false,
    timeRemaining: (): number => {
      return Math.max(0, IDLE_CALLBACK_BUDGET_MS - (globalThis.Date.now() - deadlineStart));
    }
  });
};

Object.defineProperty(globalThis, 'requestIdleCallback', {
  configurable: true,
  value: (callback: (deadline: IdleDeadline) => void): number => {
    return globalThis.setTimeout((): void => runIdleCallback(callback), 0) as unknown as number;
  },
  writable: true
});

Object.defineProperty(globalThis, 'cancelIdleCallback', {
  configurable: true,
  value: (handle: number): void => {
    globalThis.clearTimeout(handle);
  },
  writable: true
});

Object.defineProperty(globalThis, 'getComputedStyle', {
  configurable: true,
  value: domWindow.getComputedStyle.bind(domWindow),
  writable: true
});

Object.defineProperty(globalThis, 'ShadowRoot', {
  configurable: true,
  value: domWindow.ShadowRoot,
  writable: true
});

Object.defineProperty(globalThis, 'HTMLElement', {
  configurable: true,
  value: domWindow.HTMLElement,
  writable: true
});

Object.defineProperty(globalThis, 'Element', {
  configurable: true,
  value: domWindow.Element,
  writable: true
});

Object.defineProperty(globalThis, 'HTMLInputElement', {
  configurable: true,
  value: domWindow.HTMLInputElement,
  writable: true
});

Object.defineProperty(globalThis, 'location', {
  configurable: true,
  value: domWindow.location,
  writable: true
});

Object.defineProperty(globalThis, 'Node', {
  configurable: true,
  value: domWindow.Node,
  writable: true
});

Object.defineProperty(globalThis, 'DOMRect', {
  configurable: true,
  value: domWindow.DOMRect,
  writable: true
});
