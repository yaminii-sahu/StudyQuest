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
) -> dict[str, Any]:
    """
    Pure, deterministic greedy scheduler:
    - Schedules incomplete chapters with remaining_minutes > 0.
    - Sorts by earliest exam_date ASC, higher difficulty DESC, stable id ASC.
    - Never exceeds a day's capacity (default_daily_minutes or per-date override).
    - Never schedules on or after exam_date when exclude_exam_day=True.
    - Flags overdue chapters and unschedulable overflow in `backlog`.
    """
    parse_iso_date(from_date)
    if default_daily_minutes < 0:
        raise ValueError("default_daily_minutes must be non-negative.")

    overrides = availability_by_date or {}
    for d, mins in overrides.items():
        parse_iso_date(d)
        if mins < 0:
            raise ValueError(f"Negative availability for {d}.")

    pending = [
        c
        for c in chapters
        if c.get("status") != "completed" and int(c.get("remaining_minutes", 0)) > 0
    ]
    pending.sort(
        key=lambda c: (
            str(c["exam_date"]),
            -int(c["difficulty"]),
            int(c["id"]),
        )
    )

    def capacity_for(d: str) -> int:
        return int(overrides[d]) if d in overrides else int(default_daily_minutes)

    used_by_date: dict[str, int] = {}
    allocations: list[dict[str, Any]] = []
    backlog: list[dict[str, Any]] = []
    warnings: list[str] = []

    latest_exam = from_date
    for ch in pending:
        exam_date = str(ch["exam_date"])
        if exam_date > latest_exam:
            latest_exam = exam_date

        last_study = add_days_iso(exam_date, -1) if exclude_exam_day else exam_date
        if last_study < from_date:
            backlog.append(
                {
                    "chapter_id": int(ch["id"]),
                    "subject_id": int(ch["subject_id"]),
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
                        "subject_id": int(ch["subject_id"]),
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

        if remaining > 0:
            backlog.append(
                {
                    "chapter_id": int(ch["id"]),
                    "subject_id": int(ch["subject_id"]),
                    "chapter_title": str(ch["title"]),
                    "subject_name": str(ch["subject_name"]),
                    "exam_date": exam_date,
                    "difficulty": int(ch["difficulty"]),
                    "unscheduled_minutes": remaining,
                    "reason": "insufficient_capacity",
                    "message": (
                        f'{remaining} min of "{ch["title"]}" ({ch["subject_name"]}) '
                        f"could not fit before {exam_date}."
                    ),
                }
            )

    overdue_count = sum(1 for b in backlog if b["reason"] == "overdue")
    overflow_items = [b for b in backlog if b["reason"] == "insufficient_capacity"]
    if overdue_count:
        warnings.append(
            f"{overdue_count} overdue chapter(s) flagged. Update the exam date rather than silently scheduling past the exam."
        )
    if overflow_items:
        total_overflow = sum(int(b["unscheduled_minutes"]) for b in overflow_items)
        warnings.append(
            f"{total_overflow} min across {len(overflow_items)} chapter(s) cannot fit before the exam."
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
