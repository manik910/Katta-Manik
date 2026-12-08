"""Agent 1: Researcher

Uses Google Trends (geo='IN', last 7 days) + YouTube Data API v3 (regionCode='IN',
published within 7 days) to discover and score the top 5 rising topics in the user's
niche for YouTube Shorts (9:16, 45-60s).

Compliance note:
- Only reads public metadata (titles, view counts, publish times, URLs).
- Never downloads or reuses other creators' footage.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
import json
import math
from statistics import median
from typing import Any, Protocol

from googleapiclient.discovery import build
from pytrends.request import TrendReq

from src.config import Settings
from src.state import OfficeState, ScoreBreakdown, TopicCandidate
from src.utils.logger import RunLogger
from src.utils.retry import build_retry_decorator

# Actionable cues that convert cleanly into a 45-60s vertical Short
SHORTS_ACTION_TERMS = {
    "tip",
    "tips",
    "trick",
    "tricks",
    "vs",
    "how",
    "best",
    "tool",
    "tools",
    "python",
    "ai",
    "llm",
    "agent",
    "rag",
    "sql",
    "pandas",
    "prompt",
    "model",
    "roadmap",
    "interview",
    "mistake",
    "free",
    "fast",
    "benchmark",
    "workflow",
}


@dataclass(frozen=True)
class TrendSignal:
    """Normalized Google Trends signal for a candidate topic."""

    topic: str
    growth_value: float  # Percentage growth (e.g., 250.0) or 5000.0 for Breakout
    growth_label: str  # Human-readable label ('Breakout', '+250%', etc.)
    interest_slope: float  # 0-100 momentum score over the last 7 days


@dataclass(frozen=True)
class YouTubeVideoMetric:
    """Public metadata snapshot for a recently published YouTube video."""

    video_id: str
    title: str
    channel_title: str
    published_at: datetime
    view_count: int
    like_count: int

    @property
    def url(self) -> str:
        return f"https://www.youtube.com/watch?v={self.video_id}"

    def views_per_hour(self, now_utc: datetime) -> float:
        age_hours = max((now_utc - self.published_at).total_seconds() / 3600.0, 1.0)
        return self.view_count / age_hours


class TrendsClientProtocol(Protocol):
    """Injectable interface so tests can run deterministically offline."""

    def fetch_rising_topics(
        self,
        niche: str,
        region: str,
        hl: str,
        limit: int = 8,
    ) -> list[TrendSignal]: ...


class YouTubeClientProtocol(Protocol):
    """Injectable interface for YouTube Data API v3 search + statistics."""

    def search_recent_videos(
        self,
        query: str,
        region: str,
        language_iso: str,
        published_after_iso: str,
        max_results: int = 10,
    ) -> list[YouTubeVideoMetric]: ...


class GoogleTrendsClient:
    """Live Google Trends client targeting India over the last 7 days."""

    def __init__(self, max_retries: int = 3, base_delay_sec: float = 2.0) -> None:
        self._retry = build_retry_decorator(
            max_attempts=max_retries,
            base_delay_sec=base_delay_sec,
        )

    def _build_seed_keywords(self, niche: str) -> list[str]:
        cleaned = niche.strip()
        parts = [p.strip() for p in cleaned.replace("&", " and ").split(" and ") if p.strip()]
        seeds: list[str] = []
        for candidate in [cleaned, *parts]:
            short = " ".join(candidate.split()[:4])
            if short and short.lower() not in {s.lower() for s in seeds}:
                seeds.append(short)
        return seeds[:3]

    def fetch_rising_topics(
        self,
        niche: str,
        region: str,
        hl: str,
        limit: int = 8,
    ) -> list[TrendSignal]:
        seeds = self._build_seed_keywords(niche)

        @self._retry
        def _query_pytrends() -> list[TrendSignal]:
            pytrends = TrendReq(hl=hl, tz=330, timeout=(10, 25))
            pytrends.build_payload(
                kw_list=seeds,
                cat=0,
                timeframe="now 7-d",
                geo=region,
                gprop="",
            )
            related = pytrends.related_queries()
            interest_df = pytrends.interest_over_time()

            slope_bonus = 50.0
            if interest_df is not None and not interest_df.empty and seeds[0] in interest_df:
                series = interest_df[seeds[0]].tolist()
                if len(series) >= 4:
                    first_half = sum(series[: len(series) // 2]) / max(len(series) // 2, 1)
                    second_half = sum(series[len(series) // 2 :]) / max(len(series) - len(series) // 2, 1)
                    delta = second_half - first_half
                    slope_bonus = max(20.0, min(100.0, 55.0 + delta * 1.2))

            signals: list[TrendSignal] = []
            seen: set[str] = set()

            for seed in seeds:
                rising_df = (related.get(seed) or {}).get("rising")
                if rising_df is None or rising_df.empty:
                    continue
                for _, row in rising_df.iterrows():
                    query_text = str(row.get("query", "")).strip()
                    if not query_text or query_text.lower() in seen:
                        continue
                    seen.add(query_text.lower())
                    raw_val = row.get("value", 0)
                    # pytrends encodes Breakout as >= 5000 or string 'Breakout'
                    if str(raw_val).lower() == "breakout" or float(raw_val) >= 5000:
                        growth_val = 5000.0
                        growth_label = "Breakout"
                        momentum = min(100.0, 92.0 + (slope_bonus - 50.0) * 0.16)
                    else:
                        growth_val = max(0.0, float(raw_val))
                        growth_label = f"+{int(growth_val)}%"
                        # Log-scaled 0-90 score so +50%..+1000% maps smoothly
                        momentum = min(90.0, 30.0 + math.log10(growth_val + 10.0) * 20.0)
                    signals.append(
                        TrendSignal(
                            topic=query_text,
                            growth_value=growth_val,
                            growth_label=growth_label,
                            interest_slope=round(momentum, 2),
                        )
                    )
                    if len(signals) >= limit:
                        return signals
            return signals

        return _query_pytrends()


class YouTubeDataClient:
    """Live YouTube Data API v3 client for India recent video velocity."""

    def __init__(
        self,
        api_key: str,
        max_retries: int = 3,
        base_delay_sec: float = 2.0,
    ) -> None:
        self._youtube = build("youtube", "v3", developerKey=api_key, cache_discovery=False)
        self._retry = build_retry_decorator(
            max_attempts=max_retries,
            base_delay_sec=base_delay_sec,
        )

    def search_recent_videos(
        self,
        query: str,
        region: str,
        language_iso: str,
        published_after_iso: str,
        max_results: int = 10,
    ) -> list[YouTubeVideoMetric]:
        @self._retry
        def _execute() -> list[YouTubeVideoMetric]:
            search_resp = (
                self._youtube.search()
                .list(
                    part="id,snippet",
                    q=query,
                    type="video",
                    regionCode=region,
                    relevanceLanguage=language_iso,
                    publishedAfter=published_after_iso,
                    order="viewCount",
                    videoDuration="short",
                    maxResults=max_results,
                )
                .execute()
            )

            items = search_resp.get("items", [])
            video_ids = [
                item["id"]["videoId"]
                for item in items
                if item.get("id", {}).get("videoId")
            ]
            if not video_ids:
                return []

            stats_resp = (
                self._youtube.videos()
                .list(
                    part="snippet,statistics",
                    id=",".join(video_ids),
                )
                .execute()
            )

            metrics: list[YouTubeVideoMetric] = []
            for item in stats_resp.get("items", []):
                snippet = item.get("snippet", {})
                stats = item.get("statistics", {})
                published_raw = snippet.get("publishedAt", "")
                try:
                    published_dt = datetime.fromisoformat(published_raw.replace("Z", "+00:00"))
                except ValueError:
                    published_dt = datetime.now(timezone.utc) - timedelta(days=3)

                metrics.append(
                    YouTubeVideoMetric(
                        video_id=item["id"],
                        title=snippet.get("title", ""),
                        channel_title=snippet.get("channelTitle", ""),
                        published_at=published_dt,
                        view_count=int(stats.get("viewCount", 0)),
                        like_count=int(stats.get("likeCount", 0)),
                    )
                )
            return metrics

        return _execute()


def score_topic_candidate(
    topic: str,
    signal: TrendSignal,
    videos: list[YouTubeVideoMetric],
    now_utc: datetime,
    region: str,
    language: str,
) -> TopicCandidate:
    """Compute a transparent 0-100 composite score for a single topic."""
    # 1. Trend momentum (35%)
    trend_score = max(0.0, min(100.0, signal.interest_slope))

    # 2. YouTube velocity (35%) — log-normalized median views/hour
    velocities = [v.views_per_hour(now_utc) for v in videos]
    med_vph = float(median(velocities)) if velocities else 0.0
    # 10 vph -> ~33, 100 vph -> ~66, 1000+ vph -> 100
    youtube_score = min(100.0, math.log10(med_vph + 1.0) * 33.33) if med_vph > 0 else 10.0

    # 3. Competition gap (15%) — strong demand with manageable fresh upload crowding
    sample_count = len(videos)
    if sample_count == 0:
        gap_score = 45.0  # Untapped, needs validation
    else:
        demand_ratio = med_vph / max(sample_count, 1)
        gap_score = min(100.0, 25.0 + math.log10(demand_ratio + 1.0) * 30.0)

    # 4. Shorts format fit (15%) — concise & actionable for 45-60s vertical delivery
    tokens = [t.strip(".,!?#").lower() for t in topic.split() if t.strip()]
    word_count = len(tokens)
    length_score = 80.0 if 2 <= word_count <= 7 else 55.0
    action_hits = sum(1 for tok in tokens if tok in SHORTS_ACTION_TERMS)
    shorts_score = min(100.0, length_score + min(20.0, action_hits * 10.0))

    composite = round(
        trend_score * 0.35
        + youtube_score * 0.35
        + gap_score * 0.15
        + shorts_score * 0.15,
        2,
    )

    breakdown = ScoreBreakdown(
        trend_momentum=round(trend_score, 2),
        youtube_velocity=round(youtube_score, 2),
        competition_gap=round(gap_score, 2),
        shorts_fit=round(shorts_score, 2),
    )

    rationale = (
        f"Trends ({signal.growth_label}, {breakdown.trend_momentum}/100) + "
        f"YouTube India velocity ({med_vph:.1f} views/hr across {sample_count} recent Shorts)."
    )

    return TopicCandidate(
        rank=1,  # Assigned after sorting
        topic=topic,
        query_used=topic,
        region=region,
        language=language,
        composite_score=composite,
        breakdown=breakdown,
        trends_growth_label=signal.growth_label,
        sample_video_count=sample_count,
        median_views_per_hour=round(med_vph, 2),
        reference_urls=[v.url for v in videos[:3]],
        rationale=rationale,
    )


def _derive_fallback_topics_from_youtube(
    niche: str,
    youtube_client: YouTubeClientProtocol,
    region: str,
    language_iso: str,
    published_after_iso: str,
) -> list[TrendSignal]:
    """Fallback topic extraction if Google Trends temporarily rate-limits (HTTP 429)."""
    seed_videos = youtube_client.search_recent_videos(
        query=niche,
        region=region,
        language_iso=language_iso,
        published_after_iso=published_after_iso,
        max_results=12,
    )
    signals: list[TrendSignal] = []
    seen: set[str] = set()
    for vid in seed_videos:
        # Take clean headline phrase before separators like '|' or '#'
        phrase = vid.title.split("|")[0].split("#")[0].strip()
        words = phrase.split()[:7]
        candidate = " ".join(words).strip(" -:")
        if len(candidate) < 8 or candidate.lower() in seen:
            continue
        seen.add(candidate.lower())
        signals.append(
            TrendSignal(
                topic=candidate,
                growth_value=150.0,
                growth_label="YouTube-only fallback",
                interest_slope=62.0,
            )
        )
        if len(signals) >= 6:
            break
    return signals


def make_researcher_node(
    settings: Settings,
    run_logger: RunLogger,
    trends_client: TrendsClientProtocol | None = None,
    youtube_client: YouTubeClientProtocol | None = None,
):
    """Factory returning the LangGraph node function for Agent 1 (Researcher)."""

    def researcher_node(state: OfficeState) -> dict[str, Any]:
        step_logs: list[dict[str, Any]] = []
        errors: list[str] = []

        niche = state.get("niche") or settings.channel_niche
        language = state.get("language") or settings.channel_language
        region = state.get("region") or settings.target_region
        run_id = state["run_id"]
        now_utc = datetime.now(timezone.utc)
        published_after_iso = (now_utc - timedelta(days=7)).strftime("%Y-%m-%dT%H:%M:%SZ")

        step_logs.append(
            run_logger.log_step(
                agent="researcher",
                step="start_research",
                status="started",
                details={
                    "niche": niche,
                    "language": language,
                    "region": region,
                    "window_days": 7,
                },
            )
        )

        # Lazily instantiate live clients only when not injected (e.g. production run)
        active_trends = trends_client or GoogleTrendsClient(
            max_retries=settings.max_retries,
            base_delay_sec=settings.retry_base_delay_sec,
        )
        active_youtube = youtube_client or YouTubeDataClient(
            api_key=settings.require_youtube_api_key(),
            max_retries=settings.max_retries,
            base_delay_sec=settings.retry_base_delay_sec,
        )

        # Step 1: Fetch rising topics from Google Trends (India, 7 days)
        signals: list[TrendSignal] = []
        try:
            signals = active_trends.fetch_rising_topics(
                niche=niche,
                region=region,
                hl=settings.trends_hl,
                limit=8,
            )
            step_logs.append(
                run_logger.log_step(
                    agent="researcher",
                    step="fetch_google_trends",
                    status="completed",
                    details={"signals_found": len(signals)},
                )
            )
        except Exception as exc:
            warning_msg = f"Google Trends unavailable ({type(exc).__name__}: {exc}); falling back to YouTube velocity seeds."
            errors.append(warning_msg)
            step_logs.append(
                run_logger.log_step(
                    agent="researcher",
                    step="fetch_google_trends",
                    status="warning",
                    details={"error": str(exc)},
                )
            )

        # Ensure we always have enough candidates to rank 5 rising topics
        if len(signals) < 5:
            fallback_signals = _derive_fallback_topics_from_youtube(
                niche=niche,
                youtube_client=active_youtube,
                region=region,
                language_iso=settings.language_iso,
                published_after_iso=published_after_iso,
            )
            existing = {s.topic.lower() for s in signals}
            for fb in fallback_signals:
                if fb.topic.lower() not in existing:
                    signals.append(fb)
                    existing.add(fb.topic.lower())
            step_logs.append(
                run_logger.log_step(
                    agent="researcher",
                    step="youtube_seed_backfill",
                    status="completed",
                    details={"total_candidates": len(signals)},
                )
            )

        # Step 2: Validate each candidate against YouTube Data API v3 (last 7 days in India)
        scored_candidates: list[TopicCandidate] = []
        for sig in signals[:8]:
            try:
                videos = active_youtube.search_recent_videos(
                    query=sig.topic,
                    region=region,
                    language_iso=settings.language_iso,
                    published_after_iso=published_after_iso,
                    max_results=8,
                )
                candidate = score_topic_candidate(
                    topic=sig.topic,
                    signal=sig,
                    videos=videos,
                    now_utc=now_utc,
                    region=region,
                    language=language,
                )
                scored_candidates.append(candidate)
            except Exception as exc:
                err_msg = f"YouTube search failed for '{sig.topic}': {exc}"
                errors.append(err_msg)
                step_logs.append(
                    run_logger.log_step(
                        agent="researcher",
                        step="validate_youtube_topic",
                        status="warning",
                        details={"topic": sig.topic, "error": str(exc)},
                    )
                )

        if not scored_candidates:
            fail_msg = "Researcher could not score any topics from Trends or YouTube API."
            errors.append(fail_msg)
            step_logs.append(
                run_logger.log_step(
                    agent="researcher",
                    step="rank_topics",
                    status="failed",
                    details={"error": fail_msg},
                )
            )
            return {
                "research_topics": [],
                "selected_topic": None,
                "step_logs": step_logs,
                "errors": errors,
            }

        # Step 3: Sort descending by composite_score and take top 5
        scored_candidates.sort(key=lambda c: c.composite_score, reverse=True)
        top_five: list[dict[str, Any]] = []
        for idx, item in enumerate(scored_candidates[:5], start=1):
            ranked = item.model_copy(update={"rank": idx})
            top_five.append(ranked.model_dump())

        # Step 4: Persist research brief to output/<run_id>/research_topics.json
        run_out_dir = settings.output_dir / run_id
        run_out_dir.mkdir(parents=True, exist_ok=True)
        artifact_path = run_out_dir / "research_topics.json"
        artifact_path.write_text(
            json.dumps(
                {
                    "run_id": run_id,
                    "generated_at_utc": now_utc.isoformat(),
                    "niche": niche,
                    "language": language,
                    "region": region,
                    "topics": top_five,
                },
                indent=2,
                ensure_ascii=False,
            ),
            encoding="utf-8",
        )

        step_logs.append(
            run_logger.log_step(
                agent="researcher",
                step="persist_research_brief",
                status="completed",
                details={
                    "top_count": len(top_five),
                    "winner": top_five[0]["topic"],
                    "winner_score": top_five[0]["composite_score"],
                    "artifact_path": str(artifact_path),
                },
            )
        )

        return {
            "research_topics": top_five,
            "selected_topic": top_five[0],
            "research_artifact_path": str(artifact_path),
            "step_logs": step_logs,
            "errors": errors,
        }

    return researcher_node
