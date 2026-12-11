# SPDX-License-Identifier: AGPL-3.0-or-later
# File: backend/job_trackr/apps/tests/concurrency.py

from concurrent.futures import ThreadPoolExecutor
from queue import Queue
from time import monotonic, sleep

import pytest
from django.db import connection, connections, transaction


def run_contending_writes(first, second):
    """Hold the first write open until PostgreSQL confirms the second is waiting."""
    worker_pids = Queue()

    def worker():
        try:
            with connection.cursor() as cursor:
                cursor.execute("SET lock_timeout TO '15s'")
                cursor.execute("SELECT pg_backend_pid()")
                worker_pids.put(cursor.fetchone()[0])
            return second()
        finally:
            connections.close_all()

    with ThreadPoolExecutor(max_workers=1) as pool:
        with transaction.atomic():
            first()
            future = pool.submit(worker)
            worker_pid = worker_pids.get(timeout=10)
            deadline = monotonic() + 10
            with connection.cursor() as cursor:
                while monotonic() < deadline:
                    cursor.execute(
                        "SELECT pg_backend_pid() = ANY(pg_blocking_pids(%s))",
                        [worker_pid],
                    )
                    if cursor.fetchone()[0]:
                        break
                    if future.done():
                        future.result()
                        pytest.fail(
                            "Second mutation completed before the first committed"
                        )
                    sleep(0.01)
                else:
                    pytest.fail("Second mutation did not wait for the first")
        return future.result(timeout=10)
