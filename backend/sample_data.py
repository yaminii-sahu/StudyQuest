from __future__ import annotations

import json
import sqlite3
from typing import Any

try:
    from backend.auth import utc_now_iso
    from backend.scheduler import add_days_iso, generate_schedule, local_today_iso
except ModuleNotFoundError:
    from auth import utc_now_iso
    from scheduler import add_days_iso, generate_schedule, local_today_iso


def load_sample_data_for_user(
    conn: sqlite3.Connection, user_id: int, today: str | None = None
) -> dict[str, int]:
    """
    Populates realistic university subjects, units, chapters, syllabus excerpts,
    a supplied marking scheme (1 / 4 / 8 marks), study sessions, and an initial schedule
    strictly scoped to `user_id`.
    """
    active_today = today or local_today_iso()
    now = utc_now_iso()

    # Delete only THIS user's data
    conn.execute("DELETE FROM chat_messages WHERE user_id = ?", (user_id,))
    conn.execute("DELETE FROM quiz_attempts WHERE user_id = ?", (user_id,))
    conn.execute("DELETE FROM chapter_notes WHERE user_id = ?", (user_id,))
    conn.execute("DELETE FROM study_sessions WHERE user_id = ?", (user_id,))
    conn.execute("DELETE FROM allocations WHERE user_id = ?", (user_id,))
    conn.execute("DELETE FROM chapters WHERE user_id = ?", (user_id,))
    conn.execute("DELETE FROM units WHERE user_id = ?", (user_id,))
    conn.execute("DELETE FROM subjects WHERE user_id = ?", (user_id,))
    conn.execute("DELETE FROM availability WHERE user_id = ?", (user_id,))

    daily_limit = 240
    conn.execute(
        "UPDATE users SET default_daily_minutes = ? WHERE id = ?",
        (daily_limit, user_id),
    )

    sample_scheme = [
        {"question_type": "Short Answer", "marks_per_question": 1, "question_count": 10},
        {"question_type": "Analytical", "marks_per_question": 4, "question_count": 5},
        {"question_type": "Long Essay", "marks_per_question": 8, "question_count": 3},
    ]
    scheme_json = json.dumps(sample_scheme)
    scheme_raw = "Short Answer: 1 mark x 10\nAnalytical: 4 marks x 5\nLong Essay: 8 marks x 3"

    subjects_spec: list[dict[str, Any]] = [
        {
            "name": "Mathematics",
            "university": "State University",
            "course": "B.Sc. Computer Science",
            "semester": "Semester 3",
            "days": 12,
            "units": [
                (
                    "Unit 1: Linear Algebra",
                    [
                        (
                            "Matrices & Determinants",
                            "Matrix operations, transpose, inverse, rank, and determinant properties using cofactor expansion.",
                            90,
                            0,
                            2,
                            "completed",
                        ),
                        (
                            "Eigenvalues & Eigenvectors",
                            "Characteristic polynomial det(A - λI) = 0, finding eigenvalues and eigenvectors, diagonalization, and Cayley-Hamilton theorem.",
                            60,
                            45,
                            3,
                            "in_progress",
                        ),
                    ],
                ),
                (
                    "Unit 2: Probability & Calculus",
                    [
                        (
                            "Differential Calculus",
                            "Limits, continuity, partial derivatives, chain rule, and Taylor series expansions.",
                            90,
                            0,
                            3,
                            "completed",
                        ),
                        (
                            "Probability Distributions",
                            "Conditional probability, Bayes' theorem, random variables, Binomial, Poisson, and Normal distributions.",
                            60,
                            60,
                            2,
                            "todo",
                        ),
                    ],
                ),
            ],
        },
        {
            "name": "Physics",
            "university": "State University",
            "course": "B.Sc. Computer Science",
            "semester": "Semester 3",
            "days": 16,
            "units": [
                (
                    "Unit 1: Electricity & Magnetism",
                    [
                        (
                            "Electrostatics",
                            "Coulomb's law, electric field intensity, Gauss's law and applications, electric potential.",
                            90,
                            0,
                            2,
                            "completed",
                        ),
                        (
                            "Current Electricity",
                            "Ohm's law, drift velocity, Kirchhoff's voltage and current laws (KVL/KCL), Wheatstone bridge, and potentiometer.",
                            90,
                            90,
                            3,
                            "todo",
                        ),
                    ],
                ),
                (
                    "Unit 2: Optics",
                    [
                        (
                            "Wave Optics & Interference",
                            "Huygens' principle, Young's double-slit experiment, thin-film interference, and single-slit diffraction.",
                            60,
                            60,
                            2,
                            "todo",
                        ),
                    ],
                ),
            ],
        },
        {
            "name": "Chemistry",
            "university": "State University",
            "course": "B.Sc. Computer Science",
            "semester": "Semester 3",
            "days": 20,
            "units": [
                (
                    "Unit 1: Inorganic & Physical Chemistry",
                    [
                        (
                            "Chemical Bonding",
                            "VSEPR theory, hybridization, Molecular Orbital Theory (MOT), and bond order calculations.",
                            90,
                            0,
                            2,
                            "completed",
                        ),
                        (
                            "Thermodynamics",
                            "First and second laws of thermodynamics, enthalpy, entropy, Gibbs free energy ΔG = ΔH - TΔS.",
                            90,
                            0,
                            3,
                            "completed",
                        ),
                        (
                            "Coordination Compounds",
                            "Werner's theory, IUPAC nomenclature, Crystal Field Theory (CFT), spectrochemical series, and isomerism.",
                            60,
                            60,
                            3,
                            "todo",
                        ),
                    ],
                ),
            ],
        },
    ]

    chapter_ids_by_title: dict[str, int] = {}
    subjects_created = 0
    chapters_created = 0

    for spec in subjects_spec:
        exam_date = add_days_iso(active_today, spec["days"])
        syllabus_lines = []
        for u_title, chs in spec["units"]:
            syllabus_lines.append(u_title)
            for c_title, excerpt, *_ in chs:
                syllabus_lines.append(f"- {c_title}: {excerpt}")

        cur = conn.execute(
            """
            INSERT INTO subjects (
                user_id, name, university, course, semester, exam_date,
                daily_study_limit, syllabus_text, marking_scheme_json, marking_scheme_raw, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                user_id,
                spec["name"],
                spec["university"],
                spec["course"],
                spec["semester"],
                exam_date,
                daily_limit,
                "\n".join(syllabus_lines),
                scheme_json,
                scheme_raw,
                now,
            ),
        )
        subject_id = int(cur.lastrowid)
        subjects_created += 1

        for u_idx, (u_title, chs) in enumerate(spec["units"]):
            u_cur = conn.execute(
                "INSERT INTO units (subject_id, user_id, title, order_index) VALUES (?, ?, ?, ?)",
                (subject_id, user_id, u_title, u_idx),
            )
            unit_id = int(u_cur.lastrowid)
            for c_idx, (c_title, excerpt, est, rem, diff, st) in enumerate(chs):
                c_cur = conn.execute(
                    """
                    INSERT INTO chapters (
                        subject_id, unit_id, user_id, title, syllabus_excerpt,
                        estimated_minutes, remaining_minutes, difficulty, status, order_index
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (subject_id, unit_id, user_id, c_title, excerpt, est, rem, diff, st, c_idx),
                )
                chapter_ids_by_title[c_title] = int(c_cur.lastrowid)
                chapters_created += 1

    # Add realistic completed study sessions (past and today)
    yesterday = add_days_iso(active_today, -1)
    for title, day, mins in [
        ("Matrices & Determinants", yesterday, 90),
        ("Differential Calculus", yesterday, 90),
        ("Electrostatics", active_today, 90),
        ("Chemical Bonding", active_today, 60),
        ("Thermodynamics", active_today, 45),
    ]:
        cid = chapter_ids_by_title.get(title)
        if cid:
            conn.execute(
                """
                INSERT INTO study_sessions (user_id, chapter_id, started_at, ended_at, minutes)
                VALUES (?, ?, ?, ?, ?)
                """,
                (user_id, cid, f"{day}T09:00:00+00:00", f"{day}T10:30:00+00:00", mins),
            )

    # Seed one sample note for Eigenvalues so the student sees the organized 1/4/8-mark format immediately
    eig_id = chapter_ids_by_title.get("Eigenvalues & Eigenvectors")
    if eig_id:
        sample_notes = (
            "> *AI-assisted sample notes organized by your supplied 1-, 4-, and 8-mark scheme. Edit and save anytime.*\n\n"
            "## Short Answer (1 Mark)\n"
            "- **Eigenvalue definition:** A scalar λ such that `A v = λ v` for a non-zero eigenvector `v`.\n"
            "- **Characteristic equation:** `det(A - λI) = 0`.\n\n"
            "## Analytical (4 Marks)\n"
            "- **Steps to find eigenvalues and eigenvectors:**\n"
            "  1. Form `A - λI` and compute its determinant.\n"
            "  2. Solve the characteristic polynomial for `λ`.\n"
            "  3. Substitute each `λ` back into `(A - λI)v = 0` and solve the homogeneous system.\n\n"
            "## Long Essay (8 Marks)\n"
            "- **Diagonalization & Cayley-Hamilton Theorem:**\n"
            "  - A square matrix `A` is diagonalizable as `A = PDP⁻¹` if it has `n` linearly independent eigenvectors.\n"
            "  - **Cayley-Hamilton:** Every square matrix satisfies its own characteristic equation, enabling computation of `A⁻¹` and high powers `Aᵏ`.\n"
        )
        conn.execute(
            """
            INSERT INTO chapter_notes (user_id, chapter_id, content_markdown, is_ai_assisted, updated_at)
            VALUES (?, ?, ?, 1, ?)
            """,
            (user_id, eig_id, sample_notes, now),
        )

    # Generate initial schedule
    rows = conn.execute(
        """
        SELECT c.id, c.subject_id, c.title, s.name AS subject_name, s.exam_date,
               c.remaining_minutes, c.difficulty, c.status
        FROM chapters c
        JOIN subjects s ON s.id = c.subject_id
        WHERE c.user_id = ?
        ORDER BY c.id ASC
        """,
        (user_id,),
    ).fetchall()
    sched = generate_schedule(
        from_date=active_today,
        default_daily_minutes=daily_limit,
        chapters=[dict(r) for r in rows],
    )
    for alloc in sched["allocations"]:
        conn.execute(
            "INSERT INTO allocations (user_id, chapter_id, date, minutes, completed) VALUES (?, ?, ?, ?, 0)",
            (user_id, alloc["chapter_id"], alloc["date"], alloc["minutes"]),
        )

    conn.commit()
    return {
        "subjects_created": subjects_created,
        "chapters_created": chapters_created,
        "allocations_created": len(sched["allocations"]),
    }
