# Distributed article database

A Distributed Database Systems course project using TypeScript, two MySQL instances, HDFS, and a lightweight browser dashboard.

| Data | Site 1 | Site 2 |
| --- | --- | --- |
| Users and their reads | Beijing | Hong Kong |
| Articles and article statistics | Science | Science and technology |
| Popularity rankings | Daily | Weekly and monthly |

Science articles are replicated. Reading events are stored once, according to the reader's region. The application routes queries, combines results, coordinates updates, and derives article statistics and historical rankings.

![Database overview](docs/results/dashboard.png)

## Quick start

Requires Node.js 22+, npm, Docker Compose, Python 3, `bsdtar`, and FFmpeg. Allow at least 80 GB free disk for the measured course dataset, converted video, and two HDFS copies. See the [manual](docs/manual.md) for resource estimates and troubleshooting.

```sh
npm ci
python3 scripts/setup-env.py
docker compose up -d --build --wait db1 db2 namenode datanode1 datanode2
npm run cli -- init
npm run check
npm run test:integration
```

For a quick database-only fixture:

```sh
npm run fixtures
npm run cli -- import data/fixture
npm run cli -- rebuild
npm run build
npm run dev
```

Open [the dashboard](http://127.0.0.1:3000). The small fixture does not include media; its article pages correctly report missing assets. Use a fresh database for the course dataset rather than importing a different dataset over the fixture.

For the full course data, start with an empty database:

```sh
python3 scripts/generate.py --archive /absolute/path/db-generation.rar --output data/course --seed 42
npm run cli -- import data/course
npm run cli -- rebuild
npm run media -- data/course convert
npm run media -- data/course upload
npm run media -- data/course verify
npm run build
npm run dev
```

The supplied Python generator is kept as a course input; all application and database coordination code is TypeScript. Dataset generation, media conversion and import are explicit commands, not startup side effects.

## Verification and evaluation

Stop the dashboard before running maintenance CLI commands: a single coordinator owns both database write sessions. Integration tests use the separate `ddbs_test` schema.

```sh
npm test
npm run test:integration
python3 scripts/oracle.py data/course
npm run verify:data
npm run benchmark
```

Measured results and their limits are in [evaluation](docs/evaluation.md). The independent oracle compares exact article counters, user-ID lists, rankings, and partition membership on the full dataset.

## Documentation

- [System manual](docs/manual.md): installation, configuration, operations and recovery.
- [Project report](docs/report.md): design, correctness, evaluation and work allocation.
- [Demo script](docs/demo.md): a repeatable demonstration of the required functionality.
- [Code guide](docs/code-guide.md): how the TypeScript, SQL and browser code fit together.

Required functionality is the current scope. Standby servers, dynamic server membership and migration between data centers are future extensions.
