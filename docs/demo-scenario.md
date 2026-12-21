# Demo Scenario Walkthrough

This matches Section 12 of the StudyQuest product blueprint and is verified automatically by `tests/scheduler.test.ts` and `tests/api.test.ts`.

## Setup

- **Math** exam on **Friday** (`90` minutes remaining)
- **Physics** exam on **Saturday** (`60` minutes remaining)
- Daily availability: **60 minutes/day** starting **Monday**

## Initial Plan (from Monday)

| Day | Allocation | Capacity Used |
| --- | --- | --- |
| Monday | Math: 60 min | 60 / 60 min |
| Tuesday | Math: 30 min, Physics: 30 min | 60 / 60 min |
| Wednesday | Physics: 30 min | 30 / 60 min |

## Missed Monday → Replan from Tuesday

| Day | Allocation | Capacity Used |
| --- | --- | --- |
| Tuesday | Math: 60 min | 60 / 60 min |
| Wednesday | Math: 30 min, Physics: 30 min | 60 / 60 min |
| Thursday | Physics: 30 min | 30 / 60 min |

Completed work and past history remain unchanged; only allocations from Tuesday onward are recomputed after confirming the before/after preview modal.
