# @sitelint/webrewind

Independent record-and-replay library for the web. Captures DOM mutations and user interactions into a compact JSON event stream, then replays them in a viewer for session replay and bug reproduction.

## Install

```bash
npm install @sitelint/webrewind
```

## Usage

### Record (in the page being audited)

```ts
import { record } from '@sitelint/webrewind';

const stop = record({
  emit: (event) => {
    // send event to your ring buffer / issue store
    console.log(event.type, event.timestamp, event.data);
  },
  recordDOM: true,
  sampling: { mousemove: 100, scroll: 150, input: 'last' }
});

// later: stop recording
stop();
```

### Replay (in the issue detail viewer)

```ts
import { Replayer, sanitizeReplayEvents } from '@sitelint/webrewind';

// Keep only resources the viewer can load without a CSP violation.
const safeEvents = sanitizeReplayEvents(events, {
  allowedOrigins: [globalThis.location.origin],
  baseUrl: recordedPageUrl
});

const replayer = new Replayer(safeEvents, {
  root: document.querySelector('#replayContainer'),
  speed: 1,
  showWarning: false,
  showDebug: false,
  blockClass: 'auditor-block'
});

replayer.play();
replayer.destroy(); // cleanup
```

## API

### `record(options)`

Starts recording. Returns `stopRecording(): void`.

Mutation records are queued in memory and drained in `requestIdleCallback` slices using `deadline.timeRemaining()`, capped at 8 ms per slice. A `{ timeout: 1000 }` guarantees the backlog still drains when the page never idles, and `stopRecording()` cancels pending idle work. Where `requestIdleCallback` is unavailable, processing uses `scheduler.postTask` with `'background'` priority when supported, and `setTimeout` otherwise.

### `class Replayer`

- `constructor(events: eventWithTime[], config: ReplayerConfig)`
- `play(): void`
- `pause(): void`
- `resume(): void`
- `destroy(): void`
- `isPlaying(): boolean`
- `wrapper: HTMLElement`

### `sanitizeReplayEvents(events, options?)`

Returns a sanitized copy of the recorded events: relative asset URLs are resolved against the recorded page, assets from `allowedOrigins` are kept, and every other external resource is neutralized before replay. Event-handler and `javascript:` attributes are removed, and the input array is not mutated.

Options:

- `allowedOrigins` — origins whose assets may load (default: none)
- `baseUrl` — URL of the recorded page, used to resolve relative paths (default: current location)
- `blockedImageUrl` — image shown in place of a blocked image (default: transparent GIF)

## License

MPL-2.0
