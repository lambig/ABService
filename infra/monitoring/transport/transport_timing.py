"""Monotonic phase timings for the explicit transport integration test."""

from contextlib import contextmanager
import json
import time


def emit_timing(record):
    line = 'TRANSPORT_TIMING ' + json.dumps(record)
    try:
        print(line, flush=True)
    except (OSError, ValueError):
        # Timing output is best effort: a closed/broken stream must neither
        # prevent cleanup nor replace the exception raised by the test body.
        pass


@contextmanager
def timed_phase(name):
    started = time.monotonic()
    emit_timing({'phase': name, 'event': 'start'})
    status = 'error'
    try:
        yield
        status = 'ok'
    finally:
        emit_timing({
            'phase': name, 'event': 'end', 'status': status,
            'seconds': round(time.monotonic() - started, 3),
        })
