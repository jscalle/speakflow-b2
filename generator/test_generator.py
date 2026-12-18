"""Automated tests for SpeakFlow V2 lesson schemas and audio plan builder."""

from build_library import (
    STAGE_LABELS,
    build_lesson_plan,
    compute_echo_pause_ms,
    load_lessons,
)


def test_all_10_lessons_valid_and_unique():
    lessons = load_lessons()
    assert len(lessons) == 10
    ids = [l["id"] for l in lessons]
    assert len(set(ids)) == 10
    orders = [l["order"] for l in lessons]
    assert orders == list(range(1, 11))
    categories = [l["category"] for l in lessons]
    assert len(set(categories)) == 10
    for lesson in lessons:
        assert lesson["voices"]["coach"] == "es-CO-GonzaloNeural"


def test_echo_pause_bounds():
    assert compute_echo_pause_ms(500) == 2500
    assert compute_echo_pause_ms(3000) == int(3000 * 1.35 + 800)
    assert compute_echo_pause_ms(10000) == 7000


def test_lesson_plan_contains_all_6_stages_and_echo_pauses():
    lessons = load_lessons()
    for lesson in lessons:
        plan = build_lesson_plan(lesson)
        stages_present = {seg.stage for seg in plan}
        assert stages_present == set(STAGE_LABELS.keys())
        echo_pauses = [seg for seg in plan if seg.stage == "echo" and seg.is_pause]
        assert len(echo_pauses) == len(lesson["dialogue"])
