# Code guide

## Why these modules exist

The shared functions are the application: neither CLI commands nor HTTP handlers implement a separate database policy. `Coordinator` controls ownership and ordering, `query.ts` handles read placement and joins, `analytics.ts` derives data, and `media.ts` streams HDFS files. The browser displays responses and sends validated operations through HTTP.

## Following a command, statement by statement

Read `src/cli.ts` in this order:

1. The imports bring in environment configuration, the shared coordinator, the HTTP app, analytics operations and input validators. No connection is opened merely by importing them.
2. `process.argv.slice(2)` separates the command name from its arguments. Node's executable and script path occupy the first two arguments.
3. The no-command branch prints supported commands and exits before requiring credentials or starting a database connection.
4. `let c` keeps the coordinator available to the error handler, including when opening fails partway through.
5. The `try` block loads configuration and awaits `Coordinator.open`. Execution does not proceed until both ownership locks and schemas are ready.
6. `result` holds the value eventually printed for a maintenance command.
7. The `switch` dispatches one operation. `init` reports successful initialization, which already happened during `open`.
8. `import` validates the directory argument and calls the streaming loader through the coordinator's exclusive gate.
9. `rebuild` calls the shared analytics function, while `repair` calls idempotent recovery.
10. `status` gathers monitoring data. It does not return credentials.
11. `list` validates the table name and parses the filter JSON; SQL identifiers come from a fixed whitelist.
12. `insert` parses a complete record and passes it to shared mutation validation.
13. `update` passes table, stable primary ID and a partial record. The coordinator merges the patch before validating the complete row.
14. `rankings` validates the granularity and optional timestamp, then reads a fresh published generation.
15. `serve` constructs Express around the same coordinator and starts listening on the configured local address.
16. The shutdown callback closes the HTTP listener before closing the coordinator. This lets active requests finish before ownership is released.
17. `process.once` registers the callback for Ctrl-C and termination without running it more than once for each signal.
18. The default branch rejects an unknown command explicitly.
19. Non-server commands print their result as formatted JSON and close both pools.
20. The catch branch prints a useful application error or a sanitized infrastructure error, closes any opened coordinator and sets a failing process exit code.

## Normalizing one source record

`src/model.ts` defines the supported table names and required fields. The `Row` union permits strings, numbers and filename arrays; specialized types add fields used by routing.

`normalize` copies its input so validation does not mutate the caller's object. It translates the generator's `aggreeOrNot` spelling once, rejects unknown fields, then visits each required field. Missing/null fields fail rather than silently acquiring invented values.

Numeric fields pass through `integer`, which requires a safe, nonnegative integer and applies flag/date bounds. Image filenames are split on commas when needed; empty trailing entries are removed and each filename is validated. IDs and entity references use explicit ASCII formats. Other text is checked against the schema's lengths.

Finally, the region and category checks enforce the values that the fragmentation rules understand. This is why a misspelled region cannot silently send a user to the wrong site.

## Opening and owning the databases

`Database` creates two connection pools. `Coordinator.open` obtains one dedicated connection from each pool, acquires the same ownership-lock name on each database, and records its connection ID. Those dedicated connections become the write sessions.

The `error`/`end` handlers mark ownership as lost. A write guard stops further operations from continuing through unrelated pool sessions. `owned` verifies the lock IDs before admitting a data operation. A second coordinator cannot own either site while the first retains that site's lock.

Schema initialization creates the tables and control rows. The user directory loads UID-to-site mappings. `close` drains the operation gate, releases ownership and then ends the pools.

## Routing and recovering a mutation

`mutate` first enters the exclusive gate. It checks ownership and recovery state, loads any existing record, merges an update, and validates the full row. It rejects a primary-key change or duplicate logical key before writing.

`destination` maps users from region, articles to their canonical Site 2 copy, and reads from their referenced user's owner. Reads also require the referenced article to exist globally. Article mutations check HDFS references through the shared media validator.

The coordinator marks analytics dirty and persists an operation intent. `apply` performs idempotent writes: upsert the destination, copy dependent reads when moving a user, and remove obsolete source copies. Article writes maintain the science replica. The intent is cleared only if it is still the same intent. A failed operation leaves the intent available to `repair`, while ordinary data operations are blocked.

`put` uses a fixed list of schema columns and mysql2's parameter escaping for values. Its upsert supports replaying a batch or recovery step. The import fingerprint and duplicate checks prevent unrelated source data from being treated as a harmless retry.

## Combining query results

`src/query.ts` validates page size, offset and filters. It builds SQL conditions from known columns and passes values separately. It selects only the sites required for the primary relation, pushes filters into SQL, orders candidates, and merges the requested global page.

Read histories join each read to its local User row. Article details are fetched once for the page's set of AIDs, avoiding a remote query for every row. A global Article query uses the canonical Site 2 table, so replicated science rows are not counted twice. The returned `sites` field names data sources actually contacted.

## Rebuilding statistics

`src/analytics.ts` enters the exclusive gate and sets the global dirty flag. It recreates staging tables from the current schema so a previous interrupted run cannot leave an obsolete staging format.

Articles are processed in bounded batches. Each site groups reads by article and user; the coordinator sums event counts and unions user sets. It writes every article's Be-Read row at Site 2 and science rows at Site 1.

SQL then identifies occupied daily/weekly/monthly windows. Within each window, partial counts from both sites are combined, sorted by count and numeric AID, and trimmed to five. Each result is stored at its prescribed site.

Publication replaces active derived data inside each site's local transaction. The common generation is written at both sites before the global dirty flag is cleared. Readers either see a complete matching generation or a refresh-required state. `rankings` joins ordered IDs to Article and Be-Read after checking freshness.

## Browser and media flow

`src/server.ts` validates HTTP inputs and delegates to shared functions. Long rebuild/repair requests return an accepted operation status while the server tracks completion. Media requests must name a file referenced by the article; Express proxies HDFS rather than exposing arbitrary local files.

`src/media.ts` validates paths and configured redirect hosts. Byte ranges use inclusive endpoints and are translated to WebHDFS offset/length. Response-header timeouts are separate from streaming inactivity, so a healthy slow consumer is not aborted by a fixed total deadline.

`web/app.ts` creates the table/filter views, editor and article/ranking screens. Data values are escaped before insertion into HTML. Navigation generations prevent a delayed response replacing a newer page. CSS handles desktop/mobile layout without a frontend framework.

## Verification

The tests use real MySQL instances for placement, updates, recovery and analytics. `scripts/oracle.py` independently derives expected results from the source files, while `scripts/verify.ts` compares the complete database output with that oracle. This separation tests the result rather than merely calling the application algorithm twice.
