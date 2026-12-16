import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

from fastapi import HTTPException

import main


class CloudTranscriptionTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.source = Path(directory.name) / "audio.mp3"
        self.source.write_bytes(b"original")
        client = patch.object(main, "OpenAI")
        self.create = client.start().return_value.audio.transcriptions.create
        self.addCleanup(client.stop)

    def test_small_input_passes_through(self):
        self.create.return_value.text = "short"
        with patch.object(main.subprocess, "run") as run:
            self.assertEqual(main.cloud_transcribe(str(self.source), None), "short")
            run.assert_not_called()
        self.assertEqual(Path(self.create.call_args.kwargs["file"].name), self.source)
        self.assertNotIn("prompt", self.create.call_args.kwargs)

    @patch.object(main, "MAX_OPENAI_BYTES", 5)
    def test_oversized_mp3_uses_sorted_parts_and_cleans_up(self):
        def segment(command, check):
            self.assertTrue(check)
            for i in [1, 0]:
                Path(command[-1] % i).write_text(str(i))

        def transcribe(model, file, prompt):
            self.assertEqual((model, prompt), ("whisper-1", "Names"))
            return SimpleNamespace(text=file.read().decode())

        self.create.side_effect = transcribe
        with patch.object(main.subprocess, "run", side_effect=segment):
            self.assertEqual(main.cloud_transcribe(str(self.source), "Names"), "0 1")
        for call in self.create.call_args_list:
            self.assertFalse(Path(call.kwargs["file"].name).exists())

    @patch.object(main, "MAX_OPENAI_BYTES", 5)
    def test_rechecks_all_sizes_before_uploading_any_parts(self):
        def segment(command, check):
            Path(command[-1] % 0).write_bytes(b"ok")
            Path(command[-1] % 1).write_bytes(b"too long")

        with patch.object(main.subprocess, "run", side_effect=segment):
            with self.assertRaises(HTTPException) as error:
                main.cloud_transcribe(str(self.source), None)
        self.assertEqual(error.exception.status_code, 422)
        self.create.assert_not_called()
