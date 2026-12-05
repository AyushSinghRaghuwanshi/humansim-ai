"""Daily plans: the slow, deliberate layer above the PPO policy.

A plan is an ordered list of slots: {"start": hour, "end": hour, "activity": one of
PLAN_ACTIVITIES, "with": resident id or None, "place": nav node or None, "note": short text}.
The policy sees what the plan says now (schema 3) and is rewarded a little for following it
(revision 9), but it can always break the plan for hunger, fatigue, danger or a closed café:
the plan proposes, the policy decides.

Plans come from two sources:
- procedural_plan(): seeded, built from the resident's shift, sleep time and personality. Used
  for training and as the fallback;
- an LLM (a local Ollama model, see llm_plan()). Its output is untrusted text, so validate()
  keeps only activities from the fixed list, people the resident actually knows and sane,
  ordered times. Everything it drops is counted, so the hallucination rate can be reported.

reconcile() turns one-sided invitations into meetups: when A plans to meet B, B's plan gets the
matching slot if B is free then (B's work and sleep are never overwritten).

The browser has the same logic in frontend/src/npc/plans.js.
"""

from __future__ import annotations

import json
import re
import time
import urllib.request
from typing import Callable

PLAN_ACTIVITIES = ("work", "eat", "socialise", "shop", "explore", "rest", "home")
# Which simulator action carries out each activity (Action values in residents.py).
ACTIVITY_ACTION = {"work": 3, "eat": 1, "socialise": 5, "shop": 11, "explore": 6, "rest": 2, "home": 4}
FREE = {"shop", "explore", "rest"}  # slots an invitation may replace
DAY_START, DAY_END = 6.0, 24.0
FIRST = ['Marisol', 'Theo', 'Priya', 'Dale', 'Lucía', 'Kenji', 'Amara', 'Bram', 'Rosa', 'Felix', 'Hana',
         'Omar', 'Celeste', 'Jamal', 'Ingrid', 'Rafael', 'Nadia', 'Wes', 'Tomás', 'Grace', 'Ayo', 'Mei', 'Dmitri',
         'Lena', 'Carlos', 'Fatima', 'Owen', 'Sunita', 'Marco', 'Keisha', 'Viktor', 'Elena', 'Jun', 'Rhea', 'Abel']
LAST = ['Vega', 'Okafor', 'Raman', 'Whitcombe', 'Ferreira', 'Mori', 'Diallo', 'de Vries', 'Delgado',
        'Novak', 'Sato', 'Haddad', 'Moreau', 'Brooks', 'Holm', 'Cruz', 'Petrova', 'Callahan', 'Lindqvist', 'Mensah',
        'Ortiz', 'Kowalski', 'Nakamura', 'Reyes', 'Byrne', 'Adeyemi', 'Rossi', 'Chen', 'Duarte']
OCCUPATIONS = ['Accountant', 'Designer', 'Technician', 'Administrator']


def name_for(ident: int) -> str:
    """The same names the browser gives residents (wanderers.js nameFor)."""
    return f"{FIRST[(ident * 7) % len(FIRST)]} {LAST[(ident * 11 + 3) % len(LAST)]}"


def slot(start, end, activity, with_=None, place=None, note=""):
    return {"start": round(float(start), 3), "end": round(float(end), 3), "activity": activity, "with": with_,
            "place": place, "note": note}


WORK_HOURS = 130 / 60  # the simulator's job takes 130 minutes of work, somewhere in the shift


def procedural_plan(r, rand: Callable[[], float], partner: int | None, meet_place: int | None) -> list[dict]:
    """A plausible day from the resident's own schedule and personality.

    `r` needs shift, sleep and traits (openness, conscientiousness, extraversion, ...)."""
    o, c, e = r.traits[0], r.traits[1], r.traits[2]
    shift, sleep = r.shift, r.sleep
    breakfast = max(DAY_START, shift - 0.9 - rand() * 0.4)
    # The job takes about two hours (WORK_HOURS); conscientious people start on time.
    work_start = shift + (1 - c) * rand() * 0.8
    work_end = work_start + WORK_HOURS + 0.3
    plan = [slot(DAY_START, breakfast, "home", note="morning at home"),
            slot(breakfast, breakfast + 0.6, "eat", note="breakfast"),
            slot(work_start, work_end, "work", note="the day's work")]
    # Free time is where personality shows: company for extraverts, new places for the open,
    # errands and rest for everyone.
    ideas = []
    if partner is not None and e + rand() * 0.4 > 0.6:
        ideas.append(("socialise", 1.0 + e, "meeting a friend"))
    if o + rand() * 0.3 > 0.6:
        ideas.append(("explore", 0.6 + o * 0.8, "somewhere new"))
    ideas += [("shop", 0.5, "errands"), ("rest", 0.8, "a quiet hour")]
    meals = [(max(work_end, 12.0 + rand() * 1.2), "lunch"), (18.5 + rand() * 0.8, "dinner")]
    t, turn = work_end, 0
    while t < sleep - 0.5:
        if meals and t >= meals[0][0] - 0.25:
            plan.append(slot(t, t + 0.75, "eat", note=meals.pop(0)[1]))
            t += 0.75
            continue
        activity, length, note = ideas[turn % len(ideas)]
        turn += 1
        stop = min(t + length, sleep - 0.2, meals[0][0] if meals else DAY_END)
        if stop <= t:
            continue
        social = activity == "socialise"
        plan.append(slot(t, stop, activity, partner if social else None, meet_place if social else None, note))
        t = stop
    plan.append(slot(t, min(sleep, DAY_END), "home", note="evening at home"))
    plan.append(slot(min(sleep, DAY_END), DAY_END, "home", note="sleep"))
    return [s for s in plan if s["end"] - s["start"] > 0.05]


def current(plan: list[dict] | None, hour: float) -> dict | None:
    if not plan:
        return None
    for s in plan:
        if s["start"] <= hour < s["end"]:
            return s
    return None


def reconcile(plans: dict[int, list[dict]]) -> int:
    """Copy each invitation into the invitee's plan when they're free then. Returns how many
    meetups were confirmed."""
    confirmed = 0
    for inviter, plan in plans.items():
        for s in plan:
            if s["activity"] != "socialise" or s["with"] is None or s["with"] not in plans:
                continue
            other = plans[s["with"]]
            if any(o["activity"] == "socialise" and o["with"] == inviter and o["start"] < s["end"] and s["start"] < o["end"]
                   for o in other):
                confirmed += 1
                continue
            clash = [o for o in other if o["start"] < s["end"] and s["start"] < o["end"]]
            if clash and all(o["activity"] in FREE for o in clash):
                for o in clash:  # trim or drop what the meetup overlaps
                    if o["start"] < s["start"]:
                        other.append(slot(o["start"], s["start"], o["activity"], o["with"], o["place"], o["note"]))
                    if o["end"] > s["end"]:
                        other.append(slot(s["end"], o["end"], o["activity"], o["with"], o["place"], o["note"]))
                    other.remove(o)
                other.append(slot(s["start"], s["end"], "socialise", inviter, s["place"], f"meeting {name_for(inviter)}"))
                other.sort(key=lambda x: x["start"])
                confirmed += 1
            else:
                s["with"] = None  # they can't make it; socialise with whoever is around
    return confirmed


# ---- The LLM planner -------------------------------------------------------------------------

def describe(value: float, low: str, high: str) -> str:
    return high if value > 0.62 else low if value < 0.38 else f"neither very {high} nor very {low}"


def article(noun: str) -> str:
    return f"{'an' if noun[0] in 'aeiou' else 'a'} {noun}"


def hhmm(hour: float) -> str:
    return f"{int(hour):02d}:{int(round((hour % 1) * 60)) % 60:02d}"


def prompt_for(r, known: list[int], places: dict[str, str]) -> str:
    """Everything the model may use, and nothing else. Names and places come from the simulation."""
    t = r.traits
    people = ", ".join(name_for(k) for k in known) or "nobody yet"
    return (
        f"You plan one day for {name_for(r.id)}, age {r.age}, who works as {article(OCCUPATIONS[r.id % 4].lower())} in a small town.\n"
        f"Personality: {describe(t[2], 'reserved', 'outgoing')}, {describe(t[1], 'easy-going', 'disciplined')}, "
        f"{describe(t[0], 'set in their ways', 'curious')}.\n"
        f"They can work any time between {hhmm(r.shift)} and {hhmm(r.shift + 8)}; the day's work takes about "
        f"2 hours 15 minutes. Bedtime {hhmm(r.sleep)}.\n"
        f"Favourite café: {places['food']}. Favourite park: {places['park']}.\n"
        f"People they know: {people}.\n"
        f"Allowed activities: {', '.join(PLAN_ACTIVITIES)}.\n"
        "Reply with JSON only: {\"plan\": [{\"start\": \"HH:MM\", \"end\": \"HH:MM\", \"activity\": \"...\", "
        "\"with\": \"a name from the list or null\", \"note\": \"under 8 words\"}]}\n"
        "Cover 06:00 to 24:00 in order, 5 to 10 entries, include the work and three meals, "
        "and only use people from the list."
    )


def parse_hour(value) -> float | None:
    if isinstance(value, (int, float)):
        return float(value)
    m = re.fullmatch(r"\s*(\d{1,2})[:.](\d{2})\s*", str(value))
    return int(m.group(1)) + int(m.group(2)) / 60 if m else None


def validate(raw, known: list[int], meet_place: int | None) -> tuple[list[dict], dict]:
    """Keep only what is grounded. Returns (plan, counts of what was dropped and why)."""
    counts = {"slots": 0, "kept": 0, "bad_activity": 0, "bad_time": 0, "unknown_person": 0, "overlap": 0, "not_json": 0}
    if isinstance(raw, str):
        try:
            raw = json.loads(raw)
        except json.JSONDecodeError:
            counts["not_json"] = 1
            return [], counts
    items = raw.get("plan") if isinstance(raw, dict) else raw
    if not isinstance(items, list):
        counts["not_json"] = 1
        return [], counts
    names = {name_for(k).lower(): k for k in known}
    firsts = {name_for(k).split()[0].lower(): k for k in known}
    plan, last_end = [], DAY_START
    for item in items:
        counts["slots"] += 1
        if not isinstance(item, dict):
            counts["bad_activity"] += 1
            continue
        activity = str(item.get("activity", "")).strip().lower().replace("socialize", "socialise")
        if activity not in PLAN_ACTIVITIES:
            counts["bad_activity"] += 1
            continue
        start, end = parse_hour(item.get("start")), parse_hour(item.get("end"))
        if end == 0 and start is not None and start > 12:
            end = 24.0  # "23:00-00:00"
        if start is None or end is None or not (0 <= start < end <= 24):
            counts["bad_time"] += 1
            continue
        start = max(start, DAY_START)
        if end <= start:
            counts["bad_time"] += 1
            continue
        if start < last_end - 0.01:
            if end <= last_end:
                counts["overlap"] += 1
                continue
            start = last_end
        with_ = None
        who = item.get("with")
        if activity == "socialise" and who not in (None, "", "null", "none", "None"):
            key = str(who).strip().lower()
            with_ = names.get(key, firsts.get(key.split()[0] if key else ""))
            if with_ is None:
                counts["unknown_person"] += 1  # an invented person: keep the activity, drop the name
        note = re.sub(r"[^\w ,.'-]", "", str(item.get("note", "")))[:60]
        plan.append(slot(start, end, activity, with_, meet_place if with_ is not None else None, note))
        last_end = end
        counts["kept"] += 1
    return plan, counts


def shift_coverage(plan: list[dict], shift: float) -> float:
    """Share of the day's work (about 2.2 hours) the plan books inside the shift."""
    booked = sum(max(0, min(s["end"], shift + 8) - max(s["start"], shift)) for s in plan if s["activity"] == "work")
    return min(1.0, booked / WORK_HOURS)


def usable(plan: list[dict], shift: float) -> bool:
    """Enough structure to follow: at least three slots and half the work booked in the shift."""
    return len(plan) >= 3 and shift_coverage(plan, shift) >= 0.5


def llm_plan(prompt: str, model: str = "qwen2.5:1.5b", url: str = "http://localhost:11434", timeout: float = 60,
             seed: int = 0) -> tuple[str | None, float]:
    """Ask a local Ollama model. Returns (raw text or None, seconds)."""
    body = json.dumps({"model": model, "prompt": prompt, "stream": False, "format": "json",
                       "options": {"temperature": 0.7, "seed": seed, "num_predict": 1500}}).encode()
    started = time.perf_counter()
    try:
        request = urllib.request.Request(f"{url}/api/generate", body, {"Content-Type": "application/json"})
        with urllib.request.urlopen(request, timeout=timeout) as response:
            return json.loads(response.read())["response"], time.perf_counter() - started
    except (OSError, ValueError, KeyError):
        return None, time.perf_counter() - started
