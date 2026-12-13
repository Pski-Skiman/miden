"""A tiny audio range must not allocate an entire large track in Python."""
import io
import tempfile
import tracemalloc
import unittest
from pathlib import Path

from miden.service.studio import make_handler


class AudioStreamingTests(unittest.TestCase):
    def test_small_range_has_bounded_memory(self):
        with tempfile.TemporaryDirectory() as temporary:
            track = Path(temporary)/'large.ogg'
            with track.open('wb') as out:
                out.write(b'0123456789abcdef' * (512 * 1024))
            handler = object.__new__(make_handler(None, 'test'))
            handler.headers = {'Range': 'bytes=0-15'}
            handler.wfile = io.BytesIO()
            headers = {}
            statuses = []
            handler.send_response = statuses.append
            handler.send_header = lambda k, v: headers.update({k:v})
            handler.end_headers = lambda: None
            tracemalloc.start()
            try:
                handler.send_audio(track)
                _, peak = tracemalloc.get_traced_memory()
            finally:
                tracemalloc.stop()
            self.assertEqual(statuses, [206])
            self.assertEqual(handler.wfile.getvalue(), b'0123456789abcdef')
            self.assertEqual(headers['Content-Range'], 'bytes 0-15/8388608')
            self.assertLess(peak, 512 * 1024, f'16-byte response allocated {peak} bytes')


if __name__ == '__main__':
    unittest.main()
