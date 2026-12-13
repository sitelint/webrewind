import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { EventType, sanitizeReplayEvents, type eventWithTime } from './index';
import './.test-helpers/setup';

const EXTERNAL_IMAGE_URL: string =
  'https://ccc2026-intdev.calcarcover.com/images/thumbs/0002147_california-customweave-custom-car-cover.jpeg';
const PAGE_URL: string = 'https://ccc2026-intdev.calcarcover.com/products/car-cover';
const PLACEHOLDER_IMAGE_PREFIX: string = 'data:image/gif;base64,';
const PLATFORM_ORIGIN: string = 'https://platform.example';

const readEvent = (events: Array<eventWithTime | string>, index: number): eventWithTime => {
  const event: eventWithTime | string | undefined = events[index];

  assert.ok(event !== undefined && typeof event === 'object');

  return event;
};

const readData = (event: eventWithTime): Record<string, unknown> => {
  const data: unknown = event.data;

  assert.ok(typeof data === 'object' && data !== null);

  return data as Record<string, unknown>;
};

const parseHtml = (html: string): DocumentFragment => {
  const template: HTMLTemplateElement = globalThis.document.createElement('template');

  template.innerHTML = html;

  return template.content;
};

const sanitizeSnapshot = (html: string, pageUrl: string, allowedOrigins: string[] = []): DocumentFragment => {
  const events: Array<eventWithTime | string> = sanitizeReplayEvents(
    [
      {
        data: { html },
        timestamp: 0,
        type: EventType.FullSnapshot
      }
    ],
    {
      allowedOrigins,
      baseUrl: pageUrl
    }
  );

  return parseHtml(readData(readEvent(events, 0)).html as string);
};

const queryImage = (root: ParentNode, selector: string): HTMLImageElement => {
  const element: Element | null = root.querySelector(selector);

  assert.ok(element !== null);

  return element as HTMLImageElement;
};

describe('sanitizeReplayEvents', () => {
  it('neutralizes cross-origin assets while keeping inline data and local fragments', () => {
    const html: string = `
      <html>
        <head>
          <link rel="stylesheet" href="https://cdn.example/style.css">
          <meta http-equiv="refresh" content="0;url=https://example.test/next">
          <style>
            @import url("https://cdn.example/font.css");
            body { background: url('./bg.png'); }
            .icon { mask: url(#icon); }
          </style>
        </head>
        <body>
          <img id="external" src="${EXTERNAL_IMAGE_URL}">
          <img id="relative" src="/Themes/CalCarCover/Content/images/bootstrap-icons.svg?v=1">
          <img id="inline" src="data:image/gif;base64,AAAA">
          <iframe src="https://example.test/frame"></iframe>
          <video id="video" src="https://example.test/video.mp4" poster="https://example.test/poster.jpg" autoplay></video>
          <a id="link" href="/relative/page">Page</a>
          <a id="javascript-link" href="javascript:alert(1)">Alert</a>
          <a id="obfuscated-link" href="java&#x0A;script:alert(1)">Obfuscated</a>
          <img id="handler" src="data:image/gif;base64,AAAA" onerror="alert(1)">
          <div id="styled" style="background-image: url('https://example.test/bg.png')"></div>
        </body>
      </html>`;
    const root: DocumentFragment = sanitizeSnapshot(html, PAGE_URL);
    const styleText: string = root.querySelector('style')?.textContent ?? '';

    assert.ok(queryImage(root, '#external').src.startsWith(PLACEHOLDER_IMAGE_PREFIX));
    assert.ok(queryImage(root, '#relative').src.startsWith(PLACEHOLDER_IMAGE_PREFIX));
    assert.strictEqual(queryImage(root, '#inline').getAttribute('src'), 'data:image/gif;base64,AAAA');
    assert.strictEqual(root.querySelector('link'), null);
    assert.strictEqual(root.querySelector('iframe'), null);
    assert.strictEqual(root.querySelector('meta[http-equiv="refresh"]'), null);
    assert.doesNotMatch(styleText, /@import/);
    assert.doesNotMatch(styleText, /cdn\.example/);
    assert.match(styleText, /url\(#icon\)/);

    const video: HTMLVideoElement = root.querySelector('#video') as HTMLVideoElement;

    assert.strictEqual(video.getAttribute('src'), null);
    assert.strictEqual(video.getAttribute('poster'), null);
    assert.strictEqual(video.getAttribute('autoplay'), null);
    assert.strictEqual(video.getAttribute('preload'), 'none');
    assert.strictEqual(
      (root.querySelector('#link') as HTMLAnchorElement).getAttribute('href'),
      'https://ccc2026-intdev.calcarcover.com/relative/page'
    );
    assert.strictEqual((root.querySelector('#javascript-link') as HTMLAnchorElement).getAttribute('href'), null);
    assert.strictEqual((root.querySelector('#obfuscated-link') as HTMLAnchorElement).getAttribute('href'), null);
    assert.strictEqual(queryImage(root, '#handler').getAttribute('onerror'), null);
    assert.match((root.querySelector('#styled') as HTMLElement).getAttribute('style') ?? '', /none/);
  });

  it('keeps relative allowed-origin assets as absolute URLs', () => {
    const root: DocumentFragment = sanitizeSnapshot(
      '<html><body><img id="logo" src="/assets/logo.png"></body></html>',
      `${PLATFORM_ORIGIN}/sites/issues`,
      [PLATFORM_ORIGIN]
    );

    assert.strictEqual(queryImage(root, '#logo').getAttribute('src'), `${PLATFORM_ORIGIN}/assets/logo.png`);
  });

  it('sanitizes added and removed child-list HTML identically', () => {
    const events: Array<eventWithTime | string> = sanitizeReplayEvents(
      [
        {
          data: {
            addedHtml: `<img src="${EXTERNAL_IMAGE_URL}">`,
            mutationType: 'childList',
            removedHtml: `<img src="${EXTERNAL_IMAGE_URL}">`,
            target: 'body'
          },
          timestamp: 10,
          type: EventType.IncrementalSnapshot
        }
      ],
      { baseUrl: PAGE_URL }
    );
    const data: Record<string, unknown> = readData(readEvent(events, 0));

    assert.strictEqual(data.addedHtml, data.removedHtml);
    assert.doesNotMatch(data.addedHtml as string, /ccc2026-intdev\.calcarcover\.com/);
  });

  it('sanitizes attribute mutations for images, styles and anchors', () => {
    const events: Array<eventWithTime | string> = sanitizeReplayEvents(
      [
        {
          data: {
            attributeName: 'src',
            mutationType: 'attributes',
            newValue: EXTERNAL_IMAGE_URL,
            target: 'html > body > img#hero'
          },
          timestamp: 10,
          type: EventType.IncrementalSnapshot
        },
        {
          data: {
            attributeName: 'style',
            mutationType: 'attributes',
            newValue: `background: url('${EXTERNAL_IMAGE_URL}')`,
            target: 'html > body > div#styled'
          },
          timestamp: 20,
          type: EventType.IncrementalSnapshot
        },
        {
          data: {
            attributeName: 'href',
            mutationType: 'attributes',
            newValue: '/relative/page',
            target: 'html > body > a#link'
          },
          timestamp: 30,
          type: EventType.IncrementalSnapshot
        }
      ],
      { baseUrl: PAGE_URL }
    );

    assert.ok((readData(readEvent(events, 0)).newValue as string).startsWith(PLACEHOLDER_IMAGE_PREFIX));
    assert.match(readData(readEvent(events, 1)).newValue as string, /none/);
    assert.strictEqual(readData(readEvent(events, 2)).newValue, 'https://ccc2026-intdev.calcarcover.com/relative/page');
  });

  it('does not mutate the recorded events and passes string events through', () => {
    const html: string = `<html><body><img src="${EXTERNAL_IMAGE_URL}"></body></html>`;
    const recorded: Array<eventWithTime | string> = [
      {
        data: { html },
        timestamp: 0,
        type: EventType.FullSnapshot
      },
      'raw-event'
    ];
    const sanitized: Array<eventWithTime | string> = sanitizeReplayEvents(recorded, { baseUrl: PAGE_URL });

    assert.strictEqual(readData(readEvent(recorded, 0)).html, html);
    assert.notStrictEqual(readData(readEvent(sanitized, 0)).html, html);
    assert.strictEqual(sanitized[1], 'raw-event');
  });
});
