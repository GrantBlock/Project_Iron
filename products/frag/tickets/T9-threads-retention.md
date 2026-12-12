# T9 — Threads per document, pin shot, retention

**Level:** Should · **Branch:** `frag/T9-threads-retention` · **Covers:** D6, D7.

## Build
1. A thread belongs to the document shown (file or web page) where there is one; sessions without a document keep their own thread (A).
2. Pin a shot; Local shots older than 7 days (Settings `retentionDays`) are deleted unless pinned, on start and daily; Shared shots kept until deleted.

## Acceptance
Unit with a fake clock: retention deletes only unpinned old Local shots; pin survives; thread per document reopens with its history.
