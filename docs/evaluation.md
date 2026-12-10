# Evaluation record

Measurements were collected on 9 December 2026. They describe the recorded local deployment, not a grading guarantee or performance across physical Beijing/Hong Kong sites.

## Environment and dataset

| Item | Observed value |
| --- | --- |
| Host | Apple M5, macOS arm64, 24 GiB RAM |
| Host runtime | Node.js v26.7.0 |
| Packaged application runtime | Node.js 24 container |
| Database | Two independent MySQL 8.4.13 instances |
| Distributed storage | Hadoop 3.4.1, one NameNode, two DataNodes, replication factor 2 |
| Generator | Supplied `genTable_mongoDB10G.py`, seed 42 |
| Logical data | 10,000 users, 10,000 articles, 1,000,000 reads |
| Original media | 30,496 files; 16,731,574,428 bytes |
| Original plus MP4 representations | 31,005 referenced files; 22,845,727,483 bytes |
| Recorded generation time | 20.51 s |
| Idempotent repeat import | 10.763 s; this is not an empty-table initial-load timing |

Source checksums and exact counts are in [generation.json](results/generation.json). The repeat import's timestamps, fingerprint and counts are in [import.json](results/import.json). Other local services were running during measurements; no exclusive-host or network-latency claim is made.

## Correctness

The independent oracle reads the JSON-line source without importing TypeScript application logic. The full-data comparison checked exact counters, distinct-user lists, ranking order and partition membership.

| Relation | Site 1 rows | Site 2 rows | Logical rows |
| --- | ---: | ---: | ---: |
| User | 5,957 | 4,043 | 10,000 |
| Article | 4,500 | 10,000 | 10,000 |
| Read | 565,705 | 434,295 | 1,000,000 |
| Be-Read | 4,500 | 10,000 | 10,000 |

- All 10,000 Be-Read records matched exact event counts and all four distinct-user lists.
- Science Article and Be-Read copies matched between sites.
- All 139 populated daily/weekly/monthly ranking windows matched the independent top-five order and required allocation.
- Every source User/Read row belonged to the prescribed region fragment; global counts reconstructed correctly without duplicated reads.
- Every one of the 31,005 referenced original/converted media files was read back from HDFS and SHA-256 checked. The run resumed successful unchanged checkpoints after interruptions; it did not silently skip failed files.

See [verification.json](results/verification.json) and [media-verification.json](results/media-verification.json).

## Controlled efficiency comparisons

The user-history workload selects one Beijing user, orders by timestamp and ID, and returns at most 25 reads. The indexed/scan comparison uses the same query with the user index enabled or explicitly ignored. Ten samples follow one warm-up; no buffer-cache flush was performed.

The insertion comparison uses the same 1,000 reading records in a temporary table. Both strategies use one transaction per sample; the difference is issuing one statement per row versus one batched statement. Three samples follow one warm-up. Table reset time is included equally. It does not modify the course data.

| Workload | Median | Observed p95 |
| --- | ---: | ---: |
| Indexed user-history query | 0.398 ms | 0.503 ms |
| Same query, user index ignored | 115.649 ms | 180.179 ms |
| User count routed to owning site | 0.593 ms | 1.109 ms |
| Same count queried at both sites | 0.778 ms | 1.210 ms |
| Row-at-a-time insert, 1,000 rows | 520.269 ms | 549.296 ms |
| Batched insert, same 1,000 rows | 7.999 ms | 9.048 ms |

![Measured query and loading comparison](results/query-and-load.png)

Whiskers show observed minimum–maximum, not confidence intervals. The small localization difference is noisy on one host; the verified architectural reduction is two data-site requests to one. Ten query samples and three loading samples are descriptive evidence, not a statistical generalization. Raw samples, query parameters and EXPLAIN plans are in [benchmark.json](results/benchmark.json).

Reproduce with `npm run benchmark`. Regenerate the plot, if desired, with `uv run --with matplotlib python scripts/plot.py`; plotting dependencies are not application dependencies.

## Application and setup checks

- Strict TypeScript checks and both Node/browser builds pass.
- 29 automated tests pass against real MySQL, including routing, inserts/updates, dependent-read migration, category changes, case-sensitive identifiers, ownership loss, interrupted-intent repair, global analytics freshness, UTC boundaries, numeric ties and sparse windows.
- Unit media checks cover namespace/range validation, required playback representation, permitted redirect hosts, informational upload responses and response-header deadlines.
- Media jobs propagate early/late failures, publish converted output atomically and retry transient connection failures without retrying checksum mismatches.
- A fresh Compose project with new volumes initialized both schemas and completed a user/article/read insertion, rebuild and daily ranking.
- The final application image builds and runs using the same data. Browser playback of article 8 reached ready state 4, with both images loaded and no uncaught page error in the checked flow.
- Browser checks cover filters, edit dialog fields, five results at all three ranking granularities, delayed-response navigation, desktop width 1440 and mobile width 390 with no document overflow.
- HDFS file-location inspection returned two actual DataNode hosts and no corruption for the sampled article text file.
- A controlled stop of Site 1 produced an unavailable status, unknown logical totals and HTTP 503 for a data query. Restarting the database and application restored both-site service without removing volumes. See [outage.json](results/outage.json).

The initial emulated Hadoop JVM consumed several GB and one DataNode was killed under a shared Docker memory limit. Running the same Hadoop jars on a native Java runtime reduced the sampled combined Hadoop working set to approximately 800 MiB. The corrected deployment retained the existing HDFS data and completed verification. Fresh-install testing also caught and fixed initialization-script execution and shell-option leakage; testing only existing volumes would have missed these failures.

## Remaining course decisions

Confirm the current presentation/report deadlines, whether the selected generator variant is sufficient, and the intended popularity/calendar conventions with course staff. The implementation documents its read-count/UTC/Monday-week policy. The architecture diagram includes caches, while the written functionality list does not explicitly require Redis; the project currently demonstrates indexing, batching and query localization without a separate cache.

The final presentation still needs a team rehearsal against the allotted time. Optional standby, dynamic site membership and inter-data-center migration remain unimplemented and are not needed to describe the current core results accurately.
