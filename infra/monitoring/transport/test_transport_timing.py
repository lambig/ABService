import contextlib
import io
import json
import unittest
from unittest.mock import patch

from transport_timing import timed_phase


class TransportTimingTest(unittest.TestCase):
    def records(self, output):
        return [json.loads(line.removeprefix('TRANSPORT_TIMING '))
                for line in output.getvalue().splitlines()]

    def test_reports_elapsed_monotonic_time(self):
        output = io.StringIO()
        with contextlib.redirect_stdout(output), \
                patch('transport_timing.time.monotonic', side_effect=[12.0, 15.125]):
            with timed_phase('stack_start'):
                self.assertEqual(self.records(output), [
                    {'phase': 'stack_start', 'event': 'start'}])
        self.assertEqual(self.records(output)[1], {
            'phase': 'stack_start', 'event': 'end', 'status': 'ok', 'seconds': 3.125})

    def test_failure_is_timed_and_propagated_without_logging_its_payload(self):
        output = io.StringIO()
        failure = RuntimeError('synthetic private payload')
        with contextlib.redirect_stdout(output), \
                patch('transport_timing.time.monotonic', side_effect=[2.0, 4.0]):
            with self.assertRaises(RuntimeError) as raised:
                with timed_phase('agent_build'):
                    raise failure
        self.assertIs(raised.exception, failure)
        self.assertNotIn(str(failure), output.getvalue())
        self.assertEqual(self.records(output)[1], {
            'phase': 'agent_build', 'event': 'end', 'status': 'error', 'seconds': 2.0})


    def test_failed_timing_output_does_not_skip_cleanup_body(self):
        for error in (BrokenPipeError('reader closed'), OSError('output unavailable'),
                      ValueError('closed output stream')):
            with self.subTest(error=type(error).__name__):
                cleaned = []
                with patch('transport_timing.print', side_effect=error, create=True):
                    with timed_phase('cleanup'):
                        cleaned.append(True)
                self.assertEqual(cleaned, [True])

    def test_failed_end_output_does_not_replace_body_exception(self):
        failure = RuntimeError('body failed')
        for error in (BrokenPipeError('reader closed'), OSError('output unavailable'),
                      ValueError('closed output stream')):
            with self.subTest(error=type(error).__name__):
                with patch('transport_timing.print', side_effect=[None, error], create=True):
                    with self.assertRaises(RuntimeError) as raised:
                        with timed_phase('remaining_scenarios'):
                            raise failure
                self.assertIs(raised.exception, failure)


if __name__ == '__main__':
    unittest.main()
