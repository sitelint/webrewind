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
import { Replayer } from '@sitelint/webrewind';

const replayer = new Replayer(events, {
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

### `class Replayer`

- `constructor(events: eventWithTime[], config: ReplayerConfig)`
- `play(): void`
- `pause(): void`
- `resume(): void`
- `destroy(): void`
- `isPlaying(): boolean`
- `wrapper: HTMLElement`

## License

MPL-2.0
