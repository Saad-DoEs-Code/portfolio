"""Streams model replies for the live demos. Yields (event, data) tuples the views turn into SSE."""
from __future__ import annotations

import logging
import os
import time
from collections.abc import Iterator

import anthropic
import groq

log = logging.getLogger(__name__)

Event = tuple[str, str]

NOT_CONFIGURED = "This demo is not configured yet (no API credentials on the server)."
BUSY = "The model is busy right now. Try again in a minute."
API_ERROR = "The model returned an error. Try again shortly."
UNREACHABLE = "Could not reach the model. Try again shortly."
TRUNCATED = "Reply cut short to keep the demo snappy."

# Claude models that accept the server-side refusal fallback ("default" routes by refusal category).
FALLBACK_MODELS = {"claude-opus-5-5", "claude-opus-5", "claude-fable-5-1", "claude-fable-5-2", "claude-sonnet-5-5"}

_anthropic_client: anthropic.Anthropic | None = None
_groq_client: groq.Groq | None = None


def _get_client() -> anthropic.Anthropic:
    global _anthropic_client
    if _anthropic_client is None:
        # Credentials resolve from ANTHROPIC_API_KEY or an `ant auth login` profile.
        _anthropic_client = anthropic.Anthropic(timeout=60.0, max_retries=2)
    return _anthropic_client


def _get_groq_client() -> groq.Groq:
    global _groq_client
    if _groq_client is None:
        # A blank `GROQ_API_KEY=` line in .env sets an empty string, which the SDK would send as an
        # empty bearer token; treat blank (or whitespace from pasting) as missing.
        key = os.getenv("GROQ_API_KEY", "").strip()
        if not key:
            raise groq.GroqError("GROQ_API_KEY is not set")
        _groq_client = groq.Groq(api_key=key, timeout=60.0, max_retries=2)
    return _groq_client


def stream_reply(
    *, provider: str, system: str, messages: list[dict], model: str, effort: str, max_tokens: int
) -> Iterator[Event]:
    if provider == "mock":
        yield from _mock_reply(messages)
    elif provider == "groq":
        yield from _groq_reply(system=system, messages=messages, model=model, effort=effort, max_tokens=max_tokens)
    else:
        yield from _claude_reply(system=system, messages=messages, model=model, effort=effort, max_tokens=max_tokens)


# --- Claude -------------------------------------------------------------------


def _claude_reply(*, system: str, messages: list[dict], model: str, effort: str, max_tokens: int) -> Iterator[Event]:
    kwargs: dict = {
        "model": model,
        "max_tokens": max_tokens,
        "system": system,
        "messages": messages,
        "output_config": {"effort": effort},
    }
    if model in FALLBACK_MODELS:
        kwargs["betas"] = ["server-side-fallback-2026-07-01"]
        kwargs["fallbacks"] = "default"

    try:
        with _get_client().beta.messages.stream(**kwargs) as stream:
            for text in stream.text_stream:
                yield "delta", text
            final = stream.get_final_message()
    except anthropic.AuthenticationError:
        log.warning("Claude demo called with invalid credentials")
        yield "error", NOT_CONFIGURED
        return
    except TypeError as exc:
        # With no credentials at all the SDK refuses client-side, before any request is sent.
        if "authentication" not in str(exc).lower():
            raise
        log.warning("Claude demo called with no credentials configured")
        yield "error", NOT_CONFIGURED
        return
    except anthropic.RateLimitError:
        yield "error", BUSY
        return
    except anthropic.APIStatusError as exc:
        log.exception("Claude API error %s", exc.status_code)
        yield "error", API_ERROR
        return
    except anthropic.APIConnectionError:
        log.exception("Could not reach the Claude API")
        yield "error", UNREACHABLE
        return

    if final.stop_reason == "refusal":
        yield "error", "The model declined to answer that one."
    elif final.stop_reason == "max_tokens":
        yield "notice", TRUNCATED


# --- Groq ---------------------------------------------------------------------


def _groq_reply(*, system: str, messages: list[dict], model: str, effort: str, max_tokens: int) -> Iterator[Event]:
    kwargs: dict = {
        "model": model,
        "messages": [{"role": "system", "content": system}, *messages],
        "max_completion_tokens": max_tokens,
        "stream": True,
    }
    # gpt-oss models are reasoning models and take an effort level; other models may reject the field.
    # Their reasoning arrives in delta.reasoning, so delta.content is the answer alone.
    if model.startswith("openai/gpt-oss"):
        kwargs["reasoning_effort"] = effort

    finish = None
    try:
        stream = _get_groq_client().chat.completions.create(**kwargs)
        for chunk in stream:
            if not chunk.choices:
                continue
            choice = chunk.choices[0]
            if choice.delta.content:
                yield "delta", choice.delta.content
            if choice.finish_reason:
                finish = choice.finish_reason
    except groq.AuthenticationError:
        log.warning("Groq demo called with an invalid key")
        yield "error", NOT_CONFIGURED
        return
    except groq.RateLimitError:
        yield "error", BUSY
        return
    except groq.APIStatusError as exc:
        log.exception("Groq API error %s", exc.status_code)
        yield "error", API_ERROR
        return
    except groq.APIConnectionError:
        log.exception("Could not reach the Groq API")
        yield "error", UNREACHABLE
        return
    except groq.GroqError:
        # Raised by the client constructor when GROQ_API_KEY is not set.
        log.warning("Groq demo called with no GROQ_API_KEY configured")
        yield "error", NOT_CONFIGURED
        return

    if finish == "length":
        yield "notice", TRUNCATED


# --- Mock ---------------------------------------------------------------------


def _mock_reply(messages: list[dict]) -> Iterator[Event]:
    """Offline stand-in so the UI can be built and tested without spending tokens."""
    last = messages[-1]["content"] if messages else ""
    if isinstance(last, list):
        last = " ".join(b.get("text", "") for b in last if isinstance(b, dict))
    preview = (last[:80] + "…") if len(last) > 80 else last
    reply = (
        f"(mock model) You said: “{preview}”. "
        "This reply is streamed word by word so the interface behaves like the real thing. "
        "Set LLM_PROVIDER to anthropic or groq and add a key to use a real model."
    )
    for word in reply.split(" "):
        yield "delta", word + " "
        time.sleep(0.02)
