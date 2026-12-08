"""Exponential backoff retry helper for external API calls."""

from __future__ import annotations

from typing import Callable, TypeVar

from tenacity import (
    RetryCallState,
    retry,
    retry_if_exception_type,
    stop_after_attempt,
    wait_exponential_jitter,
)

T = TypeVar("T")


def build_retry_decorator(
    max_attempts: int = 3,
    base_delay_sec: float = 2.0,
    retry_exceptions: tuple[type[BaseException], ...] = (Exception,),
    on_retry: Callable[[RetryCallState], None] | None = None,
):
    """Return a tenacity retry decorator with exponential backoff + jitter."""
    return retry(
        reraise=True,
        stop=stop_after_attempt(max_attempts),
        wait=wait_exponential_jitter(initial=base_delay_sec, max=30.0),
        retry=retry_if_exception_type(retry_exceptions),
        before_sleep=on_retry,
    )
