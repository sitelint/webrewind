import { EventType, type eventWithTime } from './types';

const ATTRIBUTE_HREF: string = 'href';
const ATTRIBUTE_POSTER: string = 'poster';
const ATTRIBUTE_SRC: string = 'src';
const ATTRIBUTE_SRCSET: string = 'srcset';
const ATTRIBUTE_STYLE: string = 'style';
const CSS_BLOCKED_URL_VALUE: string = 'none';
const CSS_URL_TOKEN: string = 'url(';
const DATA_URL_PREFIX: string = 'data:';
const DEFAULT_BASE_URL: string = 'http://localhost/';
const DEFAULT_BLOCKED_IMAGE_URL: string = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==';
const FRAGMENT_PREFIX: string = '#';
const MUTATION_TYPE_ATTRIBUTES: string = 'attributes';
const MUTATION_TYPE_CHILD_LIST: string = 'childList';
const TAG_ANCHOR: string = 'a';
const TAG_AREA: string = 'area';
const TAG_IMAGE: string = 'img';
const CSS_IMPORT_PATTERN: RegExp = /@import[^;]*;?/gi;
const CSS_URL_PATTERN: RegExp = /url\(\s*['"]?([^'")]*)['"]?\s*\)/gi;
const SELECTOR_TAG_PATTERN: RegExp = /^[a-zA-Z][\w-]*/;
const WHITESPACE_PATTERN: RegExp = /\s+/g;

// Resource-loading elements are dropped because a replay runs inside the
// viewer document: their external URLs would be blocked by its CSP anyway.
const REMOVED_ELEMENT_TAGS: Set<string> = new Set<string>([
  'applet',
  'base',
  'embed',
  'frame',
  'frameset',
  'iframe',
  'link',
  'object',
  'script'
]);

const RESOURCE_URL_ATTRIBUTES: Set<string> = new Set<string>([
  'background',
  'data',
  ATTRIBUTE_HREF,
  'manifest',
  'ping',
  ATTRIBUTE_POSTER,
  ATTRIBUTE_SRC,
  ATTRIBUTE_SRCSET,
  'xlink:href'
]);

export interface sanitizeReplayOptions {
  /** Origins whose assets may load, e.g. `['https://app.example.com']`. Default: none. */
  allowedOrigins?: string[];
  /** URL of the recorded page, used to resolve relative asset paths. */
  baseUrl?: string;
  /** Image shown in place of a blocked image. */
  blockedImageUrl?: string;
}

interface sanitizeContext {
  allowedOrigins: Set<string>;
  baseUrl: URL;
  blockedImageUrl: string;
}

const getTagName = (element: Element): string => {
  return element.tagName.toLowerCase();
};

const readRecord = (value: unknown): Record<string, unknown> | null => {
  if (typeof value !== 'object' || value === null) {
    return null;
  }

  return value as Record<string, unknown>;
};

const readString = (record: Record<string, unknown>, key: string): string | null => {
  const value: unknown = record[key];

  return typeof value === 'string' && value.length > 0 ? value : null;
};

const resolveUrl = (value: string, baseUrl: URL): URL | null => {
  try {
    return new globalThis.URL(value, baseUrl);
  } catch (error) {
    console.error('[webrewind.sanitize] Invalid URL', value, error);

    return null;
  }
};

const normalizeOrigin = (origin: string): string | null => {
  const resolved: URL | null = resolveUrl(origin, new globalThis.URL(DEFAULT_BASE_URL));

  return resolved === null ? null : resolved.origin;
};

const collectAllowedOrigin = (origins: Set<string>, origin: string): void => {
  const normalized: string | null = normalizeOrigin(origin);

  if (normalized !== null) {
    origins.add(normalized);
  }
};

const resolveBaseUrl = (baseUrl: string | undefined): URL => {
  const currentHref: string =
    typeof globalThis.location === 'object' && globalThis.location !== null ? globalThis.location.href : '';
  const candidate: string = typeof baseUrl === 'string' && baseUrl.length > 0 ? baseUrl : currentHref;
  const resolved: URL | null = resolveUrl(candidate, new globalThis.URL(DEFAULT_BASE_URL));

  return resolved === null ? new globalThis.URL(DEFAULT_BASE_URL) : resolved;
};

const isHttpUrl = (url: URL): boolean => {
  return url.protocol === 'http:' || url.protocol === 'https:';
};

const isAllowedResourceUrl = (url: URL, context: sanitizeContext): boolean => {
  return isHttpUrl(url) && context.allowedOrigins.has(url.origin);
};

/**
 * Keeps only URLs the viewer document can load without a CSP violation:
 * inline data URIs, local fragments, and assets from an allowed origin.
 */
const sanitizeResourceUrl = (value: string | null, context: sanitizeContext): string | null => {
  if (value === null) {
    return null;
  }

  const trimmed: string = value.trim();

  if (trimmed.length === 0) {
    return null;
  }

  if (trimmed.startsWith(DATA_URL_PREFIX) || trimmed.startsWith(FRAGMENT_PREFIX)) {
    return trimmed;
  }

  const resolved: URL | null = resolveUrl(trimmed, context.baseUrl);

  if (resolved === null) {
    return null;
  }

  return isAllowedResourceUrl(resolved, context) ? resolved.href : null;
};

const resolveNavigableUrl = (value: string, context: sanitizeContext): string | null => {
  if (value.startsWith(FRAGMENT_PREFIX)) {
    return value;
  }

  const resolved: URL | null = resolveUrl(value, context.baseUrl);

  if (resolved === null) {
    return null;
  }

  const isNavigable: boolean = isHttpUrl(resolved) || resolved.protocol === 'mailto:';

  return isNavigable ? resolved.href : null;
};

const sanitizeCss = (css: string, context: sanitizeContext): string => {
  const withoutImports: string = css.replace(CSS_IMPORT_PATTERN, '');

  const replaceUrl = (match: string, rawUrl: string): string => {
    const trimmed: string = rawUrl.trim();

    if (trimmed.startsWith(DATA_URL_PREFIX) || trimmed.startsWith(FRAGMENT_PREFIX)) {
      return match;
    }

    const safeUrl: string | null = sanitizeResourceUrl(trimmed, context);

    // `none` never triggers a fetch in any CSS url() context (image, font,
    // filter, mask, ...), unlike a data: URI which some directives reject.
    return safeUrl === null ? CSS_BLOCKED_URL_VALUE : `url("${safeUrl}")`;
  };

  return withoutImports.replace(CSS_URL_PATTERN, replaceUrl);
};

const readSelectorTag = (selector: string | null): string | null => {
  if (selector === null || selector.length === 0) {
    return null;
  }

  const segments: string[] = selector.split('>');
  const lastSegment: string = (segments.at(-1) ?? '').trim();
  const match: RegExpMatchArray | null = lastSegment.match(SELECTOR_TAG_PATTERN);

  return match === null ? null : match[0].toLowerCase();
};

const sanitizeAttributes = (element: Element, context: sanitizeContext): void => {
  const attributeNames: string[] = Array.from(element.attributes, (attribute: Attr): string => attribute.name);

  const sanitizeAttribute = (name: string): void => {
    const value: string | null = element.getAttribute(name);

    if (value === null) {
      return;
    }

    const normalizedName: string = name.toLowerCase();
    // Strip whitespace so `java\nscript:` is caught too.
    const normalizedValue: string = value.replace(WHITESPACE_PATTERN, '').toLowerCase();

    // Event handlers and javascript: URLs execute recorded content in the
    // viewer origin; the replay only ever needs to render it.
    if (normalizedName.startsWith('on') || normalizedValue.startsWith('javascript:')) {
      element.removeAttribute(name);

      return;
    }

    if (name === ATTRIBUTE_STYLE || value.includes(CSS_URL_TOKEN)) {
      element.setAttribute(name, sanitizeCss(value, context));

      return;
    }

    if (RESOURCE_URL_ATTRIBUTES.has(name) === false) {
      return;
    }

    const tagName: string = getTagName(element);

    // Anchor and area hrefs navigate instead of loading a resource.
    if (name === ATTRIBUTE_HREF && (tagName === TAG_ANCHOR || tagName === TAG_AREA)) {
      return;
    }

    if (name === ATTRIBUTE_SRCSET) {
      element.removeAttribute(name);

      return;
    }

    const safeUrl: string | null = sanitizeResourceUrl(value, context);

    if (safeUrl === null) {
      element.removeAttribute(name);

      return;
    }

    element.setAttribute(name, safeUrl);
  };

  attributeNames.forEach(sanitizeAttribute);
};

const sanitizeImage = (element: Element, context: sanitizeContext): void => {
  const source: string | null = element.getAttribute(ATTRIBUTE_SRC);

  element.removeAttribute(ATTRIBUTE_SRCSET);

  if (source === null) {
    return;
  }

  const safeSource: string | null = sanitizeResourceUrl(source, context);

  element.setAttribute(ATTRIBUTE_SRC, safeSource === null ? context.blockedImageUrl : safeSource);
};

const sanitizeMedia = (element: Element): void => {
  // Media is dropped entirely: viewers rarely allow more than self/blob media.
  element.removeAttribute('autoplay');
  element.removeAttribute(ATTRIBUTE_POSTER);
  element.removeAttribute(ATTRIBUTE_SRC);
  element.removeAttribute(ATTRIBUTE_SRCSET);
  element.setAttribute('preload', 'none');
};

const sanitizeMediaSource = (element: Element): void => {
  element.removeAttribute(ATTRIBUTE_SRC);
  element.removeAttribute(ATTRIBUTE_SRCSET);
};

const sanitizeLink = (element: Element, context: sanitizeContext): void => {
  const href: string | null = element.getAttribute(ATTRIBUTE_HREF);

  if (href === null) {
    return;
  }

  const safeHref: string | null = resolveNavigableUrl(href, context);

  if (safeHref === null) {
    element.removeAttribute(ATTRIBUTE_HREF);

    return;
  }

  element.setAttribute(ATTRIBUTE_HREF, safeHref);
};

const sanitizeElement = (element: Element, context: sanitizeContext): void => {
  const tagName: string = getTagName(element);

  if (REMOVED_ELEMENT_TAGS.has(tagName)) {
    element.remove();

    return;
  }

  if (tagName === 'meta') {
    const httpEquiv: string = (element.getAttribute('http-equiv') ?? '').toLowerCase();

    if (httpEquiv === 'content-security-policy' || httpEquiv === 'refresh') {
      element.remove();

      return;
    }
  }

  if (tagName === TAG_IMAGE || (tagName === 'input' && element.getAttribute('type') === 'image')) {
    sanitizeImage(element, context);
  }

  if (tagName === 'style') {
    element.textContent = sanitizeCss(element.textContent ?? '', context);
  }

  sanitizeAttributes(element, context);

  if (tagName === 'audio' || tagName === 'video') {
    sanitizeMedia(element);
  }

  if (tagName === 'source' || tagName === 'track') {
    sanitizeMediaSource(element);
  }

  if (tagName === TAG_ANCHOR || tagName === TAG_AREA) {
    sanitizeLink(element, context);
  }
};

const sanitizeTree = (root: ParentNode, context: sanitizeContext): void => {
  const elements: Element[] = Array.from(root.querySelectorAll('*'));

  const sanitize = (element: Element): void => {
    sanitizeElement(element, context);
  };

  elements.forEach(sanitize);
};

const sanitizeHtml = (html: string, context: sanitizeContext): string => {
  const template: HTMLTemplateElement = globalThis.document.createElement('template');

  template.innerHTML = html;
  sanitizeTree(template.content, context);

  return template.innerHTML;
};

const sanitizeChildListMutation = (
  data: Record<string, unknown>,
  context: sanitizeContext
): Record<string, unknown> => {
  const nextData: Record<string, unknown> = { ...data };
  const addedHtml: string | null = readString(data, 'addedHtml');
  const removedHtml: string | null = readString(data, 'removedHtml');

  if (addedHtml !== null) {
    nextData.addedHtml = sanitizeHtml(addedHtml, context);
  }

  // removedHtml is matched against the already-sanitized DOM, so it must go
  // through the same transformation as addedHtml.
  if (removedHtml !== null) {
    nextData.removedHtml = sanitizeHtml(removedHtml, context);
  }

  return nextData;
};

const sanitizeAttributeMutation = (
  data: Record<string, unknown>,
  context: sanitizeContext
): Record<string, unknown> => {
  const attributeName: string | null = readString(data, 'attributeName');
  const newValue: string | null = readString(data, 'newValue');

  if (attributeName === null || newValue === null) {
    return data;
  }

  const target: string | null = readString(data, 'target');
  const tagName: string | null = readSelectorTag(target);
  let safeValue: string | null = newValue;

  if (attributeName === ATTRIBUTE_STYLE || newValue.includes(CSS_URL_TOKEN)) {
    safeValue = sanitizeCss(newValue, context);
  } else if (attributeName === ATTRIBUTE_SRCSET) {
    safeValue = null;
  } else if (RESOURCE_URL_ATTRIBUTES.has(attributeName)) {
    if (attributeName === ATTRIBUTE_HREF && (tagName === TAG_ANCHOR || tagName === TAG_AREA)) {
      safeValue = resolveNavigableUrl(newValue, context);
    } else {
      safeValue = sanitizeResourceUrl(newValue, context);
    }

    if (safeValue === null && tagName === TAG_IMAGE) {
      safeValue = context.blockedImageUrl;
    }
  }

  return { ...data, newValue: safeValue };
};

const sanitizeIncrementalData = (data: Record<string, unknown>, context: sanitizeContext): Record<string, unknown> => {
  const mutationType: string | null = readString(data, 'mutationType');

  if (mutationType === MUTATION_TYPE_CHILD_LIST) {
    return sanitizeChildListMutation(data, context);
  }

  if (mutationType === MUTATION_TYPE_ATTRIBUTES) {
    return sanitizeAttributeMutation(data, context);
  }

  return data;
};

const sanitizeEvent = (event: eventWithTime | string, context: sanitizeContext): eventWithTime | string => {
  if (typeof event === 'string') {
    return event;
  }

  const data: Record<string, unknown> | null = readRecord(event.data);

  if (data === null) {
    return event;
  }

  if (event.type === EventType.FullSnapshot) {
    const html: string | null = readString(data, 'html');

    if (html === null) {
      return event;
    }

    return { ...event, data: { ...data, html: sanitizeHtml(html, context) } };
  }

  if (event.type !== EventType.IncrementalSnapshot) {
    return event;
  }

  return { ...event, data: sanitizeIncrementalData(data, context) };
};

/**
 * Prepares recorded replay events for playback inside a viewer document:
 * relative asset URLs are resolved against the recorded page, assets from
 * `allowedOrigins` are kept, and every other resource is neutralized so the
 * replay cannot trigger CSP violations or 404s against the viewer origin.
 */
export const sanitizeReplayEvents = (
  events: Array<eventWithTime | string>,
  options?: sanitizeReplayOptions
): Array<eventWithTime | string> => {
  const allowedOrigins: Set<string> = new Set<string>();

  (options?.allowedOrigins ?? []).forEach((origin: string): void => {
    collectAllowedOrigin(allowedOrigins, origin);
  });

  const context: sanitizeContext = {
    allowedOrigins,
    baseUrl: resolveBaseUrl(options?.baseUrl),
    blockedImageUrl:
      typeof options?.blockedImageUrl === 'string' && options.blockedImageUrl.length > 0
        ? options.blockedImageUrl
        : DEFAULT_BLOCKED_IMAGE_URL
  };

  const sanitize = (event: eventWithTime | string): eventWithTime | string => {
    return sanitizeEvent(event, context);
  };

  return events.map(sanitize);
};
