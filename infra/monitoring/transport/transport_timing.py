"""Monotonic phase timings for the explicit transport integration test."""

from contextlib import contextmanager
import json
import time


@contextmanager
def timed_phase(name):
    started = time.monotonic()
    print('TRANSPORT_TIMING ' + json.dumps({'phase': name, 'event': 'start'}), flush=True)
    status = 'error'
    try:
        yield
        status = 'ok'
    finally:
        print('TRANSPORT_TIMING ' + json.dumps({
            'phase': name, 'event': 'end', 'status': status,
            'seconds': round(time.monotonic() - started, 3),
        }), flush=True)
