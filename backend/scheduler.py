from __future__ import annotations

from datetime import date, timedelta
from typing import Any


def parse_iso_date(value: str) -> date:
    return date.fromisoformat(value)


def local_today_iso() -> str:
    return date.today().isoformat()


def add_days_iso(iso_date: str, days: int) -> str:
    return (parse_iso_date(iso_date) + timedelta(days=days)).isoformat()


def diff_days_iso(date_a: str, date_b: str) -> int:
    return (parse_iso_date(date_b) - parse_iso_date(date_a)).days


def generate_schedule(
    *,
    from_date: str,
    default_daily_minutes: int,
    availability_by_date: dict[str, int] | None = None,
    chapters: list[dict[str, Any]],
    exclude_exam_day: bool = True,
    prioritized_chapter_ids: list[int] | set[int] | None = None,
) -> dict[str, Any]:
    """
    Pure, deterministic scheduler:
    - Schedules incomplete chapters with remaining_minutes > 0 (including backlog).
    - Prioritizes user-selected priority chapters, then nearer exam_date ASC,
      more remaining topics/minutes in subject DESC, higher difficulty DESC, id ASC.
    - Reserves 1-3 revision days before each exam when there is enough time.
    - Never exceeds a day's capacity (default_daily_minutes or per-date override).
    - Never schedules on or after exam_date when exclude_exam_day=True.
    - Flags overdue chapters and unschedulable overflow in `backlog` with `shortage_minutes`.
    """
    parse_iso_date(from_date)
    if default_daily_minutes < 0:
        raise ValueError("default_daily_minutes must be non-negative.")

    overrides = availability_by_date or {}
    for d, mins in overrides.items():
        parse_iso_date(d)
        if mins < 0:
            raise ValueError(f"Negative availability for {d}.")

    prio_set = {int(cid) for cid in (prioritized_chapter_ids or [])}
    pending = [
        c
        for c in chapters
        if c.get("status") != "completed" and int(c.get("remaining_minutes", 0)) > 0
    ]

    subj_rem_topics: dict[int, int] = {}
    subj_rem_mins: dict[int, int] = {}
    subj_exam_date: dict[int, str] = {}
    subj_name_map: dict[int, str] = {}
    for c in pending:
        sid = int(c["subject_id"])
        subj_rem_topics[sid] = subj_rem_topics.get(sid, 0) + 1
        subj_rem_mins[sid] = subj_rem_mins.get(sid, 0) + int(c.get("remaining_minutes", 0))
        subj_exam_date[sid] = str(c.get("exam_date") or "").strip()
        subj_name_map[sid] = str(c.get("subject_name") or "")

    pending.sort(
        key=lambda c: (
            0 if int(c["id"]) in prio_set else 1,
            0 if str(c.get("exam_date") or "").strip() else 1,
            str(c.get("exam_date") or "").strip() or "9999-12-31",
            -subj_rem_topics.get(int(c["subject_id"]), 0),
            -subj_rem_mins.get(int(c["subject_id"]), 0),
            -int(c["difficulty"]),
            int(c["id"]),
        )
    )

    def capacity_for(d: str) -> int:
        return int(overrides[d]) if d in overrides else int(default_daily_minutes)

    # Determine initial revision buffer (1-3 days) per subject with an exam date
    rev_days: dict[int, int] = {}
    for sid, ex_str in subj_exam_date.items():
        if not ex_str:
            rev_days[sid] = 0
            continue
        days_before = diff_days_iso(from_date, ex_str) if exclude_exam_day else diff_days_iso(from_date, ex_str) + 1
        if days_before > 10:
            rev_days[sid] = 3
        elif days_before >= 6:
            rev_days[sid] = 2
        elif days_before >= 3:
            rev_days[sid] = 1
        else:
            rev_days[sid] = 0

    def _run_pass(rev_map: dict[int, int]):
        used_by_date: dict[str, int] = {}
        allocations: list[dict[str, Any]] = []
        backlog: list[dict[str, Any]] = []
        overflow_sids: set[int] = set()
        latest_exam = from_date

        for ch in pending:
            sid = int(ch["subject_id"])
            exam_date = str(ch.get("exam_date") or "").strip()
            if not exam_date:
                # No exam date: plan as normal using daily limit (up to 180 days horizon)
                last_study = add_days_iso(from_date, 180)
            else:
                if exam_date > latest_exam:
                    latest_exam = exam_date
                base_last = add_days_iso(exam_date, -1) if exclude_exam_day else exam_date
                if base_last < from_date:
                    backlog.append(
                        {
                            "chapter_id": int(ch["id"]),
                            "subject_id": sid,
                            "chapter_title": str(ch["title"]),
                            "subject_name": str(ch["subject_name"]),
                            "exam_date": exam_date,
                            "difficulty": int(ch["difficulty"]),
                            "unscheduled_minutes": int(ch["remaining_minutes"]),
                            "reason": "overdue",
                            "message": (
                                f'"{ch["title"]}" ({ch["subject_name"]}) exam is on {exam_date} '
                                "with no study days left before the exam. Update the exam date to reschedule."
                            ),
                        }
                    )
                    continue
                buf = rev_map.get(sid, 0)
                last_study = add_days_iso(base_last, -buf) if buf > 0 else base_last
                if last_study < from_date:
                    last_study = from_date

            remaining = int(ch["remaining_minutes"])
            cursor = from_date
            while remaining > 0 and cursor <= last_study:
                cap = capacity_for(cursor)
                used = used_by_date.get(cursor, 0)
                free = max(0, cap - used)
                if free > 0:
                    chunk = min(remaining, free)
                    allocations.append(
                        {
                            "chapter_id": int(ch["id"]),
                            "subject_id": sid,
                            "chapter_title": str(ch["title"]),
                            "subject_name": str(ch["subject_name"]),
                            "date": cursor,
                            "minutes": chunk,
                            "difficulty": int(ch["difficulty"]),
                            "exam_date": exam_date,
                        }
                    )
                    used_by_date[cursor] = used + chunk
                    remaining -= chunk
                cursor = add_days_iso(cursor, 1)

            if not exam_date and allocations:
                last_alloc_date = allocations[-1]["date"]
                if last_alloc_date > latest_exam:
                    latest_exam = last_alloc_date

            if remaining > 0:
                overflow_sids.add(sid)
                backlog.append(
                    {
                        "chapter_id": int(ch["id"]),
                        "subject_id": sid,
                        "chapter_title": str(ch["title"]),
                        "subject_name": str(ch["subject_name"]),
                        "exam_date": exam_date,
                        "difficulty": int(ch["difficulty"]),
                        "unscheduled_minutes": remaining,
                        "reason": "insufficient_capacity",
                        "message": (
                            f'{remaining} min of "{ch["title"]}" ({ch["subject_name"]}) '
                            + (f"could not fit before {exam_date}." if exam_date else "could not fit in the planning window.")
                        ),
                    }
                )

        return used_by_date, allocations, backlog, overflow_sids, latest_exam

    used_by_date, allocations, backlog, overflow_sids, latest_exam = _run_pass(rev_days)
    # If reserving revision days caused overflow for a subject, shrink its revision buffer down to 0
    while overflow_sids and any(rev_days.get(sid, 0) > 0 for sid in overflow_sids):
        for sid in list(overflow_sids):
            if rev_days.get(sid, 0) > 0:
                rev_days[sid] -= 1
        used_by_date, allocations, backlog, overflow_sids, latest_exam = _run_pass(rev_days)

    revision_buffers = []
    for sid, buf in sorted(rev_days.items()):
        ex_str = subj_exam_date.get(sid, "")
        if buf > 0 and ex_str and sid not in overflow_sids:
            base_last = add_days_iso(ex_str, -1) if exclude_exam_day else ex_str
            rev_start = add_days_iso(base_last, -(buf - 1))
            if rev_start >= from_date:
                revision_buffers.append(
                    {
                        "subject_id": sid,
                        "subject_name": subj_name_map.get(sid, ""),
                        "exam_date": ex_str,
                        "revision_days": buf,
                        "start_date": rev_start,
                        "end_date": base_last,
                    }
                )

    warnings: list[str] = []
    overdue_count = sum(1 for b in backlog if b["reason"] == "overdue")
    overflow_items = [b for b in backlog if b["reason"] == "insufficient_capacity"]
    shortage_minutes = sum(int(b["unscheduled_minutes"]) for b in backlog)
    if overdue_count:
        warnings.append(
            f"{overdue_count} overdue chapter(s) flagged. Update the exam date rather than silently scheduling past the exam."
        )
    if overflow_items:
        total_overflow = sum(int(b["unscheduled_minutes"]) for b in overflow_items)
        hrs = round(total_overflow / 60, 1)
        warnings.append(
            f"Not enough time before exam: short by {hrs} hr(s) ({total_overflow} min) across {len(overflow_items)} topic(s). Raise your daily limit or choose which topics to prioritize."
        )

    min_end = add_days_iso(from_date, 6)
    end_date = latest_exam if latest_exam > min_end else min_end
    span = min(max(diff_days_iso(from_date, end_date), 0), 120)
    days = []
    for i in range(span + 1):
        d = add_days_iso(from_date, i)
        cap = capacity_for(d)
        alloc = used_by_date.get(d, 0)
        days.append(
            {
                "date": d,
                "capacity": cap,
                "allocated": alloc,
                "remaining_capacity": max(0, cap - alloc),
                "is_past": False,
            }
        )

    return {
        "from_date": from_date,
        "allocations": allocations,
        "backlog": backlog,
        "shortage_minutes": shortage_minutes,
        "revision_buffers": revision_buffers,
        "warnings": warnings,
        "days": days,
    }


def build_replan_summary(
    *,
    from_date: str,
    unchanged_past_count: int,
    before_future: list[dict[str, Any]],
    after_future: list[dict[str, Any]],
    backlog: list[dict[str, Any]],
) -> dict[str, Any]:
    def key_of(item: dict[str, Any]) -> tuple[str, int]:
        return (str(item["date"]), int(item["chapter_id"]))

    before_map: dict[tuple[str, int], dict[str, Any]] = {}
    for item in before_future:
        k = key_of(item)
        if k in before_map:
            before_map[k]["minutes"] += int(item["minutes"])
        else:
            before_map[k] = dict(item)

    after_map: dict[tuple[str, int], dict[str, Any]] = {}
    for item in after_future:
        k = key_of(item)
        if k in after_map:
            after_map[k]["minutes"] += int(item["minutes"])
        else:
            after_map[k] = dict(item)

    added = []
    removed = []
    updated = []
    for k in sorted(set(before_map.keys()) | set(after_map.keys())):
        b = before_map.get(k)
        a = after_map.get(k)
        if b is None and a is not None:
            added.append(
                {
                    "chapter_id": int(a["chapter_id"]),
                    "chapter_title": str(a["chapter_title"]),
                    "subject_name": str(a["subject_name"]),
                    "date": str(a["date"]),
                    "before_minutes": 0,
                    "after_minutes": int(a["minutes"]),
                }
            )
        elif a is None and b is not None:
            removed.append(
                {
                    "chapter_id": int(b["chapter_id"]),
                    "chapter_title": str(b["chapter_title"]),
                    "subject_name": str(b["subject_name"]),
                    "date": str(b["date"]),
                    "before_minutes": int(b["minutes"]),
                    "after_minutes": 0,
                }
            )
        elif a is not None and b is not None and int(a["minutes"]) != int(b["minutes"]):
            updated.append(
                {
                    "chapter_id": int(a["chapter_id"]),
                    "chapter_title": str(a["chapter_title"]),
                    "subject_name": str(a["subject_name"]),
                    "date": str(a["date"]),
                    "before_minutes": int(b["minutes"]),
                    "after_minutes": int(a["minutes"]),
                }
            )

    return {
        "from_date": from_date,
        "unchanged_past_allocations": unchanged_past_count,
        "added_allocations": added,
        "removed_allocations": removed,
        "updated_allocations": updated,
        "total_before_minutes": sum(int(i["minutes"]) for i in before_future),
        "total_after_minutes": sum(int(i["minutes"]) for i in after_future),
        "overdue_count": sum(1 for b in backlog if b["reason"] == "overdue"),
        "backlog_minutes": sum(int(b["unscheduled_minutes"]) for b in backlog),
    }
