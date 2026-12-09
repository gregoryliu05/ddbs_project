# System manual

## Prerequisites

- Node.js 22 or newer and npm. The containerized application uses Node.js 24.
- Docker Engine/Desktop and a current Docker Compose supporting health-dependent startup and profiles.
- Python 3 and `bsdtar` for the supplied archive. On macOS, `bsdtar` is included; Linux usually provides it through `libarchive-tools`.
- FFmpeg with H.264/AAC encoders for video conversion.
- The course's `db-generation.rar`, stored outside version control.

The evaluated dataset contains 16.73 GB of original media. Converted MP4 files add space, and HDFS maintains two copies. Reserve at least 80 GB, preferably 100 GB, for source files, Docker volumes and build layers. Check Docker Desktop's virtual-disk capacity as well as host free space. The actual total depends on the generated media.

Allocate enough Docker memory for five services and any unrelated containers already running. Native Java is used on Apple Silicon; the Hadoop distribution's architecture-specific native library is removed, so Hadoop uses its Java implementation. The Java heap is capped at 256 MiB per Hadoop service, but JVM/native buffers and filesystem cache require additional memory. An earlier emulated-JVM setup exhausted a shared 7.75 GiB Docker VM during concurrent verification; use the supplied native image and inspect actual usage with `docker stats`.

## Configuration and startup

From the repository directory:

```sh
npm ci
python3 scripts/setup-env.py
docker compose up -d --build --wait db1 db2 namenode datanode1 datanode2
npm run cli -- init
npm run build
```

The environment helper creates `.env` with random database passwords and mode `0600`. It refuses to overwrite an existing file. `.env`, datasets and generated evidence under `artifacts/` are ignored by Git. Do not put credentials in source code or publish the environment file.

| Variable | Purpose | Default when optional |
| --- | --- | --- |
| `DB_USER`, `DB_PASSWORD`, `DB_NAME` | Application database credentials and schema | Required |
| `DB_ROOT_PASSWORD` | MySQL container initialization only | Required by Compose |
| `DB1_HOST`, `DB2_HOST` | Hosts used by Node.js | `127.0.0.1` |
| `DB1_PORT`, `DB2_PORT` | Published MySQL ports and host-mode connection ports | `13306`, `13307` |
| `HOST`, `PORT` | Dashboard bind address and port | `127.0.0.1`, `3000` |
| `HDFS_URL` | NameNode HTTP URL | `http://127.0.0.1:19870` |
| `HDFS_REDIRECT_MAP` | JSON map from internal DataNode host:port to reachable host:port | Maps both nodes to local ports `19864`, `19865` |

Compose publishes the services only on loopback. MySQL initializes the application schema and grants the same user access to a separate `ddbs_test` schema. The test schema is disposable; integration tests delete its contents and reject database names without the `_test` suffix.

The first image build needs network access. Hadoop jars come from `apache/hadoop:3.4.1`; a native Temurin Java runtime executes them. The MySQL initialization script is copied into its image with non-executable permissions so the official entrypoint sources it consistently across hosts.

Start the host-mode dashboard:

```sh
npm run dev
```

Or, after imports and maintenance, run the application container:

```sh
docker compose --profile app up -d --build app
```

Use one of these modes at a time. The application container supplies internal service addresses; host-mode Node.js uses published ports. Stop the running application before using an offline CLI command. The coordinator lock deliberately rejects a second server or competing maintenance process.

## Generate and load data

The loader consumes `user.dat`, `article.dat`, and `read.dat`, one JSON object per line. MySQL storage does not require using the generator's MySQL-specific `.sql` output.

```sh
python3 scripts/generate.py --archive /absolute/path/db-generation.rar --output data/course --seed 42
npm run cli -- import data/course
npm run cli -- rebuild
```

The wrapper leaves the archived source untouched. It seeds Python's random generator, sorts source directory listings, configures record counts, and removes only imports that it verifies are unused. The supplied generators import NumPy/Pillow without using them; no installation of those libraries is needed for these programs. The wrapper records source and output checksums, counts, media bytes, seed and timing in `generation.json`.

The default is the supplied `10G` variant with 10,000 users, 10,000 articles and one million reads. `--size 50G` and `--size 100G` select the other supplied filenames; measure the output rather than treating a filename as a size guarantee. For a development dataset, use smaller `--users`, `--articles`, and `--reads` values and a new output directory. Such a dataset is not the full course workload.

An import requires empty base tables, or the same input fingerprint for a retry. It loads users, articles and reads in order, routes bounded batches, and persists progress. Malformed fields, duplicate source identifiers and missing global references are errors. An incomplete import blocks ordinary data operations; rerun the same import to resume safely. A different dataset or a dataset modified through inserts/updates requires a fresh schema rather than an overwrite.

`HongKong` and `Hong Kong` normalize to `Hong Kong`. Numeric strings become validated numeric values, media lists become JSON arrays, and the source spelling `aggreeOrNot` maps to `agreeOrNot`. All five logical tables preserve the course attributes. Physical names are `users`, `articles`, `reads`, `be_read` and `popular_rank`; SQL quotes the reserved identifier `reads`.

## Convert, upload and verify media

```sh
npm run media -- data/course convert
npm run media -- data/course upload
npm run media -- data/course verify
```

Conversion keeps the FLV originals and creates browser-compatible MP4 representations. Equal source video checksums share conversion work. Output is written to a temporary file and renamed only after FFmpeg succeeds. A sidecar records source/output hashes, so a partial or outdated conversion is not accepted as complete.

Upload streams article text, images, original video and MP4 video into `/articles/article<AID>/`. Paths are validated. Four article jobs run at a time; errors stop the job and produce a nonzero exit code. Transient connection failures receive bounded retries. The manifest is saved atomically during progress and on exit.

Verification reads HDFS bytes back and compares SHA-256 and length with local source files. If a run is interrupted, resume the same verification without discarding successful checkpoints:

```sh
npm run media -- data/course verify --resume
```

The resume option trusts previously verified, unchanged local files with matching remote length. Use `verify` without `--resume` for a fresh checksum of every remote file. After a checksum failure, rerun upload to replace the invalidated asset, then verify again. Missing files are errors, not silently skipped records. Do not run two media-manifest writers against the same dataset directory concurrently.

## Dashboard operations

- **Overview:** both DBMS states, exact logical and physical counts, table/index storage, current connections, sampled query rate, HDFS capacity and DataNode state. Counts are cached for a minute or invalidated by changes; storage estimates can lag MySQL's internal statistics.
- **Users / Articles / Reading history:** filtered or unfiltered paginated queries and insert/update forms. Reading history combines local user information with required remote article details. Data-source labels identify the databases used for result data; coordination metadata is checked separately.
- **Article details:** text, lazy-loaded images, video, current engagement statistics and an inspectable HDFS file/block location. A missing representation gives a visible error.
- **Popular articles:** daily, Monday-start weekly, or calendar-month rankings. Leave the date blank for the latest populated period. Select a date within a period to query historical data.
- **Operations:** refresh statistics or repair an interrupted write. These run asynchronously in the server; use Refresh status to inspect completion.

Queries cap page size at 100 and offset at 10,000. The dashboard uses pages of 25 and disables navigation beyond that boundary. Use filters to narrow large result sets. A cursor interface is a possible later improvement, not a requirement for evaluating full-dataset queries.

## Command-line operations

```sh
npm run cli -- status
npm run cli -- list users '{"region":"Beijing","limit":"10"}'
npm run cli -- list reads '{"uid":"1","limit":"10"}'
npm run cli -- update users u1 '{"name":"Updated name"}'
npm run cli -- rankings daily
npm run cli -- rebuild
npm run cli -- repair
```

Inserts use `insert TABLE JSON` with a complete record. Updates use `update TABLE ID JSON` with changed fields. IDs are strings and compare case-sensitively. Primary IDs/UIDs/AIDs are immutable; user regions, article categories, read references, timestamps and engagement fields are editable. Article mutations through CLI and HTTP both validate existing HDFS assets, including MP4 when an FLV is referenced.

Changing a user's region moves the user and all dependent reads. Changing science to technology removes the obsolete Site 1 article/statistics copy. Changing a read's user reroutes it to that user's site. These are coordinated operations; normal data access pauses while intermediate placement is being changed.

## Consistency and recovery

Both MySQL write sessions hold ownership locks for the coordinator's lifetime, and those same sessions execute writes. A lost session closes its write path. A surviving peer lock prevents another coordinator taking over halfway through the old operation. Shutdown drains in-flight operations before releasing locks.

Cross-site mutations persist one operation intent before modifying fragments. Writes are serialized, replicas are written synchronously, and a successful response means all required writes completed. There is no claim of cross-server atomic commit or standby failover. If a write is interrupted, data endpoints refuse normal operations until repair replays its idempotent steps. Repair also reconciles science article copies.

All relevant changes mark one global analytics generation dirty before modifying data. Rankings and article statistics refuse stale results. Run rebuild explicitly after writes; it aggregates both read partitions, stages output, publishes local transactions at each site, and marks the generation clean only after both publications succeed. A failed rebuild remains unavailable and can be rerun from source reads. Only occupied date windows are processed.

For an unavailable DBMS:

1. Check Overview or `docker compose ps` and service logs.
2. Restart the failed database while retaining its volume.
3. Stop/restart the application to establish fresh ownership sessions.
4. Run repair if the dashboard reports an incomplete write, then rebuild if analytics is dirty.

For an HDFS service failure, retain volumes and restart the service. Check live DataNodes and block locations before resuming media verification. An OOM exit requires reducing concurrent workloads or increasing available memory; repeated request retries do not repair a stopped container.

## Tests and evaluation

```sh
npm run check
npm run build
npm test
npm run test:integration
python3 scripts/oracle.py data/course
npm run verify:data
npm run benchmark
```

Unit tests run without a database; integration tests require the two MySQL services and use `ddbs_test`. Database-routing tests inject a media validator to isolate those checks; separate media tests and the full HDFS/browser checks verify storage and playback. Full-data verification and benchmark commands acquire coordinator ownership, so stop the dashboard first.

The independent Python oracle reads the generated files without importing application logic. TypeScript verification checks partition counts/membership, complete article statistics and user lists, replica equality, and each ranking ID list. `artifacts/benchmark.json` records the environment, query parameters, warm-up policy, samples and query plans. Loading comparisons use an isolated temporary table with the same 1,000 rows and transaction boundaries.

## Shutdown and data retention

Stop a host-mode server with Ctrl-C. Stop the containerized application with `docker compose --profile app stop app`. `docker compose down` stops/removes project containers and the network while retaining named data volumes. Removing volumes deletes the databases/media; do that only when deliberately resetting a disposable dataset. Keep the source archive and generation/verification manifests for reproducibility.
