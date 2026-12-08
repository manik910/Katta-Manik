"""Structured JSONL + console step logger for every LangGraph agent."""

from __future__ import annotations

import json
import logging
from pathlib import Path
from typing import Any, Literal

from src.state import StepLogEntry


class RunLogger:
    """Writes human-readable console logs and machine-readable JSONL per run."""

    def __init__(self, run_id: str, logs_dir: Path, level: str = "INFO") -> None:
        self.run_id = run_id
        self.logs_dir = logs_dir
        self.logs_dir.mkdir(parents=True, exist_ok=True)
        self.log_file = self.logs_dir / f"run_{run_id}.jsonl"

        self._logger = logging.getLogger(f"ai_youtube_office.{run_id}")
        self._logger.setLevel(getattr(logging, level.upper(), logging.INFO))
        if not self._logger.handlers:
            handler = logging.StreamHandler()
            formatter = logging.Formatter(
                fmt="%(asctime)s | %(levelname)-7s | %(message)s",
                datefmt="%H:%M:%S",
            )
            handler.setFormatter(formatter)
            self._logger.addHandler(handler)
        self._logger.propagate = False

    def log_step(
        self,
        agent: str,
        step: str,
        status: Literal["started", "completed", "warning", "failed"],
        details: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        entry = StepLogEntry(
            agent=agent,
            step=step,
            status=status,
            details=details or {},
        )
        record = entry.model_dump()
        record["run_id"] = self.run_id

        with self.log_file.open("a", encoding="utf-8") as fh:
            fh.write(json.dumps(record, ensure_ascii=False) + "\n")

        summary = f"[{agent}] {step} -> {status.upper()}"
        if details:
            summary += f" | {json.dumps(details, ensure_ascii=False)}"

        if status == "failed":
            self._logger.error(summary)
        elif status == "warning":
            self._logger.warning(summary)
        else:
            self._logger.info(summary)

        return record
