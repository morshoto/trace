# Private detail extension for v2

Use `import type { PrivateDetail, PrivateEvent } from "./detail.mjs"`
relative to this directory in browser consumers. This erases the import.
Only the local producer imports the runtime function. For example, with
one validated v2 matrix row and the key selected from the private list,

```js
const result = privateDetail(key, row.dashboard.review, row.activity);
if (result.ok) renderPrivate(result.value);
```

Check the requested provider, ID and revision against the active selection
again after async work. Discard the result on scenario changes even if the
key repeats. Keep progress, consent and history in the existing client.
Use the array order, millisecond UTC times or null, and the literal speaker.
A gap has null speaker. A tool summary reveals only its call ID and whether
output exists. Each decision points to a session event and optionally an
earlier proposal. Render text as plain text. Never pass detail to list,
logs, Share or export. Use the original projection for approved sharing.

This opt-in sibling leaves frozen v1/v2 bytes and the old client unchanged.
Build it from one review and matching activity, using all-null activity on
v1 migration. No stored migration or consent transfer. Drop the derived
detail and return to client.mjs to roll back. Run pnpm typecheck and
node --test contracts/v2/detail.test.mjs for producer and consumer checks.
