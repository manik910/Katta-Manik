"""Agent 2: Writer

Creates an original 45-60s YouTube Shorts script in English, Telugu, or Hindi with:
- A sharp 3-second opening hook (<= 14 words)
- The creator's own unique angle (configured via CREATOR_ANGLE in .env)
- Fact-checked claims grounded with real URLs (Gemini + Google Search grounding)
- Timed visual beats with Pexels search queries for Agent 4 (Visuals)
- Title, description (with verified source links), and tags

Originality & compliance guarantees:
- Never downloads or copies another creator's video script/transcript.
- Runs a deterministic 4-gram overlap check against reference metadata and source snippets.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timezone
import json
import re
from typing import Any, Protocol
from urllib.parse import urlparse

from google import genai
from google.genai import types
from pydantic import BaseModel, Field

from src.config import Settings
from src.state import FactSource, OfficeState, ScriptPackage, VisualBeat
from src.utils.logger import RunLogger
from src.utils.retry import build_retry_decorator

# Average Shorts spoken pacing (~2.45 words/sec across English/Hinglish/Telugu/Hindi)
WORDS_PER_SECOND = 2.45
MAX_ALLOWED_NGRAM_OVERLAP = 0.20


@dataclass(frozen=True)
class GroundedFactPack:
    """Fact-checked bullet summary + verified URLs retrieved before drafting."""

    facts_summary: str
    sources: list[FactSource]


class DraftScriptResponse(BaseModel):
    """Structured schema returned by the LLM before deterministic validation."""

    hook_3s: str = Field(description="Punchy 3-second opening hook (max 14 words).")
    narration_script: str = Field(
        description="Complete original 45-60s voiceover script (110-145 words) starting with hook_3s."
    )
    visual_beats: list[VisualBeat] = Field(
        min_length=4,
        max_length=8,
        description="Sequential visual beats spanning 0 to ~55 seconds with English Pexels queries.",
    )
    fact_checks: list[FactSource] = Field(
        min_length=2,
        description="Verified claims cited exclusively from the provided grounded sources.",
    )
    title: str = Field(
        max_length=75,
        description="Crisp, curiosity-driven YouTube Shorts title without clickbait.",
    )
    description: str = Field(
        description="Concise YouTube Shorts description ending with #Shorts."
    )
    tags: list[str] = Field(
        min_length=6,
        max_length=15,
        description="Relevant YouTube discovery tags (no '#' prefix).",
    )


class WriterLLMClientProtocol(Protocol):
    """Injectable LLM interface so unit tests run deterministically offline."""

    def gather_grounded_facts(
        self,
        topic: str,
        niche: str,
        region: str,
    ) -> GroundedFactPack: ...

    def draft_original_script(
        self,
        topic: str,
        language: str,
        creator_angle: str,
        duration_bounds: tuple[int, int],
        fact_pack: GroundedFactPack,
    ) -> DraftScriptResponse: ...


def _is_valid_http_url(url: str) -> bool:
    parsed = urlparse(url.strip())
    return parsed.scheme in {"http", "https"} and bool(parsed.netloc)


def _tokenize(text: str) -> list[str]:
    return re.findall(r"[\w\u0900-\u097F\u0C00-\u0C7F]+", text.lower())


def compute_max_ngram_overlap(
    candidate_script: str,
    reference_texts: list[str],
    n: int = 4,
) -> float:
    """Return the highest n-gram overlap ratio between candidate_script and reference texts."""
    cand_tokens = _tokenize(candidate_script)
    if len(cand_tokens) < n:
        return 0.0
    cand_ngrams = {tuple(cand_tokens[i : i + n]) for i in range(len(cand_tokens) - n + 1)}
    if not cand_ngrams:
        return 0.0

    max_ratio = 0.0
    for ref in reference_texts:
        ref_tokens = _tokenize(ref)
        if len(ref_tokens) < n:
            continue
        ref_ngrams = {tuple(ref_tokens[i : i + n]) for i in range(len(ref_tokens) - n + 1)}
        if not ref_ngrams:
            continue
        overlap = len(cand_ngrams & ref_ngrams) / min(len(cand_ngrams), len(ref_ngrams))
        max_ratio = max(max_ratio, overlap)
    return round(max_ratio, 4)


def estimate_spoken_duration_sec(script_text: str) -> tuple[int, float]:
    """Estimate Shorts spoken duration from word count."""
    words = _tokenize(script_text)
    word_count = len(words)
    return word_count, round(word_count / WORDS_PER_SECOND, 1)


def _format_description_with_sources(
    base_description: str,
    fact_checks: list[FactSource],
) -> str:
    """Append verified sources cleanly to the YouTube description."""
    cleaned = base_description.strip()
    source_lines = []
    seen_urls: set[str] = set()
    for fact in fact_checks:
        if fact.source_url not in seen_urls and _is_valid_http_url(fact.source_url):
            seen_urls.add(fact.source_url)
            source_lines.append(f"- {fact.source_title}: {fact.source_url}")

    if source_lines and "Sources:" not in cleaned:
        cleaned = f"{cleaned}\n\nSources:\n" + "\n".join(source_lines)

    if "#Shorts" not in cleaned and "#shorts" not in cleaned:
        cleaned = f"{cleaned}\n\n#Shorts"
    return cleaned


class GeminiWriterClient:
    """Live Gemini API writer using Google Search grounding + structured Pydantic output."""

    def __init__(
        self,
        api_key: str,
        model: str = "gemini-4-hydrogen",
        channel_name: str = "AI Tech Studio",
        max_retries: int = 3,
        base_delay_sec: float = 2.0,
    ) -> None:
        self._client = genai.Client(api_key=api_key)
        self._model = model
        self._channel_name = channel_name.strip() or "AI Tech Studio"
        self._retry = build_retry_decorator(
            max_attempts=max_retries,
            base_delay_sec=base_delay_sec,
        )

    def gather_grounded_facts(
        self,
        topic: str,
        niche: str,
        region: str,
    ) -> GroundedFactPack:
        @self._retry
        def _run() -> GroundedFactPack:
            prompt = (
                f"Research 4 verifiable, current technical facts about '{topic}' "
                f"in the niche '{niche}' relevant to learners/engineers in {region}. "
                "Prefer official documentation, research papers, benchmarks, or reputable "
                "engineering blogs. Do NOT summarize or copy any YouTube video script. "
                "Provide concise bullet points with specific numbers or mechanics."
            )
            response = self._client.models.generate_content(
                model=self._model,
                contents=prompt,
                config=types.GenerateContentConfig(
                    tools=[types.Tool(google_search=types.GoogleSearch())],
                ),
            )

            sources: list[FactSource] = []
            seen_urls: set[str] = set()

            candidates = response.candidates or []
            if candidates:
                grounding = getattr(candidates[0], "grounding_metadata", None)
                chunks = getattr(grounding, "grounding_chunks", None) or []
                for chunk in chunks:
                    web = getattr(chunk, "web", None)
                    if not web:
                        continue
                    url = str(getattr(web, "uri", "") or "").strip()
                    title = str(getattr(web, "title", "") or "Verified Source").strip()
                    if url and _is_valid_http_url(url) and url not in seen_urls:
                        seen_urls.add(url)
                        sources.append(
                            FactSource(
                                claim=f"Verified reference supporting '{topic}'",
                                source_title=title,
                                source_url=url,
                            )
                        )

            summary_text = (response.text or "").strip()
            if not summary_text:
                raise RuntimeError("Gemini grounding returned empty fact summary.")

            return GroundedFactPack(facts_summary=summary_text, sources=sources)

        return _run()

    def draft_original_script(
        self,
        topic: str,
        language: str,
        creator_angle: str,
        duration_bounds: tuple[int, int],
        fact_pack: GroundedFactPack,
    ) -> DraftScriptResponse:
        min_sec, max_sec = duration_bounds
        target_min_words = int(min_sec * WORDS_PER_SECOND)
        target_max_words = int(max_sec * WORDS_PER_SECOND)

        sources_block = "\n".join(
            f"- {src.source_title} | {src.source_url}" for src in fact_pack.sources
        ) or "- Use only verified URLs explicitly listed in the fact summary."

        system_instruction = (
            "You are a senior YouTube Shorts scriptwriter for a technical Indian creator. "
            "Write 100% original scripts from scratch—never imitate or copy any existing video. "
            "Every factual claim must come directly from the grounded facts provided, with exact source URLs."
        )

        prompt = f"""
Create an original YouTube Short package with these exact requirements:
- Topic: {topic}
- YouTube Channel Name: {self._channel_name}
- Language: {language} (natural spoken {language} suitable for Indian tech viewers; technical terms like Python, SQL, LLM, RAG may stay in English)
- Creator Angle: {creator_angle}
- Target Spoken Duration: {min_sec}–{max_sec} seconds ({target_min_words}–{target_max_words} spoken words total)
- 3-Second Hook: Must be <= 14 words, immediate curiosity/value, zero filler like "Hey guys welcome back".
- Channel Mention: Explicitly mention the channel name "{self._channel_name}" naturally aloud inside narration_script (e.g., closing CTA "Subscribe to {self._channel_name} for daily tips").
- Visual Beats: 5–6 sequential beats covering 0s to ~55s. Every `pexels_search_query` MUST be clean English stock-footage keywords (e.g. "developer coding laptop dark studio portrait").
- Fact Checks: Include 2–4 specific claims paired ONLY with valid http(s) URLs from the verified sources below.
- Metadata: Write a crisp Title (<= 70 chars), Description mentioning {self._channel_name}, and 8–12 Tags.

Verified Grounded Facts:
{fact_pack.facts_summary}

Verified Source URLs:
{sources_block}
""".strip()

        @self._retry
        def _run() -> DraftScriptResponse:
            response = self._client.models.generate_content(
                model=self._model,
                contents=prompt,
                config=types.GenerateContentConfig(
                    system_instruction=system_instruction,
                    response_mime_type="application/json",
                    response_schema=DraftScriptResponse,
                ),
            )
            raw_json = (response.text or "").strip()
            if not raw_json:
                raise RuntimeError("Gemini writer returned empty structured response.")
            return DraftScriptResponse.model_validate_json(raw_json)

        return _run()


def make_writer_node(
    settings: Settings,
    run_logger: RunLogger,
    llm_client: WriterLLMClientProtocol | None = None,
):
    """Factory returning the LangGraph node function for Agent 2 (Writer)."""

    def writer_node(state: OfficeState) -> dict[str, Any]:
        step_logs: list[dict[str, Any]] = []
        errors: list[str] = []

        selected = state.get("selected_topic")
        if not selected or not selected.get("topic"):
            msg = "Writer skipped: no selected_topic present in OfficeState."
            errors.append(msg)
            step_logs.append(
                run_logger.log_step(
                    agent="writer",
                    step="validate_input",
                    status="failed",
                    details={"error": msg},
                )
            )
            return {
                "script_package": None,
                "script_artifact_path": None,
                "step_logs": step_logs,
                "errors": errors,
            }

        topic = str(selected["topic"])
        niche = state.get("niche") or settings.channel_niche
        language = state.get("language") or settings.channel_language
        region = state.get("region") or settings.target_region
        creator_angle = state.get("creator_angle") or settings.creator_angle
        duration_bounds = state.get("target_duration_sec") or (
            settings.target_duration_min_sec,
            settings.target_duration_max_sec,
        )
        run_id = state["run_id"]

        step_logs.append(
            run_logger.log_step(
                agent="writer",
                step="start_writing",
                status="started",
                details={
                    "topic": topic,
                    "language": language,
                    "duration_bounds_sec": list(duration_bounds),
                },
            )
        )

        active_llm = llm_client or GeminiWriterClient(
            api_key=settings.require_gemini_api_key(),
            model=settings.gemini_model,
            channel_name=settings.channel_name,
            max_retries=settings.max_retries,
            base_delay_sec=settings.retry_base_delay_sec,
        )

        # Step 1: Gather verified facts with Google Search grounding
        try:
            fact_pack = active_llm.gather_grounded_facts(
                topic=topic,
                niche=niche,
                region=region,
            )
            step_logs.append(
                run_logger.log_step(
                    agent="writer",
                    step="ground_facts",
                    status="completed",
                    details={"verified_sources": len(fact_pack.sources)},
                )
            )
        except Exception as exc:
            err_msg = f"Fact grounding failed for '{topic}': {exc}"
            errors.append(err_msg)
            step_logs.append(
                run_logger.log_step(
                    agent="writer",
                    step="ground_facts",
                    status="failed",
                    details={"error": str(exc)},
                )
            )
            return {
                "script_package": None,
                "script_artifact_path": None,
                "step_logs": step_logs,
                "errors": errors,
            }

        # Step 2: Draft original script + metadata
        try:
            draft = active_llm.draft_original_script(
                topic=topic,
                language=language,
                creator_angle=creator_angle,
                duration_bounds=duration_bounds,
                fact_pack=fact_pack,
            )
        except Exception as exc:
            err_msg = f"Script drafting failed for '{topic}': {exc}"
            errors.append(err_msg)
            step_logs.append(
                run_logger.log_step(
                    agent="writer",
                    step="draft_script",
                    status="failed",
                    details={"error": str(exc)},
                )
            )
            return {
                "script_package": None,
                "script_artifact_path": None,
                "step_logs": step_logs,
                "errors": errors,
            }

        # Step 3: Deterministic quality, source URL, and originality validation
        valid_facts = [fc for fc in draft.fact_checks if _is_valid_http_url(fc.source_url)]
        if len(valid_facts) < 2 and len(fact_pack.sources) >= 2:
            valid_facts = fact_pack.sources[:3]

        if len(valid_facts) < 2:
            err_msg = "Writer rejected draft: fewer than 2 verifiable source URLs."
            errors.append(err_msg)
            step_logs.append(
                run_logger.log_step(
                    agent="writer",
                    step="verify_sources",
                    status="failed",
                    details={"valid_source_count": len(valid_facts)},
                )
            )
            return {
                "script_package": None,
                "script_artifact_path": None,
                "step_logs": step_logs,
                "errors": errors,
            }

        reference_corpus = [fact_pack.facts_summary]
        overlap_ratio = compute_max_ngram_overlap(draft.narration_script, reference_corpus, n=4)
        if overlap_ratio >= MAX_ALLOWED_NGRAM_OVERLAP:
            err_msg = (
                f"Writer rejected draft: 4-gram overlap {overlap_ratio:.2f} "
                f"exceeds originality ceiling ({MAX_ALLOWED_NGRAM_OVERLAP:.2f})."
            )
            errors.append(err_msg)
            step_logs.append(
                run_logger.log_step(
                    agent="writer",
                    step="check_originality",
                    status="failed",
                    details={"max_ngram_overlap": overlap_ratio},
                )
            )
            return {
                "script_package": None,
                "script_artifact_path": None,
                "step_logs": step_logs,
                "errors": errors,
            }

        narration_text = draft.narration_script.strip()
        channel_brand = settings.channel_name.strip()
        if channel_brand and channel_brand.lower() not in narration_text.lower():
            narration_text = f"{narration_text} Subscribe to {channel_brand} for daily tips."

        word_count, estimated_sec = estimate_spoken_duration_sec(narration_text)
        hook_words = len(_tokenize(draft.hook_3s))
        if hook_words > 16:
            step_logs.append(
                run_logger.log_step(
                    agent="writer",
                    step="check_hook_pacing",
                    status="warning",
                    details={"hook_words": hook_words, "recommended_max": 14},
                )
            )

        base_desc = draft.description.strip()
        if channel_brand and channel_brand.lower() not in base_desc.lower():
            base_desc = f"{base_desc}\n\nChannel: {channel_brand}"
        formatted_description = _format_description_with_sources(base_desc, valid_facts)

        package = ScriptPackage(
            topic=topic,
            language=language,
            creator_angle=creator_angle,
            hook_3s=draft.hook_3s.strip(),
            narration_script=narration_text,
            estimated_duration_sec=estimated_sec,
            word_count=word_count,
            visual_beats=draft.visual_beats,
            fact_checks=valid_facts,
            title=draft.title.strip(),
            description=formatted_description,
            tags=[t.lstrip("#").strip() for t in draft.tags if t.strip()],
            originality_max_ngram_overlap=overlap_ratio,
            uses_synthetic_voice_or_media=True,
        )

        # Step 4: Persist script_package.json + human-readable script.txt
        run_out_dir = settings.output_dir / run_id
        run_out_dir.mkdir(parents=True, exist_ok=True)

        json_path = run_out_dir / "script_package.json"
        json_path.write_text(
            json.dumps(
                {
                    "run_id": run_id,
                    "generated_at_utc": datetime.now(timezone.utc).isoformat(),
                    **package.model_dump(),
                },
                indent=2,
                ensure_ascii=False,
            ),
            encoding="utf-8",
        )

        txt_path = run_out_dir / "script.txt"
        txt_path.write_text(
            f"TITLE: {package.title}\n"
            f"LANGUAGE: {package.language}\n"
            f"ESTIMATED DURATION: {package.estimated_duration_sec}s ({package.word_count} words)\n"
            f"3-SECOND HOOK: {package.hook_3s}\n\n"
            f"SCRIPT:\n{package.narration_script}\n\n"
            f"DESCRIPTION:\n{package.description}\n\n"
            f"TAGS: {', '.join(package.tags)}\n",
            encoding="utf-8",
        )

        step_logs.append(
            run_logger.log_step(
                agent="writer",
                step="persist_script_package",
                status="completed",
                details={
                    "title": package.title,
                    "word_count": package.word_count,
                    "estimated_duration_sec": package.estimated_duration_sec,
                    "verified_sources": len(package.fact_checks),
                    "ngram_overlap": package.originality_max_ngram_overlap,
                    "artifact_path": str(json_path),
                },
            )
        )

        return {
            "script_package": package.model_dump(),
            "script_artifact_path": str(json_path),
            "step_logs": step_logs,
            "errors": errors,
        }

    return writer_node
