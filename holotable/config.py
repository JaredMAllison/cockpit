"""Holotable defaults. Adjustable knobs, not design decisions.

ring_days:  how far ahead the sensor ring reaches (Engagement's horizon).
pace:       assumed move-steps per day for the forecast (v1; measured later).
chase_days: days a hold may sit silent before it turns hostile.
dated_red_hour: the hour (0-23) a step dated today turns from due to hostile.
derelict_days: days overdue after which a contact is a derelict (stale, quiet,
               counted in flotsam) instead of a hostile. Operator, 2026-11-28.
"""
DEFAULTS = {"ring_days": 7, "pace": 1, "chase_days": 7, "derelict_days": 14, "dated_red_hour": 18}
