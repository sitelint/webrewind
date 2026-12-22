# AGENTS.MD

## Project

@sitelint/webrewind — independent record-and-replay library for the web. Records DOM mutations + user interactions into a compact JSON event stream, replays it in a viewer for runtime issue reproduction. TypeScript, ESM (`"type": "module"`), builds to `dist/` with `tsc` (no bundler).

Provides two public APIs:

| Export | Purpose |
|--------|---------|
| `record(options)` | Start recording DOM mutations + interactions into a ring buffer. Returns a `stop` function. |
| `Replayer` | Class that replays recorded events into a container element. |

## Structure

Single package:

| Directory | Role | Entry | Build output |
|-----------|------|-------|--------------|
| `src/` | TypeScript sources | `src/index.ts` | `dist/index.js` + declarations |
| `src/types.ts` | Shared types (eventWithTime, playerConfig, recordOptions) | — | `dist/types.js` + declarations |
| `src/record.ts` | Record implementation — DOM mutation + interaction capture | — | `dist/record.js` + declarations |
| `src/replay.ts` | Replayer implementation — replay events into DOM container | — | `dist/replay.js` + declarations |

`tsconfig.json` compiles `src/*.ts` → `dist/` (JS + `.d.ts` + source maps). `dist/` is generated output — do not hand-edit.

## Commands

```bash
npm run build     # tsc
npm run check     # tsc --noEmit
npm run lint      # markdownlint + oxlint --fix + dpdm
npm test          # node:test unit + integration tests
npm run test:perf # performance regression tests for mutation recording
```

## Public API

### record(options)

Starts recording DOM mutations + user interactions. Calls `emit(event)` for each captured event.

Options:

- `emit(event, isCheckout?)` — callback receiving each `eventWithTime` event
- `recordDOM` — whether to record initial DOM snapshot (default true)
- `sampling` — optional sampling strategy to cap mousemove/scroll events

Returns a `stopRecording()` function that stops recording and releases observers.

Event shape:

```ts
interface eventWithTime {
  type: number;           // EventType enum value
  timestamp: number;      // relative timestamp in ms
  data: unknown;          // event-specific payload
}
```

### Replayer

Class that replays recorded events into a container.

```ts
new Replayer(events, config)
  .play()
```

Config:

- `root` — container element to render into
- `speed` — playback speed multiplier (default 1)
- `showWarning` — show warnings (default false)
- `showDebug` — show debug info (default false)
- `blockClass` — CSS class for blocked elements (default 'auditor-block')

Properties:
- `wrapper` — the root wrapper element appended to `config.root`
- `isPlaying()` — whether replay is running
- `pause()` / `resume()` / `destroy()` — playback control

## Code style rules

1. **Meaningful names** – avoid `data`, `temp`, `foo`.
2. **Empty lines between logical sections** – add blank lines to separate logical blocks within functions (e.g., between variable declarations, conditionals, loops, and return statements). For example, put an empty line between an `if` block and a subsequent `const` declaration, or between a `const` and a `return`.
3. **Object properties** sorted alphabetically.
4. **No implicit coercion** – use strict `===` and `!==`. Avoid loose equality operators (`==`, `!=`).
5. **Negation for boolean toggling** – the `!` operator is allowed and encouraged for boolean assignment and toggling (e.g., `flag = !isEnabled`, `item.hidden = !isVisible`). For conditional checks, follow rule 12 (use `if (!value)` for false checks, not `if (value === false)`).
6. **Use `const` + arrow functions** for callbacks/standalone functions.
7. **Optional chaining** allowed, but not to change control flow silently. Prefer explicit checks when null/undefined is an error state.
8. **Callback functions** – extract the inline callbacks into named `const` functions. One-liners are fine inline. No large anonymous functions inline.
9. **Context execution** – use `globalThis` instead of `window`, `global`, or `self` unless explicitly justified.
10. **`await` must be wrapped in try-catch** – every `await` call must be inside a try-catch block. No unhandled promise rejections. If you don't need the error, at minimum log it with `console.error`.
11. **Always use fully qualified global references** – don't rely on implicit globals. Use `globalThis.fetch` not `fetch`, `globalThis.setTimeout` not `setTimeout`, etc. Exceptions: `console` and `document` may be used without `globalThis`.
12. **No negation in boolean conditions** – when checking a boolean value in a conditional (e.g., `if`, `while`, ternary), use `if (value)` for true checks and `if (value === false)` for false checks. Do not use the logical NOT operator (`!`) for false checks (e.g., `if (!value)` is forbidden). This makes the condition explicit and avoids subtle bugs.
13. **No TypeScript typings in JavaScript files** – `.js` files should not contain type annotations. Keep types only in `.ts` files.
14. **Parentheses around arrow function arguments** – always wrap arrow function arguments in parentheses, even for single parameters. Use `(x) => x * 2` not `x => x * 2`.
15. **Prefer early returns over nested if blocks** – avoid large `if` blocks by inverting conditions and returning early. Keep nesting to a minimum (max 2-3 levels deep).
16. **No async misuse at top-level** – wrap top-level async logic in an immediately invoked function expression (IIFE) or use a named function that gets called. Never leave top-level `await` unhandled.
17. **Explicit type checking** – don't check just for `undefined`. Always validate that the value matches the expected type. Watch for the `null` trap: `typeof null === 'object'`. Always explicitly exclude `null` when checking for objects. For example, use `typeof value === 'object' && value !== null` instead of just `typeof value === 'object'`. A bare `value !== null` is not a type check either – it rejects only `null` and still accepts `undefined`, strings, numbers or arrays. For example, test a listener with `typeof listener === 'function'`, not `listener !== null`.
17.1. **Complete explicit types** – include all relevant runtime states in explicit type annotations, including `null` and `undefined` when an API can return them. For example, use `RegExpMatchArray | null` for `String.match()`, not only `RegExpMatchArray`.
18. **Class member order** – maintain the following order within classes:
    - Class properties: `protected`, `private`, `public` (alphabetically within each group)
    - Constructor
    - Methods: `protected`, `private`, `public` (alphabetically within each group)
    - Angular lifecycle methods (e.g., `ngOnInit`, `ngOnDestroy`) must come after all public methods
19. **Avoid hard-coded strings** – extract string literals into named constants or enums. This ensures consistency, prevents typos, and makes refactoring easier. Use, for example, `const ACTION_SAVE = 'save'` instead of repeating `'save'` throughout the codebase.
20. **Pass function references directly** – when adding event listeners, pass the function reference directly instead of wrapping in an anonymous function. Use `addEventListener('click', handler)` not `addEventListener('click', () => handler())`. For class methods, use `this.method.bind(this)`.
21. **Avoid self-explanatory comments** – don't comment what the code does if the code itself is clear. Comments should explain "why" (business logic, edge cases, workarounds) not "what". Exception: complex algorithms, non-obvious performance optimizations, or temporary // TODO comments.
22. **Use `+= 1` for increments** – avoid the `++` operator. Use `i += 1` instead of `i++` in loops and counters. This makes increment behavior explicit and avoids confusion between post-increment and pre-increment.
23. **Explicit array emptiness check** – when checking if an array has elements, use `Array.isArray(array) && array.length > 0`. Don't rely on truthiness or optional chaining alone, as they can be ambiguous with `null`, `undefined`, or empty arrays.
24. **Multi-line object and array formatting** – when an object or array has more than one property/element, format it vertically with line breaks after the opening bracket and before the closing bracket. Each property/element on its own line. Single-property objects or single-element arrays may remain on one line.
25. **Avoid `as unknown as Type` casting** – casting through `unknown` bypasses type safety and hides type mismatches. If you must cast, prefer `as Type` with a runtime check. Use `unknown` casting only as an absolute last resort when interfacing with truly untyped data (e.g., `JSON.parse`), and always add a comment explaining why.
26. **No trailing commas** – avoid trailing commas in objects, arrays, function arguments, or any other syntax. Trailing commas can cause issues in older JavaScript environments and create inconsistent git diffs.
27. **Indentation** – use 2 spaces for indentation. No tabs.
28. **No underscore prefix for private members** – don't use underscore prefix (e.g., `_privateProperty`). TypeScript's `private` keyword already indicates visibility. Use standard naming without underscores.
29. **Use template literals for string concatenation** – avoid `+` for string concatenation. Use template literals (backticks) instead. For example, use `${pct}%` not `pct + '%'`, and use `Hello ${name}` not `'Hello ' + name`.
30. **Class property initialization in constructor** – all class properties must be initialized directly in the constructor. Do not initialize properties at declaration (e.g., `private count = 0`). The exceptions are `@Input()` properties (which are set by Angular), rule classes extending `AbstractRule` (where `selector` and `ruleConfig` are initialized at declaration), and properties using the `!` definite assignment assertion (with a comment explaining why). This ensures clear initialization flow and avoids the "not definitely assigned" error.
31. **Use `Number.parseInt` instead of `parseInt`** – always use `Number.parseInt` rather than the bare `parseInt` function. This makes the global namespace explicit and avoids ambiguity. Always include the radix parameter (e.g., `Number.parseInt(value, 10)`).
32. **Avoid long anonymous functions in `new Promise`** – when creating a new Promise, keep the executor function short (2-3 lines max). If the logic is longer, extract it to a named `const` function. This improves readability and reusability.
33. **Use `addEventListener` instead of on-event properties** – avoid assigning event handlers directly to DOM element properties like `img.onload`, `button.onclick`, or `window.onload`. Use `addEventListener` instead. This allows multiple listeners, better cleanup, and avoids accidental overrides.
34. **Use `{ once: true }` for one-time event listeners** – when an event listener is intended to run only once (e.g., `load`, `error`, `click` for a one‑time action), always pass the `{ once: true }` option. This automatically removes the listener after execution, preventing memory leaks and unintended multiple calls.
35. **Interfaces** prefixed with `I` (e.g., `IAuditorReport`). Enforced by `@typescript-eslint/naming-convention`.
36. **No implicit coercion with `!` on non‑booleans** – do not use the logical NOT operator (`!`) to coerce a non‑boolean value to a boolean (e.g., `if (!obj)`, `!!value`). Instead, use explicit type‑specific checks that validate the expected shape or type of the data. For example, use `typeof value === 'object' && value !== null` for objects, `Array.isArray(value)` for arrays, `value !== null && value !== undefined` for optional values, etc. The `!` operator is allowed only when the operand is already a boolean (e.g., toggling a flag: `flag = !flag`).
37. **Keep object shapes stable** – always initialize object properties in the same order so objects share the same hidden class, and call each function with the same shape of objects so inline caches stay monomorphic. Do not add properties after initialization on hot paths or to objects all instances share; initialize such properties up front (even to `null`).
38. **Avoid mixing types** – keep arrays homogeneous (no `[1, "two", { three: 3 }]`) and keep argument types stable per call site. Mixed types force V8 to deoptimise.
39. **No `delete` on object properties** – `delete` switches an object into slow Dictionary Mode. Assign `undefined` or `null` instead.
40. **Initialise every object property** – even properties that start as `null`, so the object's shape is fixed once and for all.
41. **Write boring, predictable code** – V8 rewards stable, monomorphic code and penalises dynamic patterns that mutate shapes, add properties on the fly, or mix types.
42. **No `void` prefix on test declarations** – call `describe()`, `it()`, `before()`, `after()`, `beforeEach()`, `afterEach()` directly in spec files. Do not write `void describe(...)`; the returned promise is handled by the test runner.
43. **Keep array-iteration callbacks short (max 3 lines)** – a callback body of 3 lines or fewer may stay inline. Anything longer must be extracted into a named `const` arrow function and passed by reference (`metas.forEach(collectItem)`), never as a large anonymous block. This specialises rule 8 for `.forEach`/`.map`/`.filter`/`.reduce` iteration. A short name also documents intent better than a block whose purpose is only clear after reading it, and a long inline body makes the surrounding loop unreadable. Remember that `return` inside `.forEach` only skips the current iteration – extracting the callback makes that "continue" behaviour explicit.
44. **Check npm package README for deprecation before adding a dependency** – before running `npm install <pkg>`, read the package's `README.md`. If it states "Deprecated" or points to a replacement package, use the recommended replacement instead. Do not lock the project onto a deprecated package. This prevents accumulating unmaintained dependencies that carry security and compatibility risk.

   Bad:

   ```ts
   metas.forEach((meta: HTMLMetaElement): void => {
     const property: string | null = getOpenGraphProperty(meta);

     if (property === null) {
       return;
     }

     const content: string | null = meta.getAttribute('content');

     items.push({
       content: content === null ? '' : content.trim(),
       property
     });
   });
   ```

   Good:

   ```ts
   const collectItem = (meta: HTMLMetaElement): void => {
     const property: string | null = getOpenGraphProperty(meta);

     if (property === null) {
       return;
     }

     const content: string | null = meta.getAttribute('content');

     items.push({
       content: content === null ? '' : content.trim(),
       property
     });
   };

   metas.forEach(collectItem);
   ```

45. **No `!!` coercion** – never use the double-bang to coerce a value to a boolean; use `Boolean(value)` instead, or an explicit type check when the shape matters (rule 36). A bare `!` stays allowed only for boolean assignment/toggling (rule 5).
46. **Validate HTML with SiteLint Auditor** – every HTML template or web page change must be validated with the SiteLint Auditor (`audit_html`) using WCAG 2.2 Level AA plus SiteLint best practices before the change is considered complete. Fix any reported violations (other than known false positives such as the accessibility-overlay warning) and re-run the audit until it passes.
47. **No inline styles** – do not use the `style` attribute or inline `style="..."` in HTML/templates or dynamically set `.style.*` in TypeScript/JavaScript unless justified (e.g., a truly dynamic, data-driven value that cannot be expressed via a class). Prefer CSS classes and variables; if an inline style is unavoidable, add a comment explaining why.
48. **No redundant comments** – a comment must not repeat what the code below says (e.g. `// increment counter by 1` above `count += 1`). Comments explain _why_, not _what_.
49. **No silent error swallowing** – never write `catch (e) {}`. Errors that disappear now resurface in production. Log them or rethrow them.
50. **No type escapes without justification** – avoid `as any` and `@ts-ignore`. If defining the correct type takes two minutes, write it instead.
51. **No single-use wrapper functions** – a function used only once that merely calls another function under a new name is indirection without value. Call the target directly.
52. **No marketing fluff in READMEs** – avoid vacuous phrases like "comprehensive, robust solution". Say what the thing does, not that it sounds good.

## Git rules

1. **Do not commit changes to git until explicitly requested** – never run `git commit` unless the user explicitly asks.
2. **Do not discard changes that are not yours** – only stage and commit your own changes; leave other modified files untouched.

## Before finishing: style self-audit

MANDATORY: after any code change, audit your own diff against rules 1–52 above BEFORE presenting the work as done. Audit the diff you produced, not the whole repo.

Procedure:

1. Run `git diff` and re-read every added line against the additional rules list.
2. Highest-frequency violations – check these explicitly first:
   - Rule 10: every `await` is inside a `try`/`catch` block.
   - Rule 11/9: fully qualified globals (`globalThis.setTimeout`, `globalThis.fetch`, `globalThis.URL`) – exceptions only `console` and `document`.
   - Rule 12/36: no `!` or truthiness on non-booleans in conditions – use `value === false`, `value === null`, `Array.isArray(value)`, `typeof` checks.
   - Rule 17: no bare `value !== null` as a type check – it accepts `undefined` and every non-null type; validate with `typeof`/`instanceof` instead.
   - Rule 45: no `!!` coercion – use `Boolean(value)` or an explicit type check.
   - Rule 3: object properties sorted alphabetically (including enum members, interface members, typed literals).
   - Rule 18: class member order – properties (protected, private, public), constructor, methods (protected, private, public), alphabetical within each group.
   - Rule 19: no repeated string literals – extract `const`/enum constants (including strings embedded in injected/eval code).
   - Rule 23: array emptiness as `Array.isArray(x) && x.length > 0`; rule 26: no trailing commas; rule 29: template literals instead of `+` concatenation.
   - Rule 30: class properties initialized in the constructor (declared exceptions aside); rule 35: `I`-prefixed interfaces.
   - Rule 43: array-iteration callbacks (`.forEach`/`.map`/`.filter`/`.reduce`) longer than 3 lines are extracted into a named `const` function and passed by reference.
3. Verify translation rules when `en-us.json` changed: every key added also exists in every other language file, alphabetical, then run `npm run rebuild-translations`.
4. Run the mechanical checks: `npm run lint` (if the toolchain is functional) and `npm test`. Report honestly if a check cannot run (e.g. broken toolchain) instead of skipping silently.
5. Fix all found violations in the same pass, then re-run tests/build.

The final summary must state that the self-audit was performed and list anything intentionally not fixed.

## Git & PRs

- Do not commit unless explicitly requested.
- Do not discard changes that are not yours.
- Branch from `main`: `feature/xyz` or `fix/xyz`.
- PR target: `main`.
- Commit messages: short subject line without any prefix (e.g. `fix:`, `feat:`, `chore:`). Add a description below the subject only when the reason is not obvious from the subject alone.
