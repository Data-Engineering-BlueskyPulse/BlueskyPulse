"""Realtime ingestion must not add a fixed interval between micro-batches."""

import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import MagicMock

from bluesky_processing.bronze import write_bronze


class BronzeTriggerTests(unittest.TestCase):
    def setUp(self):
        self.writer = MagicMock()
        for method in ("format", "queryName", "outputMode", "option", "partitionBy", "trigger"):
            getattr(self.writer, method).return_value = self.writer
        self.records = SimpleNamespace(writeStream=self.writer)
        self.settings = SimpleNamespace(
            bronze_raw_dir=Path.cwd() / "data" / "bronze",
            bronze_checkpoint_dir=Path.cwd() / "data" / "checkpoint",
        )

    def test_realtime_uses_default_trigger_without_a_fixed_wait(self):
        query = write_bronze(self.records, self.settings)
        self.writer.trigger.assert_not_called()
        self.writer.start.assert_called_once_with()
        self.assertIs(query, self.writer.start.return_value)

    def test_available_now_retains_its_bounded_trigger(self):
        write_bronze(self.records, self.settings, available_now=True)
        self.writer.trigger.assert_called_once_with(availableNow=True)
        self.writer.start.assert_called_once_with()
