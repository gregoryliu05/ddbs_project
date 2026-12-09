# Presentation and demonstration

Confirm the allocated presentation time with the instructor. This sequence covers the required behavior; shorten explanations rather than omit operations.

## Prepare

1. Use the course dataset and retain `generation.json` and `media-manifest.json`.
2. Check the full-data verifier and final media summary; do not substitute fixture results.
3. Start both MySQL instances, the NameNode, and two DataNodes. Check `docker compose ps` and available memory.
4. Stop any dashboard before CLI repair/rebuild/benchmark commands, then start it with `npm run dev`.
5. Open the dashboard, select the latest populated ranking periods, and confirm article 8's video plays. The supplied seed-42 dataset's first video is article 8.
6. Keep the report, manual and evaluation results ready. Explain that the two logical sites run as separate containers on one host.

## Demonstration sequence

### Placement and monitoring

Open Overview. Explain the two User/Read fragments, the two science copies, technology at Site 2, and the daily versus weekly/monthly ranking placement. Point out 10,000 logical articles versus 14,500 physical copies. Show live connections/query rates, row counts/storage and both HDFS DataNodes.

### Unfiltered and filtered queries

Open Users, Articles and Reading history without filters. Filter users by region and articles by category. Filter reading history by user and article. Use a Beijing reader of a technology article to demonstrate the remote article lookup. Show the returned data sources; the user's own details are joined locally.

### Inserts and updates

Use a scratch ID not present in the generated dataset. Insert a user with every required field, update a display field, and change region to show placement changes. Insert a read referencing valid existing user/article IDs; then change its user to demonstrate rerouting. Use an existing science article for a reversible title update and inspect its two physical copies through an offline query or prepared evidence.

For an article insertion, its referenced text/images/video must already exist under that article's HDFS directory; prepare these assets before presenting. Do not improvise a nonexistent filename and describe the resulting error as success. Show category movement on a scratch article prepared with existing assets. Primary IDs stay immutable.

These writes deliberately invalidate statistics. Show the refresh-required state instead of querying an old ranking as if it were current. A live demo changes the dataset; rerun the source-data oracle comparison only after restoring the original dataset or use a separate demo schema.

### Be-Read and popularity

Use Operations to refresh statistics and check completion. Explain that the rebuild starts from both read fragments. Show an article's counts and distinct-user lists; repeated reads count as events while users appear once in a list.

Show daily, weekly and monthly top-five results. Explain the selected UTC period and tie rule. Open a ranked article to show its Be-Read statistics and Article content. Daily ranking storage at Site 1 does not imply all its article details are available locally.

### Media

Open article 8 in the original seed-42 dataset. Show text, images and video. Expand the media-location result to show HDFS path, file length, replication and block locations. Seek within the video to demonstrate byte-range access. Local source files are not served by the application.

### Failure visibility and repair

Only if time permits, stop one project DBMS and show that Overview reports it as unavailable and totals as unknown. Ordinary data operations must fail clearly. Restart the DBMS, restart the application to regain ownership, and repair any interrupted operation before refreshing statistics. Do not claim automatic standby/failover; that is optional future work.

### Evaluation and handoff

Present the exact full-data oracle results and the indexed/scan and batched/row-at-a-time comparisons. State the hardware, sample counts and warm-cache conditions. Finish with the documented consistency limitations, equal team allocation, and how a reviewer can install and rerun the commands from the manual.
