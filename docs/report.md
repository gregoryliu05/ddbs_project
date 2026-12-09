# A two-site distributed article database with explicit fragmentation and replication

**Course:** Distributed Database Systems

**Team:** Ian Tang (2026403517), Gregory Liu (2026403520)

**Project lead:** Ian Tang

## Abstract

This project implements an article-reading database across two independent MySQL instances, with HDFS for article text, images and video. A TypeScript coordinator applies the required user-region and article-category fragmentation rules, maintains replicated science articles, combines distributed reading histories, and computes article statistics and daily, weekly and monthly popularity rankings. A lightweight dashboard exposes the data and monitors both sites. Evaluation uses 10,000 users, 10,000 articles and one million reading records generated from the supplied course program. An independent source-data oracle matched all 10,000 article aggregates, their user-ID lists, and all 139 ranking windows. Controlled local measurements show the effect of indexing and batched insertion. The system prioritizes correct, visible coordination over uninterrupted availability; standby servers and dynamic server membership are outside the implemented core scope.

## Background and motivation

An article platform stores both structured activity data and unstructured article content. Different user populations can be assigned to different database sites, while shared article categories require replication. This arrangement introduces problems that a single database application does not encounter: determining the correct site for a write, reconstructing complete query results from fragments, avoiding duplicate replicas, and deriving global statistics from locally stored events.

The course project prescribes the data placement rather than asking for an automatically balanced database cluster. Explicit routing therefore makes the relationship between the lecture concepts and the implementation visible. The objective is to implement all required loading, insert/update, query, statistics, ranking, media and monitoring operations with a small application structure that can be explained and evaluated.

## Existing solutions and alternatives

A centralized MySQL database can express local joins and aggregations but does not demonstrate the required fragmentation. A managed sharded database could hide routing, yet its automatic distribution would still have to enforce the project's asymmetric category replicas. The selected design uses ordinary MySQL instances and an application-level global directory and coordinator.

A separate React application and API could provide a richer interface. For the required tables, filters and operational controls, one Express service serving static HTML/CSS and browser TypeScript is sufficient. This keeps application work proportional to the database experiment. The implementation uses explicit SQL through mysql2 rather than an ORM, so query placement, joins, grouping and indexes remain inspectable.

HDFS is included because the project architecture and tutorial identify distributed unstructured storage. The Java filesystem is accessed through WebHDFS HTTP operations, avoiding a separate Java application or a batch-processing framework. No Redis deployment, message broker, Kubernetes cluster, standby database or dynamic membership mechanism is needed for the current scope.

## Problem definition

The logical database consists of User, Article, Read, Be-Read and Popular-Rank, preserving the attributes specified in the brief. Let U1 and U2 be users in Beijing and Hong Kong. Read fragments contain the events of users in the corresponding user fragment. Science articles are present at both sites; technology articles exist only at Site 2. Be-Read follows the article allocation, while daily rankings are stored at Site 1 and weekly/monthly rankings at Site 2.

The implementation must bulk-load source data, accept inserts/updates, query base entities and joined reading histories with and without conditions, derive Be-Read, retrieve the five most popular articles per period with their statistics and media, and expose DBMS status, data quantity/location and workload.

The supplied brief does not define a popularity formula or calendar convention. This implementation defines popularity as the number of read events in the requested period, uses UTC calendar days, Monday-start weeks and calendar months, and breaks ties by numeric article ID. User-ID lists in Be-Read contain distinct users, while counters count events. Repeated reads can therefore make a counter exceed the size of its user list. These choices are explicit rather than inferred from all-time totals.

## Proposed solution

### Architecture

```mermaid
flowchart TD
  Browser[Lightweight dashboard] --> App[TypeScript coordinator]
  CLI[Maintenance commands] --> App
  App --> DB1[MySQL Site 1]
  App --> DB2[MySQL Site 2]
  App --> NN[HDFS NameNode / WebHDFS]
  NN --> DN1[DataNode 1]
  NN --> DN2[DataNode 2]
```

CLI and dashboard access share the same functions; the ownership lock allows one active coordinator. The database modules handle configuration, schema creation, normalization, routing, queries, coordinated writes, rebuilds and monitoring. The media module validates namespaces and streams assets. Docker Compose supplies persistent storage and reproducible service configuration.

### Fragmentation and allocation

User and Read fragments are complete, reconstructable by union, and disjoint under the specified region rules. Read placement is derived horizontal fragmentation: its owner is determined by the referenced user's region. A small in-memory user-to-site directory avoids repeatedly probing both sites for a known user's history.

Article and Be-Read intentionally overlap for science records. The system does not union these replicas as separate logical articles. Site 2 is the canonical article source for global lists and remote technology details; science-only base queries can use Site 1. Daily rankings can contain technology article IDs, so their details and Be-Read rows are retrieved from Site 2 when necessary.

| Logical relation | Site 1 | Site 2 |
| --- | --- | --- |
| User | Beijing | Hong Kong |
| Read | Beijing users' events | Hong Kong users' events |
| Article and Be-Read | Science | Science and technology |
| Popular-Rank | Daily | Weekly and monthly |

IDs use an explicit case-sensitive ASCII collation. Timestamps, counters and flags use numeric columns rather than blindly retaining the generator's string types. Media filename arrays use JSON columns. Indexes support region/category filtering and reading-event lookup by user, article and timestamp. Global references are checked by the application because a read can reference an article absent from its local site.

### Loading and distributed queries

The loader streams the JSON-line generator output, validates fields and global references, and writes bounded batches to the appropriate sites. It keeps the small user/article directory in memory rather than buffering all read records. A persisted fingerprint permits retrying the same interrupted import; another dataset or one modified after loading is not silently overwritten.

Queries push conditions to the relevant sites. A reading-history query joins a read to its co-located user and retrieves article details in a batch. The coordinator merges paginated candidates in a stable timestamp/ID order. It reports data sources separately from coordination metadata checks. A missing required site produces an error rather than a falsely complete result.

### Inserts, updates and consistency

The same validator and write coordinator serve HTTP and CLI callers. User-region changes move dependent reads; article-category changes add or remove science replicas; read-reference changes validate the new entities and reroute the event if necessary. Article mutations validate HDFS media and the browser video representation.

Ownership is held on both MySQL write sessions, and those sessions execute the writes. This prevents a pooled writer continuing independently after its ownership connection disappears. Cross-site changes persist an operation intent before changing fragments. Data operations are gated while placement is intermediate. Idempotent repair completes an interrupted intent and reconciles science copies.

This is not a distributed atomic-commit implementation: local transactions and a recovery gate ensure the application does not expose intermediate data. A failure can make the system temporarily unavailable until repair. Standby/failover functionality remains separate optional work.

### Derived statistics and rankings

Be-Read merges per-article/per-user read aggregates from both sites. Event counters sum across fragments; user-ID lists are merged as sets. Articles without reads receive zero counts and empty lists. Science statistics are copied to both sites.

Popularity is computed from event timestamps, not all-time Be-Read totals. SQL identifies occupied periods, preventing a sparse or current timestamp from causing an unbounded scan of empty historical windows. Top-five article IDs are stored in order. Retrieval joins them with Article and Be-Read, preserving rank order and including text/image/video references.

Writes invalidate a single global analytics generation before changing source data. A rebuild pauses mutations, stages outputs, publishes transactions at each site, and marks results fresh only after both publications complete. Failed publication leaves analytics unavailable; rerunning the rebuild reconstructs it from the source events. Stale statistics never appear as current rankings.

### Unstructured storage and monitoring

HDFS uses one NameNode and two DataNodes with replication factor two. WebHDFS redirects are followed only to configured cluster endpoints. Browser clients access media through Express, which enforces article references and byte ranges. Original FLV videos are retained and converted MP4 files support browser playback. Conversion output and manifests are published atomically, and uploaded bytes are checked against source SHA-256 values.

The dashboard shows database reachability, exact logical/physical row counts, table/index storage, active connections and sampled query rate. Expensive counts refresh separately from live counters. Unavailable data is shown as unknown rather than zero. Media inspection shows HDFS paths, configured replication and actual file block locations. Hosting all services on one laptop demonstrates the distributed software architecture, not independent physical failure domains.

## Solution evaluation

### Dataset and environment

The supplied `genTable_mongoDB10G.py`, seeded with 42 through the documented wrapper, generated 10,000 users, 10,000 articles and 1,000,000 reads. The measured original media size was 16,731,574,428 bytes in 30,496 files; the nominal `10G` filename is not an exact size guarantee. Browser-compatible MP4 files are additional representations. Generation took 20.51 seconds in the recorded run.

The SQL experiments ran on an Apple M5 host with 24 GiB RAM, macOS arm64, Node.js v26.7.0 and MySQL 8.4.13. Both databases used local Docker networking. Other local services were running, so these results describe this environment rather than isolated hardware or a WAN deployment. Raw measurements and checksums are included with the evaluation evidence.

### Correctness

The source-data oracle is a separate Python program that does not import application normalization or ranking code. It independently reconstructs site membership, event counters, distinct-user sets and calendar-window ranking order. Verification matched:

| Item | Site 1 | Site 2 |
| --- | ---: | ---: |
| Users | 5,957 | 4,043 |
| Article copies | 4,500 | 10,000 |
| Read events | 565,705 | 434,295 |

All 10,000 Be-Read rows matched their exact counters and user-ID lists. Science article and statistics replicas matched. All 139 populated ranking windows matched the independent order and correct site allocation. Physical article storage contains 14,500 copies for 10,000 logical articles. HDFS readback verified all 31,005 referenced files, totaling 22,845,727,483 logical bytes including MP4 representations, against their source SHA-256 values. Successful checkpoints were retained across interrupted verification runs.

Automated integration checks exercise inserts/updates, invalid references, case-sensitive IDs, dependent-read movement, category changes, exclusive ownership, loss of an ownership session, repair, dirty analytics and inconsistent generations. Small fixtures cover repeated users, zero-read articles, deterministic ties, UTC boundaries and early-epoch weekly periods. Browser checks confirmed filters/edit forms, five results at each ranking granularity, text/images, video readiness, mobile layout and delayed-response navigation handling. The precise final test and media-verification status is recorded in the evaluation document rather than inferred from code inspection.

### Efficiency

Each query workload had one warm-up followed by ten warm samples. Loading comparisons used three samples on the same 1,000 rows in a temporary table, with equal transaction boundaries.

| Comparison | Median time |
| --- | ---: |
| Indexed user-history query | 0.40 ms |
| Same query with its user index ignored | 115.65 ms |
| Localized user read count, one site | 0.59 ms |
| Same count dispatched to both sites | 0.78 ms |
| Row-at-a-time insertion, 1,000 rows | 520.27 ms |
| Batched insertion, the same 1,000 rows | 8.00 ms |

![Query and loading measurements](results/query-and-load.png)

The indexed query uses the composite user/time/ID index; the comparison forces a scan. Batched insertion reduces request overhead while preserving the same data and transaction scope. The small localization latency difference should not be treated as a WAN benefit: its direct architectural result is reducing data requests from two sites to one. The complete sample distributions and query plans are preserved, including variability rather than only the best observed time.

## Limitations and future work

The coordinator is a single application process and prioritizes correctness over availability during cross-site updates and rebuilds. Queries do not proceed through a required-site outage. Derived data refreshes explicitly rather than on every event. Offset pagination is bounded, and source IDs are immutable. These boundaries keep the implementation small and visible; they are not claims of production-scale availability.

The brief's calendar/scoring semantics and tentative schedule should be confirmed with course staff. No numerical grading outcome is guaranteed by the implementation. Full media integrity, fresh-volume startup and failure visibility were checked through the commands and evidence accompanying this report; rerun the relevant checks after changing the dataset or deployment.

After the required functionality and submission evidence are complete, optional extensions can investigate standby DBMSs, dynamic server addition/removal, and movement between data centers. A cursor interface, incremental analytics and stronger distributed commit protocol are other possible improvements. None is represented as implemented.

## Conclusion

The system implements the prescribed two-site database with explicit data placement, replica-aware queries and coordinated mutations. Independent verification on the complete generated workload establishes exact aggregate and ranking correctness. The measured comparisons show that indexes and batching address the main local efficiency costs. A lightweight interface and shared CLI make the required behavior observable without introducing an additional frontend framework or distributed application infrastructure.

## Work allocation

The team agreed to an equal allocation; Ian Tang is project lead.

| Member | Student ID | Allocation | Responsibility |
| --- | --- | ---: | --- |
| Ian Tang | 2026403517 | 50% | Architecture, schema and fragmentation, write coordination/recovery, distributed queries, application integration and dashboard |
| Gregory Liu | 2026403520 | 50% | Generator and dataset workflow, HDFS/media pipeline, Be-Read/rankings, correctness/performance evaluation, manual and demo preparation |

## References

1. Distributed Database Systems course, *CourseProjectDescription.pdf*, supplied project brief.
2. Distributed Database Systems course, *Project Tutorial.pptx*, supplied tutorial and data-generation instructions.
3. Distributed Database Systems course, architecture, fragmentation/design and distributed-query lecture slides.
4. Apache Hadoop, [WebHDFS REST API](https://hadoop.apache.org/docs/current/hadoop-project-dist/hadoop-hdfs/WebHDFS.html).
5. Apache Hadoop, [HDFS Architecture](https://hadoop.apache.org/docs/r3.4.3/hadoop-project-dist/hadoop-hdfs/HdfsDesign.html).
6. Express, [Serving static files](https://expressjs.com/starter/static-files/).
7. mysql2, [Promise API and prepared statements](https://github.com/sidorares/node-mysql2/blob/master/website/docs/index.mdx).
