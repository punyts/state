# @punyts/state

A reactive state store. `createStore(initialState)` wraps a plain object in proxies and addresses it by `$.`-prefixed
paths: `get`, `set`, `delete`, `apply`, `applyIf` and `replace` read and write it, and `on`/`off` register listeners
for a path, which may hold the wildcards `$all` and `$every`, called with the path, the new and old value, the action and the write's origin.
`link` makes one path an alias of another, `resolve` follows the aliases of a path, and `protect` makes a path
read-only. The package also exports `createEventManager`, `applyToState`, `applyToStateIf` and `replaceState`, and
depends only on `@punyts/core`.

## Links

`store.link(fromPath, toPath)` makes `fromPath` an alias of `toPath`, so a field and the data it edits are one value.
`store.unlink(fromPath)` removes the alias.

```ts
const store = createStore({ data: { orders: { k42: { total: 10 } } }, view: {} });

store.link('$.view.order', '$.data.orders.k42'); // true
store.get('$.view.order.total');                 // 10
store.set('$.view.order.total', 11);             // writes $.data.orders.k42.total
store.unlink('$.view.order');                    // true
```

There is one kind of link, the alias. Every path at or below the alias path is the same path below the target.

- Reads (`get`, proxy property access, `keys`) and writes (`set`, `apply`, `applyIf`, `replace`, `delete`, proxy
  assignment) at or below the alias act on the target. A target that is itself an alias is followed.
- A change at the target notifies the listeners registered on the alias path and below it, with the alias path in the
  event. A change inside the target notifies the matching path below the alias, for example a listener on
  `$.view.order.total` hears a write to `$.data.orders.k42.total`. A change above the target (a `replace` of
  `$.data.orders`) notifies the alias path and below it. A listener on the target is called once. Adding or removing a
  sibling of the target does not notify the alias.
- Replacing the value the target holds keeps the link.
- Links are runtime structure, not state data. An alias path holds nothing in the state, so `store.get('$')` contains
  the target data once, at the target path, and nothing under the alias.
- `unlink` stops both directions. Listeners registered on the alias path stay registered; remove them with `off`.
- `store.resolve(path)` gives the path with every link followed (`$.view.order.total` → `$.data.orders.k42.total`), and
  the path itself when no alias is in it.
- `store.aliases(path)` lists the aliases at or below a path, and `store.peek(path)` gives the value at a path as the
  store holds it, links followed, never a proxy. Together they let a reader walk a large tree without a store lookup per
  value: it takes values from `peek` and reads only the paths `aliases` lists through `get`.

`link` returns `false` when it does nothing:

- the target does not exist (the caller reports it as missing), unless `allowMissing` is set,
- the target is the alias itself, inside it or above it, or the chain of links loops (the caller reports a cycle),
- `fromPath` already holds data in the state,
- a path is not valid, or `fromPath` is the root.

### Re-pointing

`link` on a path that already is an alias moves the alias to the new target. Record views recycle slots this way.

```ts
store.link('$.view.order', '$.data.orders.k43'); // true, $.view.order was an alias of $.data.orders.k42
```

- Every listener registered at or below the alias path is called once, in one pass, with the `relink` action, the alias
  path, the value the alias shows now and the value it showed before. No listener is added or removed.
- A link whose target is another alias follows it. Every alias that resolves through the re-pointed one is notified too
  (a detail field linked to a list's `current`, or an alias linked to `$.slot.row.x` when `$.slot.row` is re-pointed).
  A listener is called once per re-point, even when it is registered on several of those aliases, and also when it sits
  below an alias that leads to a path below, or above, another alias that the re-point changes (any depth of aliases).
- The work does not depend on the size of the store: a re-point reads the old and the new target and each notified alias,
  nothing else.
- A re-point that is refused (`false`) leaves the alias as it was.

### allowMissing

`store.link(fromPath, toPath, { allowMissing: true })` accepts a target that does not exist yet, as long as the parent of
the target exists and is an object or array. Without the option a missing target is refused.

```ts
store.link('$.view.x', '$.data.orders.k42.x', { allowMissing: true }); // true
store.get('$.view.x');                                                 // undefined
store.set('$.data.orders.k42.x', 1);                                   // the listeners of $.view.x are called
```

Reads give `undefined` while the target is missing. The listeners on the alias are called when the target appears,
changes or goes, including when a path above it is replaced. A write through the alias creates the target.

## Protecting paths

`store.protect(path)` makes a path read-only and `store.unprotect(path)` lifts it. `protect` returns `false` for an
invalid path, `unprotect` returns `false` when the path was not protected.

```ts
store.protect('$.runtime.empty');
store.set('$.runtime.empty.x', 1);  // false, nothing is emitted
store.link('$.view.form', '$.runtime.empty');
store.set('$.view.form.x', 1);      // false, the alias leads to a protected path
```

- A write at or below a protected path returns `false` and emits nothing. This covers `set`, `apply`, `applyIf`,
  `replace`, `delete` and assignment or `delete` through a proxy (the proxy ignores them, as it ignores any refused write).
- A write through an alias to a protected path is refused the same way, however long the chain of aliases.
- Reads, links to the path and listeners work as usual.
- A write to a path above a protected path is not refused, so protect the paths that must not change and do not replace
  their parents.

## Write origin

A write can carry a tag, its origin, which its listeners receive as a fifth argument. State sync uses it to tell a
server's changes, which must not be sent back, from the user's own.

```ts
store.on('$.data.$all', (path, value, oldValue, action, origin) => {
    if (origin !== 'sync') send(path, value);           // only the local changes leave
});
store.set('$.data.total', 12, { origin: 'sync' });      // the listener hears origin 'sync'
store.set('$.data.total', 13);                          // the listener hears no origin
```

- `set`, `delete`, `apply`, `applyIf` and `replace` take `{ origin }` as their last argument; `link` takes `origin` in
  its options, for the `relink` events of a re-point.
- Every event of the write carries the origin: the per-key events of a merge, the `insert-child`, `update-child` and
  `delete-child` events of the parent, and the events passed on to aliases.
- A write a listener makes while it is called is its own: it carries no origin unless it passes one.
- An untagged write calls listeners with four arguments. Assignment through a proxy is untagged.


## Path patterns

One matcher for every table of path patterns: the logic engine's rules, the statenet's grants and an authority's
handlers and ephemeral paths (docs/design/statenet-permissions.md, "The pattern matcher moves down").

```ts
const tasks = compilePattern('$.data.tasks.{task}.status');   // undefined when it is not a pattern
matchPattern(tasks, '$.data.tasks.t1.status');                // [{ path: '$.data.tasks.t1.status', captures: { task: 't1' } }]
patternCovers(compilePattern('$.apps.*.files'), '$.apps.a1.files.f1');   // true: at or below a match
patternContains(compilePattern('$.apps.*'), compilePattern('$.apps.a1.files'));   // true: covers all it covers
```

- A step is a literal key, `*` (any one key) or `{name}` (any one key, captured). A pattern starts with `$.`.
- `matchPattern` matches a change at, below or above the pattern; above, it expands the pattern's remaining steps in
  the value the change wrote. `patternCovers` is at or below only; `mayTouch` takes a written path's steps with `null`
  for a step only known when it runs. `pathSteps`, `isStatePath`, `captureNames`, `stepAdmits` and `fillCaptures`
  are the helpers they share.

## Reporting
The store reports through `@punyts/core`'s reporter, every report guarded with `isReported`; turn them on with
`setCategories` (`state.*` for all). Reports name paths, actions, kinds and counts, never a value.

| Category | Reports |
|---|---|
| `state.store` | a store created |
| `state.set` | each `set`, `delete`, `apply`, `applyIf`, `replace` and proxy write or delete, by path |
| `state.set.change` | each change that lands, with the kinds of the old and new value |
| `state.apply` | merges by `applyToState`, `applyToStateIf` and `replaceState` |
| `state.link` | links made, re-pointed (aliases notified), refused (with the reason) and removed |
| `state.protect` | paths protected and lifted, and writes or deletes refused as protected |
| `state.event.create` | an event manager created |
| `state.event.emit` | each emit and tree emit, with the action and paths |
| `state.event.wildcard` | a path matched to a wildcard listener path |
| `state.event.call` | each listener called, with the path and action |
| `state.listener` | listeners added and removed |
