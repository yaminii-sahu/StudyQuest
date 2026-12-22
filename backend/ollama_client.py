from __future__ import annotations

import base64
import json
import re
from typing import Any

import httpx

try:
    from backend.config import settings
    from backend.extractor import chunk_pages_with_overlap, parse_marking_scheme_text
except ModuleNotFoundError:
    from config import settings
    from extractor import chunk_pages_with_overlap, parse_marking_scheme_text


class OllamaUnavailableError(RuntimeError):
    """Raised when the configured local Ollama server or model cannot be reached."""


def check_ollama_status() -> dict[str, Any]:
    # Check Gemini first when configured
    if settings.ai_provider in ("auto", "gemini") and settings.gemini_api_key:
        return {
            "available": True,
            "provider": "gemini",
            "server_reachable": True,
            "base_url": "https://generativelanguage.googleapis.com",
            "configured_model": settings.gemini_model,
            "installed_models": [settings.gemini_model],
            "message": f"Connected to Google Gemini ({settings.gemini_model}).",
        }

    if settings.ai_provider == "gemini" and not settings.gemini_api_key:
        return {
            "available": False,
            "provider": "gemini",
            "server_reachable": False,
            "base_url": "https://generativelanguage.googleapis.com",
            "configured_model": settings.gemini_model,
            "installed_models": [],
            "message": (
                "GEMINI_API_KEY is missing in backend/.env. "
                "Add your Gemini API key (or set AI_PROVIDER=ollama) and restart the backend."
            ),
        }

    url = f"{settings.ollama_base_url}/api/tags"
    try:
        with httpx.Client(timeout=4.0) as client:
            resp = client.get(url)
            resp.raise_for_status()
            data = resp.json()
            models = [m.get("name", "") for m in data.get("models", []) if m.get("name")]
            has_exact = any(
                m == settings.ollama_model or m.startswith(f"{settings.ollama_model}:")
                for m in models
            )
            fallback_qwen = next((m for m in models if "qwen" in m.lower()), None)
            active_model = settings.ollama_model if has_exact else (fallback_qwen or (models[0] if models else settings.ollama_model))
            has_model = bool(models)
            return {
                "available": has_model,
                "provider": "ollama",
                "server_reachable": True,
                "base_url": settings.ollama_base_url,
                "configured_model": active_model,
                "installed_models": models,
                "message": (
                    f"Connected to Ollama with model {active_model}."
                    if has_model
                    else (
                        f"Ollama is running, but no models are pulled yet. "
                        f"Run: ollama pull {settings.ollama_model}"
                    )
                ),
            }
    except Exception:
        return {
            "available": False,
            "provider": "ollama",
            "server_reachable": False,
            "base_url": settings.ollama_base_url,
            "configured_model": settings.ollama_model,
            "installed_models": [],
            "message": (
                f"No Gemini API key set and Ollama is unavailable at {settings.ollama_base_url}. "
                f"Set GEMINI_API_KEY in backend/.env or start Ollama (`ollama serve`)."
            ),
        }


def _resolve_model(client: httpx.Client) -> str:
    try:
        resp = client.get(f"{settings.ollama_base_url}/api/tags", timeout=3.0)
        resp.raise_for_status()
        models = [m.get("name", "") for m in resp.json().get("models", []) if m.get("name")]
        if any(m == settings.ollama_model or m.startswith(f"{settings.ollama_model}:") for m in models):
            return settings.ollama_model
        for m in models:
            if "qwen" in m.lower():
                return m
        if models:
            return models[0]
    except Exception:
        pass
    return settings.ollama_model


def _gemini_candidate_models() -> list[str]:
    candidates = [
        settings.gemini_model,
        "gemini-3.5-flash-lite",
        "gemini-flash-latest",
        "gemini-2.5-flash-lite",
        "gemini-3-flash-preview",
        "gemini-3.5-flash",
    ]
    seen: set[str] = set()
    ordered: list[str] = []
    for m in candidates:
        name = m.strip()
        if name and name not in seen:
            seen.add(name)
            ordered.append(name)
    return ordered


def _gemini_post_with_fallback(payload: dict[str, Any], *, error_prefix: str) -> dict[str, Any]:
    headers = {"x-goog-api-key": settings.gemini_api_key}
    last_error = f"{error_prefix}: Request failed."
    for model_name in _gemini_candidate_models():
        url = (
            f"https://generativelanguage.googleapis.com/v1beta/models/"
            f"{model_name}:generateContent"
        )
        try:
            with httpx.Client(timeout=settings.gemini_timeout_seconds) as client:
                resp = client.post(url, headers=headers, json=payload)
            if resp.status_code in (404, 429, 500, 502, 503, 504):
                try:
                    detail = resp.json().get("error", {}).get("message", resp.text)
                except Exception:
                    detail = resp.text
                last_error = f"{error_prefix} ({resp.status_code}): {detail}"
                continue
            if resp.status_code >= 400:
                try:
                    detail = resp.json().get("error", {}).get("message", resp.text)
                except Exception:
                    detail = resp.text
                raise OllamaUnavailableError(f"{error_prefix} ({resp.status_code}): {detail}")
            return resp.json()
        except OllamaUnavailableError:
            raise
        except httpx.TimeoutException as exc:
            last_error = f"Gemini API timed out after {int(settings.gemini_timeout_seconds)}s."
            continue
        except Exception as exc:
            last_error = f"{error_prefix}: {exc}"
            continue
    raise OllamaUnavailableError(last_error)


def _chat_gemini(messages: list[dict[str, str]], *, json_mode: bool = False) -> str:
    if not settings.gemini_api_key:
        raise OllamaUnavailableError(
            "GEMINI_API_KEY is not configured on the backend. Add it to backend/.env."
        )

    system_parts = [m["content"] for m in messages if m.get("role") == "system" and m.get("content")]
    contents = [
        {
            "role": "model" if m.get("role") == "assistant" else "user",
            "parts": [{"text": m["content"]}],
        }
        for m in messages
        if m.get("role") != "system" and m.get("content")
    ]

    payload: dict[str, Any] = {"contents": contents}
    if system_parts:
        payload["systemInstruction"] = {"parts": [{"text": "\n\n".join(system_parts)}]}
    if json_mode:
        payload["generationConfig"] = {"responseMimeType": "application/json"}

    data = _gemini_post_with_fallback(payload, error_prefix="Gemini API error")
    candidates = data.get("candidates") or []
    if not candidates:
        raise OllamaUnavailableError("Gemini returned no candidates.")
    parts = candidates[0].get("content", {}).get("parts") or []
    text = "".join(str(p.get("text", "")) for p in parts).strip()
    if not text:
        raise OllamaUnavailableError("Gemini returned an empty response.")
    return text


def _chat_ollama(messages: list[dict[str, str]], *, json_mode: bool = False) -> str:
    if settings.ai_provider == "gemini" or (
        settings.ai_provider == "auto" and settings.gemini_api_key
    ):
        return _chat_gemini(messages, json_mode=json_mode)

    try:
        with httpx.Client(timeout=settings.ollama_timeout_seconds) as client:
            model_name = _resolve_model(client)
            payload: dict[str, Any] = {
                "model": model_name,
                "messages": messages,
                "stream": False,
            }
            if json_mode:
                payload["format"] = "json"
            resp = client.post(f"{settings.ollama_base_url}/api/chat", json=payload)
            if resp.status_code == 404:
                raise OllamaUnavailableError(
                    f"Model '{model_name}' was not found in Ollama. "
                    f"Run `ollama pull {settings.ollama_model}` and try again."
                )
            resp.raise_for_status()
            body = resp.json()
            content = body.get("message", {}).get("content", "")
            if not isinstance(content, str) or not content.strip():
                raise OllamaUnavailableError(
                    f"Ollama returned an empty response from '{model_name}'."
                )
            return content.strip()
    except OllamaUnavailableError:
        raise
    except httpx.ConnectError as exc:
        raise OllamaUnavailableError(
            f"Cannot connect to local Ollama at {settings.ollama_base_url}. "
            f"Start Ollama (`ollama serve`) and ensure '{settings.ollama_model}' is installed."
        ) from exc
    except httpx.TimeoutException as exc:
        raise OllamaUnavailableError(
            f"Ollama timed out after {int(settings.ollama_timeout_seconds)}s "
            f"waiting for '{settings.ollama_model}'."
        ) from exc
    except Exception as exc:
        raise OllamaUnavailableError(
            f"Ollama request failed ({settings.ollama_model}): {exc}"
        ) from exc


def _extract_json_object(raw: str) -> dict[str, Any]:
    cleaned = raw.strip()
    fence = re.search(r"```(?:json)?\s*([\s\S]*?)```", cleaned)
    if fence:
        cleaned = fence.group(1).strip()
    parsed = json.loads(cleaned)
    if not isinstance(parsed, dict):
        raise ValueError("Expected a JSON object.")
    return parsed


def validate_quiz_questions(raw_questions: Any) -> list[dict[str, Any]]:
    """
    Strictly validates AI-generated multiple-choice questions before showing them to students.
    """
    if not isinstance(raw_questions, list) or len(raw_questions) == 0:
        raise ValueError("Quiz generator returned no questions.")

    validated: list[dict[str, Any]] = []
    for idx, q in enumerate(raw_questions, start=1):
        if not isinstance(q, dict):
            raise ValueError(f"Question {idx} is not an object.")
        prompt = str(q.get("question", "")).strip()
        options = q.get("options")
        correct_index = q.get("correct_index")
        explanation = str(q.get("explanation", "")).strip()
        topic = str(q.get("topic", "")).strip()

        if len(prompt) < 8:
            raise ValueError(f"Question {idx} prompt is too short or missing.")
        if not isinstance(options, list) or len(options) != 4:
            raise ValueError(f"Question {idx} must have exactly 4 options.")
        clean_opts = [str(o).strip() for o in options]
        if any(not o for o in clean_opts) or len(set(o.lower() for o in clean_opts)) != 4:
            raise ValueError(f"Question {idx} options must be 4 distinct non-empty strings.")
        if (
            not isinstance(correct_index, int)
            or isinstance(correct_index, bool)
            or correct_index < 0
            or correct_index > 3
        ):
            raise ValueError(f"Question {idx} correct_index must be an integer 0..3.")
        if len(explanation) < 5:
            raise ValueError(f"Question {idx} is missing an answer explanation.")

        validated.append(
            {
                "id": idx,
                "question": prompt,
                "options": clean_opts,
                "correct_index": correct_index,
                "explanation": explanation,
                "topic": topic or "General",
            }
        )
    return validated


def ask_doubt_assistant(
    *,
    subject_name: str,
    chapter_title: str,
    syllabus_excerpt: str,
    full_syllabus_text: str,
    question: str,
    history: list[dict[str, str]],
) -> dict[str, Any]:
    context = syllabus_excerpt.strip() or full_syllabus_text.strip()[:3000]
    system_prompt = (
        "You are StudyQuest's university doubt assistant. "
        "Answer ONLY using the provided chapter and syllabus context. "
        "Explain concepts in simple language with a short concrete example. "
        "Return strict JSON with keys: "
        '{"answer": string, "source_passage": string, "supported": boolean}. '
        "If the provided syllabus material does NOT support answering the question, "
        'set "supported": false, leave "source_passage": "", and clearly explain that '
        "the supplied syllabus material does not cover this question."
    )
    user_payload = (
        f"Subject: {subject_name}\n"
        f"Chapter: {chapter_title}\n"
        f"Chapter syllabus context:\n\"\"\"\n{context or '(no syllabus context provided)'}\n\"\"\"\n\n"
        f"Student question: {question}"
    )

    messages: list[dict[str, str]] = [{"role": "system", "content": system_prompt}]
    for h in history[-6:]:
        if h.get("role") in ("user", "assistant") and h.get("content"):
            messages.append({"role": h["role"], "content": h["content"]})
    messages.append({"role": "user", "content": user_payload})

    raw = _chat_ollama(messages, json_mode=True)
    try:
        parsed = _extract_json_object(raw)
        answer = str(parsed.get("answer", "")).strip()
        if not answer:
            raise ValueError("Empty answer")
        return {
            "answer": answer,
            "source_passage": str(parsed.get("source_passage", "")).strip(),
            "supported": bool(parsed.get("supported", True)),
        }
    except Exception:
        return {
            "answer": raw,
            "source_passage": "",
            "supported": bool(context),
        }


def generate_chapter_quiz(
    *,
    subject_name: str,
    chapter_title: str,
    syllabus_excerpt: str,
    num_questions: int = 5,
) -> list[dict[str, Any]]:
    context = syllabus_excerpt.strip()
    if not context:
        context = f"{subject_name} - {chapter_title}"

    system_prompt = (
        "You are a university exam quiz generator. "
        "Generate multiple-choice questions strictly grounded in the chapter material. "
        "Return ONLY valid JSON of the form: "
        '{"questions": [{"question": "...", "options": ["A", "B", "C", "D"], '
        '"correct_index": 0, "explanation": "...", "topic": "..."}]}. '
        "Each question must have exactly 4 distinct options, one correct_index (0-3), "
        "and a clear explanation."
    )
    user_prompt = (
        f"Subject: {subject_name}\n"
        f"Chapter: {chapter_title}\n"
        f"Syllabus material:\n\"\"\"\n{context}\n\"\"\"\n\n"
        f"Generate exactly {num_questions} university-level multiple-choice questions."
    )
    raw = _chat_ollama(
        [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_prompt},
        ],
        json_mode=True,
    )
    try:
        parsed = _extract_json_object(raw)
        return validate_quiz_questions(parsed.get("questions"))
    except ValueError as exc:
        raise OllamaUnavailableError(
            f"Generated quiz failed validation: {exc}. Please try regenerating."
        ) from exc
    except json.JSONDecodeError as exc:
        raise OllamaUnavailableError(
            f"Model '{settings.ollama_model}' returned invalid JSON for quiz generation."
        ) from exc


def generate_exam_notes(
    *,
    subject_name: str,
    chapter_title: str,
    syllabus_excerpt: str,
    marking_scheme: list[dict[str, Any]],
) -> dict[str, Any]:
    if not marking_scheme:
        raise ValueError(
            "A university marking scheme is required before generating exam-oriented notes."
        )

    marks_list = [
        f"{m['question_type']} ({m['marks_per_question']} mark{'s' if m['marks_per_question'] != 1 else ''})"
        for m in marking_scheme
    ]
    scheme_summary = "\n".join(f"- {item}" for item in marks_list)

    system_prompt = (
        "You are StudyQuest's exam-oriented notes assistant for university students. "
        "Organize answers STRICTLY by the marks specified in the student's supplied marking scheme. "
        "Include definitions, key points, formulas, and examples where relevant. "
        "Do NOT invent additional mark categories. "
        "Return strict JSON: "
        '{"sections": [{"label": "1-Mark Answers", "marks": 1, "markdown": "..."}], '
        '"summary_markdown": "..."}.'
    )
    user_prompt = (
        f"Subject: {subject_name}\n"
        f"Chapter: {chapter_title}\n"
        f"Syllabus material:\n\"\"\"\n{syllabus_excerpt.strip() or chapter_title}\n\"\"\"\n\n"
        f"Supplied marking scheme:\n{scheme_summary}\n\n"
        "Generate concise, exam-ready AI-assisted notes tailored strictly to these mark weights."
    )
    raw = _chat_ollama(
        [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_prompt},
        ],
        json_mode=True,
    )
    try:
        parsed = _extract_json_object(raw)
        sections = parsed.get("sections", [])
        summary = str(parsed.get("summary_markdown", "")).strip()
        if not isinstance(sections, list) or not sections:
            raise ValueError("Missing sections list")
        lines = [
            f"> *AI-assisted notes generated with {settings.ollama_model} based on your supplied marking scheme.*",
            "",
        ]
        if summary:
            lines.extend([summary, ""])
        clean_sections = []
        for sec in sections:
            label = str(sec.get("label", "Section")).strip()
            marks = sec.get("marks")
            md = str(sec.get("markdown", "")).strip()
            clean_sections.append({"label": label, "marks": marks, "markdown": md})
            lines.extend([f"## {label}", md, ""])
        return {
            "sections": clean_sections,
            "content_markdown": "\n".join(lines).strip(),
        }
    except Exception:
        return {
            "sections": [{"label": "AI-Assisted Exam Notes", "marks": None, "markdown": raw}],
            "content_markdown": (
                f"> *AI-assisted notes generated with {settings.ollama_model}.*\n\n{raw}"
            ),
        }


def _normalize_pages(raw_pages: Any, fallback_pages: list[int]) -> list[int]:
    if not isinstance(raw_pages, list):
        return fallback_pages
    cleaned = sorted({int(p) for p in raw_pages if isinstance(p, (int, float)) and int(p) > 0})
    return cleaned or fallback_pages


def validate_parsed_syllabus(raw_obj: Any, chunk_pages: list[int]) -> dict[str, Any]:
    """
    Validates the AI syllabus parser JSON strictly on the backend.
    Preserves Subject -> Unit -> (optional Chapter) -> Topic hierarchy and source pages.
    """
    if not isinstance(raw_obj, dict):
        raise ValueError("AI syllabus parser must return a JSON object.")

    raw_subjects = raw_obj.get("subjects")
    if not isinstance(raw_subjects, list):
        raise ValueError("Missing 'subjects' array in AI response.")

    validated_subjects: list[dict[str, Any]] = []
    for s in raw_subjects:
        if not isinstance(s, dict):
            continue
        s_name = str(s.get("name", "")).strip()
        if not s_name:
            continue
        s_code = str(s.get("subject_code") or "").strip()
        s_pages = _normalize_pages(s.get("source_pages"), chunk_pages)
        s_ambig = bool(s.get("ambiguous", False))
        s_reason = str(s.get("ambiguity_reason") or "").strip()

        raw_units = s.get("units")
        if not isinstance(raw_units, list):
            raw_units = []

        validated_units: list[dict[str, Any]] = []
        for u_idx, u in enumerate(raw_units, start=1):
            if not isinstance(u, dict):
                continue
            u_title = str(u.get("title", "")).strip()
            if not u_title:
                continue
            u_num = str(u.get("number") or u_idx).strip()
            u_pages = _normalize_pages(u.get("source_pages"), s_pages)
            u_ambig = bool(u.get("ambiguous", False))
            u_reason = str(u.get("ambiguity_reason") or "").strip()

            validated_chapters: list[dict[str, Any]] = []
            raw_chapters = u.get("chapters")
            if isinstance(raw_chapters, list):
                for c in raw_chapters:
                    if not isinstance(c, dict):
                        continue
                    c_title = str(c.get("title", "")).strip()
                    if not c_title:
                        continue
                    c_pages = _normalize_pages(c.get("source_pages"), u_pages)
                    c_topics: list[dict[str, Any]] = []
                    if isinstance(c.get("topics"), list):
                        for t in c["topics"]:
                            if isinstance(t, dict) and str(t.get("title", "")).strip():
                                c_topics.append(
                                    {
                                        "title": str(t["title"]).strip(),
                                        "source_pages": _normalize_pages(t.get("source_pages"), c_pages),
                                        "ambiguous": bool(t.get("ambiguous", False)),
                                        "ambiguity_reason": str(t.get("ambiguity_reason") or "").strip(),
                                    }
                                )
                            elif isinstance(t, str) and t.strip():
                                c_topics.append(
                                    {
                                        "title": t.strip(),
                                        "source_pages": c_pages,
                                        "ambiguous": False,
                                        "ambiguity_reason": "",
                                    }
                                )
                    validated_chapters.append(
                        {
                            "title": c_title,
                            "source_pages": c_pages,
                            "ambiguous": bool(c.get("ambiguous", False)),
                            "ambiguity_reason": str(c.get("ambiguity_reason") or "").strip(),
                            "topics": c_topics,
                        }
                    )

            # Topics directly under a unit (when no chapter headings exist)
            validated_unit_topics: list[dict[str, Any]] = []
            raw_topics = u.get("topics")
            if isinstance(raw_topics, list):
                for t in raw_topics:
                    if isinstance(t, dict) and str(t.get("title", "")).strip():
                        validated_unit_topics.append(
                            {
                                "title": str(t["title"]).strip(),
                                "source_pages": _normalize_pages(t.get("source_pages"), u_pages),
                                "ambiguous": bool(t.get("ambiguous", False)),
                                "ambiguity_reason": str(t.get("ambiguity_reason") or "").strip(),
                            }
                        )
                    elif isinstance(t, str) and t.strip():
                        validated_unit_topics.append(
                            {
                                "title": t.strip(),
                                "source_pages": u_pages,
                                "ambiguous": False,
                                "ambiguity_reason": "",
                            }
                        )

            validated_units.append(
                {
                    "number": u_num,
                    "title": u_title,
                    "source_pages": u_pages,
                    "ambiguous": u_ambig,
                    "ambiguity_reason": u_reason,
                    "chapters": validated_chapters,
                    "topics": validated_unit_topics,
                }
            )

        validated_subjects.append(
            {
                "name": s_name,
                "subject_code": s_code,
                "source_pages": s_pages,
                "ambiguous": s_ambig,
                "ambiguity_reason": s_reason,
                "units": validated_units,
            }
        )

    raw_scheme = raw_obj.get("marking_scheme")
    clean_scheme: list[dict[str, Any]] = []
    if isinstance(raw_scheme, list):
        for item in raw_scheme:
            if not isinstance(item, dict):
                continue
            qt = str(item.get("question_type", "")).strip()
            mpq = item.get("marks_per_question")
            qcnt = item.get("question_count", 1)
            if qt and isinstance(mpq, int) and mpq > 0:
                clean_scheme.append(
                    {
                        "question_type": qt,
                        "marks_per_question": mpq,
                        "question_count": int(qcnt) if isinstance(qcnt, int) and qcnt > 0 else 1,
                    }
                )

    return {
        "subjects": validated_subjects,
        "marking_scheme": clean_scheme,
        "exam_pattern_notes": str(raw_obj.get("exam_pattern_notes") or "").strip(),
    }


def merge_parsed_syllabi(chunks: list[dict[str, Any]]) -> dict[str, Any]:
    """
    Merges overlapping chunk extractions into one deduplicated hierarchy,
    preserving original order and combining source_pages.
    """
    subjects_by_key: dict[tuple[str, str], dict[str, Any]] = {}
    ordered_subjects: list[dict[str, Any]] = []
    scheme_seen: set[tuple[str, int]] = set()
    merged_scheme: list[dict[str, Any]] = []
    pattern_notes: list[str] = []

    for chunk in chunks:
        if chunk.get("exam_pattern_notes"):
            note = str(chunk["exam_pattern_notes"]).strip()
            if note and note not in pattern_notes:
                pattern_notes.append(note)

        for ms in chunk.get("marking_scheme", []):
            k = (ms["question_type"].lower(), int(ms["marks_per_question"]))
            if k not in scheme_seen:
                scheme_seen.add(k)
                merged_scheme.append(ms)

        for sub in chunk.get("subjects", []):
            s_key = (sub["name"].strip().lower(), sub.get("subject_code", "").strip().lower())
            if s_key not in subjects_by_key:
                new_sub = {
                    "name": sub["name"],
                    "subject_code": sub.get("subject_code", ""),
                    "source_pages": list(sub.get("source_pages", [])),
                    "ambiguous": bool(sub.get("ambiguous", False)),
                    "ambiguity_reason": sub.get("ambiguity_reason", ""),
                    "units": [],
                    "_unit_map": {},
                }
                subjects_by_key[s_key] = new_sub
                ordered_subjects.append(new_sub)
            target_sub = subjects_by_key[s_key]
            target_sub["source_pages"] = sorted(
                set(target_sub["source_pages"]) | set(sub.get("source_pages", []))
            )

            for unit in sub.get("units", []):
                u_key = (unit.get("number", "").strip().lower(), unit["title"].strip().lower())
                if u_key not in target_sub["_unit_map"]:
                    new_unit = {
                        "number": unit.get("number", ""),
                        "title": unit["title"],
                        "source_pages": list(unit.get("source_pages", [])),
                        "ambiguous": bool(unit.get("ambiguous", False)),
                        "ambiguity_reason": unit.get("ambiguity_reason", ""),
                        "chapters": [],
                        "topics": [],
                        "_chap_map": {},
                        "_topic_keys": set(),
                    }
                    target_sub["_unit_map"][u_key] = new_unit
                    target_sub["units"].append(new_unit)
                target_unit = target_sub["_unit_map"][u_key]
                target_unit["source_pages"] = sorted(
                    set(target_unit["source_pages"]) | set(unit.get("source_pages", []))
                )

                # Merge direct unit topics
                for t in unit.get("topics", []):
                    t_key = t["title"].strip().lower()
                    if t_key not in target_unit["_topic_keys"]:
                        target_unit["_topic_keys"].add(t_key)
                        target_unit["topics"].append(dict(t))
                    else:
                        for existing_t in target_unit["topics"]:
                            if existing_t["title"].strip().lower() == t_key:
                                existing_t["source_pages"] = sorted(
                                    set(existing_t["source_pages"]) | set(t.get("source_pages", []))
                                )

                # Merge explicit chapters & their topics
                for ch in unit.get("chapters", []):
                    c_key = ch["title"].strip().lower()
                    if c_key not in target_unit["_chap_map"]:
                        new_ch = {
                            "title": ch["title"],
                            "source_pages": list(ch.get("source_pages", [])),
                            "ambiguous": bool(ch.get("ambiguous", False)),
                            "ambiguity_reason": ch.get("ambiguity_reason", ""),
                            "topics": [],
                            "_topic_keys": set(),
                        }
                        target_unit["_chap_map"][c_key] = new_ch
                        target_unit["chapters"].append(new_ch)
                    target_ch = target_unit["_chap_map"][c_key]
                    target_ch["source_pages"] = sorted(
                        set(target_ch["source_pages"]) | set(ch.get("source_pages", []))
                    )
                    for t in ch.get("topics", []):
                        t_key = t["title"].strip().lower()
                        if t_key not in target_ch["_topic_keys"]:
                            target_ch["_topic_keys"].add(t_key)
                            target_ch["topics"].append(dict(t))
                        else:
                            for existing_t in target_ch["topics"]:
                                if existing_t["title"].strip().lower() == t_key:
                                    existing_t["source_pages"] = sorted(
                                        set(existing_t["source_pages"]) | set(t.get("source_pages", []))
                                    )

    # Strip internal dedup helpers
    for sub in ordered_subjects:
        sub.pop("_unit_map", None)
        for u in sub["units"]:
            u.pop("_chap_map", None)
            u.pop("_topic_keys", None)
            for c in u["chapters"]:
                c.pop("_topic_keys", None)

    return {
        "subjects": ordered_subjects,
        "marking_scheme": merged_scheme,
        "exam_pattern_notes": "\n".join(pattern_notes),
    }


def parse_syllabus_pages_with_ai(
    *,
    pages: list[dict[str, Any]],
    filename: str = "",
) -> dict[str, Any]:
    """
    Parses page-by-page syllabus text using the backend AI model (Ollama/Qwen).
    Splits long PDFs into overlapping page sections, validates each JSON response,
    merges duplicates, and flags ambiguous headings instead of guessing.
    """
    if not pages:
        raise ValueError("Cannot run AI syllabus parser on empty extracted text.")

    use_gemini = settings.ai_provider == "gemini" or (
        settings.ai_provider == "auto" and bool(settings.gemini_api_key)
    )
    chunks = chunk_pages_with_overlap(
        pages,
        chunk_size=8 if use_gemini else 4,
        overlap=1,
    )

    system_prompt = (
        "You are a precise university syllabus parser. Extract ONLY what is explicitly present in the provided syllabus pages. "
        "Preserve original wording and order. NEVER invent missing chapters, topics, or marking schemes. "
        "Keep exam patterns and marking schemes separate from the topic hierarchy. "
        "If a heading is ambiguous or unclear, set \"ambiguous\": true and provide \"ambiguity_reason\" instead of guessing.\n\n"
        "Return STRICT JSON matching this exact schema:\n"
        "{\n"
        '  "subjects": [\n'
        "    {\n"
        '      "name": "Subject Name",\n'
        '      "subject_code": "CS101 or empty string",\n'
        '      "source_pages": [1],\n'
        '      "ambiguous": false,\n'
        '      "ambiguity_reason": "",\n'
        '      "units": [\n'
        "        {\n"
        '          "number": "1",\n'
        '          "title": "Unit Title",\n'
        '          "source_pages": [1],\n'
        '          "ambiguous": false,\n'
        '          "ambiguity_reason": "",\n'
        '          "chapters": [\n'
        "            {\n"
        '              "title": "Explicit Chapter Title",\n'
        '              "source_pages": [1],\n'
        '              "ambiguous": false,\n'
        '              "ambiguity_reason": "",\n'
        '              "topics": [{"title": "Topic Title", "source_pages": [1], "ambiguous": false}]\n'
        "            }\n"
        "          ],\n"
        '          "topics": [{"title": "Direct Unit Topic (only when no chapter headings exist)", "source_pages": [1], "ambiguous": false}]\n'
        "        }\n"
        "      ]\n"
        "    }\n"
        "  ],\n"
        '  "marking_scheme": [{"question_type": "Short Answer", "marks_per_question": 2, "question_count": 5}],\n'
        '  "exam_pattern_notes": ""\n'
        "}"
    )

    def _process_chunk(chunk: list[dict[str, Any]]) -> dict[str, Any]:
        chunk_page_nums = [int(p["page"]) for p in chunk]
        formatted_pages = "\n\n".join(
            f"=== PAGE {p['page']} ===\n{p['text']}" for p in chunk
        )
        user_prompt = (
            f"Source file: {filename or 'syllabus.pdf'}\n"
            f"Pages included: {chunk_page_nums}\n\n"
            f"{formatted_pages}"
        )
        raw = _chat_ollama(
            [
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_prompt},
            ],
            json_mode=True,
        )
        try:
            obj = _extract_json_object(raw)
            return validate_parsed_syllabus(obj, chunk_page_nums)
        except Exception as exc:
            raise OllamaUnavailableError(
                f"AI syllabus parser returned invalid structured JSON: {exc}"
            ) from exc

    if len(chunks) > 1 and use_gemini:
        from concurrent.futures import ThreadPoolExecutor

        with ThreadPoolExecutor(max_workers=min(4, len(chunks))) as pool:
            parsed_chunks = list(pool.map(_process_chunk, chunks))
    else:
        parsed_chunks = [_process_chunk(chunk) for chunk in chunks]

    merged = merge_parsed_syllabi(parsed_chunks)
    if not merged["marking_scheme"]:
        full_text = "\n".join(p["text"] for p in pages)
        merged["marking_scheme"] = parse_marking_scheme_text(full_text)
    return merged


def parse_syllabus_image_with_ai(
    *,
    image_bytes: bytes,
    mime_type: str,
    filename: str = "",
) -> dict[str, Any]:
    """
    Extracts structured syllabus hierarchy from an uploaded image (.png/.jpg/.webp)
    using Gemini Vision when GEMINI_API_KEY is configured, or local Ollama multimodal.
    """
    if not image_bytes:
        raise ValueError("Uploaded image is empty.")

    b64 = base64.b64encode(image_bytes).decode("ascii")
    prompt = (
        f"Source image: {filename or 'syllabus.png'}. "
        "Extract ONLY the syllabus subjects, units, chapters, topics, and any marking scheme visible in this image. "
        "Preserve original wording and order. Never invent missing items. "
        "Return strict JSON matching: "
        '{"subjects":[{"name":"","subject_code":"","source_pages":[1],"ambiguous":false,"ambiguity_reason":"",'
        '"units":[{"number":"1","title":"","source_pages":[1],"ambiguous":false,"ambiguity_reason":"",'
        '"chapters":[{"title":"","source_pages":[1],"ambiguous":false,"topics":[{"title":"","source_pages":[1]}]}],'
        '"topics":[{"title":"","source_pages":[1]}]}]}],'
        '"marking_scheme":[{"question_type":"","marks_per_question":1,"question_count":1}],"exam_pattern_notes":""}.'
    )

    use_gemini = settings.ai_provider == "gemini" or (
        settings.ai_provider == "auto" and bool(settings.gemini_api_key)
    )

    if use_gemini:
        if not settings.gemini_api_key:
            raise OllamaUnavailableError(
                "GEMINI_API_KEY is not set. Add it to backend/.env to extract syllabi from images."
            )
        payload = {
            "contents": [
                {
                    "role": "user",
                    "parts": [
                        {"text": prompt},
                        {"inlineData": {"mimeType": mime_type, "data": b64}},
                    ],
                }
            ],
            "generationConfig": {"responseMimeType": "application/json"},
        }
        data = _gemini_post_with_fallback(payload, error_prefix="Gemini Vision error")
        parts = (data.get("candidates") or [{}])[0].get("content", {}).get("parts") or []
        raw = "".join(str(p.get("text", "")) for p in parts).strip()
    else:
        try:
            with httpx.Client(timeout=settings.ollama_timeout_seconds) as client:
                model_name = _resolve_model(client)
                resp = client.post(
                    f"{settings.ollama_base_url}/api/chat",
                    json={
                        "model": model_name,
                        "messages": [{"role": "user", "content": prompt, "images": [b64]}],
                        "format": "json",
                        "stream": False,
                    },
                )
                if resp.status_code >= 400:
                    raise OllamaUnavailableError(
                        f"Local model '{model_name}' does not support image OCR/vision. "
                        "Add GEMINI_API_KEY in backend/.env for image extraction, upload a searchable PDF, or add the syllabus manually."
                    )
                raw = str(resp.json().get("message", {}).get("content", "")).strip()
        except OllamaUnavailableError:
            raise
        except Exception as exc:
            raise OllamaUnavailableError(
                f"Image extraction requires Gemini Vision (GEMINI_API_KEY in backend/.env) or a vision-capable Ollama model: {exc}"
            ) from exc

    try:
        obj = _extract_json_object(raw)
        return validate_parsed_syllabus(obj, [1])
    except Exception as exc:
        raise OllamaUnavailableError(
            f"Could not parse structured syllabus from image ({exc}). Try a clearer photo, upload a PDF, or add manually."
        ) from exc


def validate_ai_study_plan(
    raw_obj: Any,
    *,
    from_date: str,
    default_daily_minutes: int,
    availability_by_date: dict[str, int] | None,
    chapters_by_id: dict[int, dict[str, Any]],
    exclude_exam_day: bool = True,
    enforce_no_gaps: bool = True,
) -> dict[str, Any]:
    """Validate AI-generated study plan JSON against all hard constraints."""
    from datetime import date as _date

    if not isinstance(raw_obj, dict):
        raise ValueError("AI plan must be a JSON object.")
    raw_allocs = raw_obj.get("allocations")
    if not isinstance(raw_allocs, list):
        raise ValueError("AI plan JSON must contain an 'allocations' array.")

    overrides = availability_by_date or {}
    from_d = _date.fromisoformat(from_date)
    seen_pairs: set[tuple[str, int]] = set()
    used_by_date: dict[str, int] = {}
    used_by_topic: dict[int, int] = {}
    validated: list[dict[str, Any]] = []

    for idx, item in enumerate(raw_allocs):
        if not isinstance(item, dict):
            raise ValueError(f"Allocation #{idx + 1} is not an object.")
        d_str = str(item.get("date") or "").strip()
        try:
            d_obj = _date.fromisoformat(d_str)
        except ValueError as exc:
            raise ValueError(f"Allocation #{idx + 1} has invalid date '{d_str}'.") from exc
        if d_obj < from_d:
            raise ValueError(f"Allocation #{idx + 1} schedules past date '{d_str}' before '{from_date}'.")

        raw_tid = item.get("topic_id", item.get("chapter_id"))
        try:
            tid = int(raw_tid)
        except (TypeError, ValueError) as exc:
            raise ValueError(f"Allocation #{idx + 1} has invalid topic_id '{raw_tid}'.") from exc
        if tid not in chapters_by_id:
            raise ValueError(f"Allocation #{idx + 1} references unknown topic_id {tid}.")

        ch = chapters_by_id[tid]
        if ch.get("status") == "completed" or int(ch.get("remaining_minutes", 0)) <= 0:
            raise ValueError(f"Allocation #{idx + 1} schedules already-completed topic_id {tid}.")

        raw_dur = item.get("duration_minutes", item.get("minutes"))
        try:
            dur = int(raw_dur)
        except (TypeError, ValueError) as exc:
            raise ValueError(f"Allocation #{idx + 1} has invalid duration_minutes '{raw_dur}'.") from exc
        if dur <= 0:
            raise ValueError(f"Allocation #{idx + 1} has non-positive duration {dur}.")

        pair = (d_str, tid)
        if pair in seen_pairs:
            raise ValueError(f"Duplicate allocation for topic_id {tid} on {d_str}.")
        seen_pairs.add(pair)

        exam_str = str(ch.get("exam_date") or "").strip()
        if exam_str:
            exam_d = _date.fromisoformat(exam_str)
            if (exclude_exam_day and d_obj >= exam_d) or (not exclude_exam_day and d_obj > exam_d):
                raise ValueError(
                    f"Topic '{ch.get('title')}' scheduled on {d_str}, which is on/after exam date {exam_str}."
                )

        cap = int(overrides[d_str]) if d_str in overrides else int(default_daily_minutes)
        next_day_total = used_by_date.get(d_str, 0) + dur
        if next_day_total > cap:
            raise ValueError(
                f"Day {d_str} exceeds daily limit ({next_day_total} min > {cap} min)."
            )
        used_by_date[d_str] = next_day_total

        next_topic_total = used_by_topic.get(tid, 0) + dur
        rem_allowed = int(ch["remaining_minutes"])
        if next_topic_total > rem_allowed:
            raise ValueError(
                f"Topic {tid} total scheduled minutes ({next_topic_total}) exceeds remaining ({rem_allowed})."
            )
        used_by_topic[tid] = next_topic_total

        validated.append(
            {
                "chapter_id": tid,
                "subject_id": int(ch["subject_id"]),
                "chapter_title": str(ch["title"]),
                "subject_name": str(ch["subject_name"]),
                "date": d_str,
                "minutes": dur,
                "difficulty": int(ch["difficulty"]),
                "exam_date": exam_str,
                "sort_order": idx,
            }
        )

    validated.sort(key=lambda a: (a["date"], a["sort_order"]))
    for pos, a in enumerate(validated):
        a["sort_order"] = pos

    raw_rev = raw_obj.get("revision_days") or []
    revision_days: list[dict[str, str]] = []
    revision_dates_set: set[str] = set()
    if isinstance(raw_rev, list):
        for r in raw_rev:
            if isinstance(r, dict) and r.get("date") and r.get("subject"):
                rd = str(r["date"]).strip()
                try:
                    if _date.fromisoformat(rd) >= from_d:
                        revision_dates_set.add(rd)
                        revision_days.append(
                            {
                                "date": rd,
                                "subject": str(r["subject"]).strip(),
                                "note": str(r.get("note") or "Revision").strip(),
                            }
                        )
                except ValueError:
                    continue

    # Enforce starting from today (from_date) and no unexplained gaps
    if enforce_no_gaps and validated:
        from datetime import timedelta as _timedelta
        first_cap = int(overrides[from_date]) if from_date in overrides else int(default_daily_minutes)
        if first_cap > 0 and used_by_date.get(from_date, 0) == 0 and from_date not in revision_dates_set:
            raise ValueError(f"Plan must start on today ({from_date}), not skip today.")
        max_d = _date.fromisoformat(validated[-1]["date"])
        cursor_d = from_d
        while cursor_d < max_d:
            c_str = cursor_d.isoformat()
            c_cap = int(overrides[c_str]) if c_str in overrides else int(default_daily_minutes)
            if c_cap > 0 and used_by_date.get(c_str, 0) == 0 and c_str not in revision_dates_set:
                raise ValueError(f"Plan has an unexplained gap day on {c_str} before later study tasks.")
            cursor_d += _timedelta(days=1)

    return {"allocations": validated, "revision_days": revision_days}


def generate_study_plan_with_ai(
    *,
    from_date: str,
    default_daily_minutes: int,
    availability_by_date: dict[str, int] | None,
    chapters: list[dict[str, Any]],
    backlog: list[dict[str, Any]],
    exclude_exam_day: bool = True,
) -> dict[str, Any]:
    """
    Generate a study plan via the configured AI provider (Gemini or Ollama),
    sending only anonymized topic/date/limit data (no personal details),
    validating strictly and retrying once on validation failure.
    """
    pending = [
        c for c in chapters
        if c.get("status") != "completed" and int(c.get("remaining_minutes", 0)) > 0
    ]
    if not pending:
        return {"allocations": [], "revision_days": []}

    chapters_by_id = {int(c["id"]): c for c in pending}
    backlog_ids = {int(b["chapter_id"]) for b in backlog}

    # Strictly anonymized payload: no user name, email, university, course, or semester
    ai_input = {
        "today": from_date,
        "daily_study_limit_minutes": int(default_daily_minutes),
        "date_overrides": availability_by_date or {},
        "topics": [
            {
                "topic_id": int(c["id"]),
                "subject": str(c["subject_name"]),
                "title": str(c["title"]),
                "remaining_minutes": int(c["remaining_minutes"]),
                "difficulty": int(c["difficulty"]),
                "exam_date": str(c.get("exam_date") or "").strip() or None,
                "in_backlog": int(c["id"]) in backlog_ids,
            }
            for c in pending
        ],
    }

    system_prompt = (
        "You are an expert university study planner. Return ONLY valid JSON (no markdown, no prose). "
        "Create a realistic daily study schedule using these strict rules:\n"
        "1. Output JSON schema: {\"allocations\": [{\"date\": \"YYYY-MM-DD\", \"subject\": \"...\", "
        "\"topic_id\": <int>, \"duration_minutes\": <int>}], \"revision_days\": [{\"date\": \"YYYY-MM-DD\", "
        "\"subject\": \"...\", \"note\": \"Revision\"}]}.\n"
        "2. Start scheduling from today (the 'today' field) and fill consecutive study days with NO empty gap days before later tasks.\n"
        "3. Order topics from basics/foundations to advanced within each subject.\n"
        "4. Give higher priority to nearer exam dates and backlog topics.\n"
        "5. Reserve 1-3 revision days right before each exam when there is enough time, with study tasks on the days before them.\n"
        "6. NEVER schedule any date before today, NEVER exceed daily_study_limit_minutes (or date_overrides) on any date, "
        "NEVER schedule a topic on or after its exam_date, NEVER invent topic_ids, and NEVER duplicate the same topic_id on the same date.\n"
        "7. Do not schedule more total minutes for a topic_id than its remaining_minutes."
    )

    messages: list[dict[str, str]] = [
        {"role": "system", "content": system_prompt},
        {"role": "user", "content": json.dumps(ai_input)},
    ]

    last_err: Exception | None = None
    for attempt in range(2):
        raw = _chat_ollama(messages, json_mode=True)
        try:
            parsed = _extract_json_object(raw)
            return validate_ai_study_plan(
                parsed,
                from_date=from_date,
                default_daily_minutes=default_daily_minutes,
                availability_by_date=availability_by_date,
                chapters_by_id=chapters_by_id,
                exclude_exam_day=exclude_exam_day,
            )
        except Exception as exc:
            last_err = exc
            if attempt == 0:
                messages.append({"role": "assistant", "content": raw[:2000]})
                messages.append(
                    {
                        "role": "user",
                        "content": (
                            f"Your JSON failed server validation: {exc}. "
                            "Fix all issues and return valid JSON only."
                        ),
                    }
                )
    raise ValueError(f"AI plan validation failed after retry: {last_err}")
