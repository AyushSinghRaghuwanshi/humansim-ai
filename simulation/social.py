"""Round 8: a persistent society of residents with beliefs, moral preferences and communication.

SocialSimulation extends the round 7 ResidentSimulation (which is left unchanged, so every earlier
result can still be reproduced) with:

- an independent cognitive state per resident (simulation/minds.py): moral profile, ambition,
  directional ties (respect, gratitude, reliability, help given and received, shared experiences,
  promises), beliefs about other residents, commitments, a message log and personal history;
- structured communication between residents (warn, ask for help, offer help, invite, thank,
  commit, share news, apologise). Every message changes something in the receiver: a memory, a
  belief or a tie. Messages only carry what the speaker actually remembers or believes;
- beliefs about others (simplified theory-of-mind-inspired): who I believe is unwell, where I
  last saw them, which shut café I believe they do or don't know about, where friends usually eat;
- illness that gets worse without help, so helping has a real effect on someone else;
- personality-weighted, separately tracked objectives (physical, goals, social, moral,
  cooperation, community, curiosity) instead of one hidden scalar;
- a fifteenth policy action, Check on, which visits someone the resident believes is unwell but
  cannot currently see. It needs beliefs: a resident that only perceives its surroundings has no
  target for it.

Observation schema 4 appends 16 inputs to schema 3; actors trained on schema 1-3 still run on a
prefix. frontend/src/npc/social.js mirrors this module for the game.
"""

from __future__ import annotations

from collections import defaultdict, deque
from math import exp, floor

from simulation.minds import FRIEND, Commitment, Message, Mind, make_mind
from simulation.morality import appraise, choose, help_or_work, keep_promise
from simulation.residents import (
    ACTIONS, EATING, FEATURES, KNOWN, MEETUP, NOVELTY, PLAN_VALUE, SOCIAL_VALUE, WORK_VALUE, Action,
    Observation, Perception, Resident, ResidentSimulation, clip, distance, seeded_random,
)

CHECK_ON = 14
ACTIONS4 = (*ACTIONS, "Check on")
NEW_FEATURES = (
    "moral: empathy", "moral: responsibility", "moral: self interest", "moral: community", "moral: promises",
    "moral: reciprocity",
    "need severity nearby", "belief: friend unwell", "belief: unwell friend distance",
    "belief: someone nearby lacks my news", "gratitude owed to someone nearby", "commitment due",
    "trusted helper nearby", "feeling: guilt", "feeling: gratitude", "feeling: satisfaction",
)
FEATURES4 = (*FEATURES, *NEW_FEATURES)
SCHEMA4 = 4
REWARD_REVISION4 = 10
OBJECTIVES = ("physical", "goals", "social", "moral", "cooperation", "community", "curiosity")

AID_VALUE = 6.0  # per unit of health restored to someone else
INFO_VALUE = 0.6  # per warning that told someone something new they were about to need
CALL_RANGE = 8.0  # metres: close enough to call out a warning or hand something over
TALK_RANGE = 3.0
SEE_RANGE = 20.0
UNWELL = 0.74
ILL_DECLINE = 0.0012  # health per minute while ill, out and about, and nobody has helped recently
ILL_REST = 0.0008  # recovery per minute resting alone while ill (well residents recover faster)
HELP_RATE = 0.018


def objective_weights(r: Resident, mind: Mind, mode: str) -> dict[str, float]:
    """How much this resident cares about each objective. mode "individual" is the old setting:
    own needs, goals, company and curiosity only."""
    p, t = mind.profile, r.traits
    w = {"physical": 1.0, "goals": 0.4 + 0.8 * p["responsibility"], "social": 0.3 + 1.2 * t[2],
         "moral": 0.5 + 0.5 * (p["promises"] + p["honesty"]) / 2, "cooperation": 0.2 + 1.2 * p["empathy"] + 0.4 * p["community"],
         "community": 2.0 * p["community"], "curiosity": t[0]}
    if mode == "individual":
        w.update(moral=0.0, cooperation=0.0, community=0.0)
    return w


class SocialSimulation(ResidentSimulation):
    def __init__(self, layout, nav, count: int, seed: int, start_minute: float = 360.0, closures: bool = True,
                 plans: str | None = "procedural", beliefs: bool = True, objectives: str = "personal"):
        """beliefs=False: residents only use what they currently perceive (no beliefs about others,
        no Check on, warnings only to people visibly heading to a shut café). objectives:
        "personal" (personality-weighted multi-objective) or "individual" (own wellbeing only)."""
        self.minds: list[Mind] = []
        self.beliefs_on = beliefs
        self.objective_mode = objectives
        self.log: list[dict] = []
        self.counts: dict[str, float] = defaultdict(float)
        self.targets: dict[int, dict] = {}
        self.step_parts: list[dict[str, float]] = []
        self.explicit_choices = False
        self.selected: dict[int, int | None] = {}
        super().__init__(layout, nav, count, seed, start_minute, closures=closures, personal_rewards=False, plans=plans)
        self.minds = [make_mind(r.traits, seeded_random(seed * 997 + r.id + 13)) for r in self.residents]
        self.weights = [objective_weights(r, m, objectives) for r, m in zip(self.residents, self.minds, strict=True)]
        self.moral_rand = seeded_random(seed * 733 + 3)
        self.teacher_rand = seeded_random(seed * 131 + 5)
        self.homes = {r.home for r in self.residents}
        if plans == "procedural":
            self.commit_to_plans()

    # ---- bookkeeping --------------------------------------------------------------------------
    def schema(self) -> dict:
        return {"version": SCHEMA4, "reward_revision": REWARD_REVISION4, "actions": list(ACTIONS4), "features": list(FEATURES4)}

    def note(self, kind: str, text: str, origin: str = "learned or rule decision", **extra):
        """Society log. origin separates scripted circumstances from residents' own decisions."""
        self.log.append({"minute": self.minute, "kind": kind, "text": text, "origin": origin, **extra})
        self.counts[kind] += 1

    def send(self, kind: str, sender: Resident, receiver: Resident, about: str, effect: str):
        m = Message(kind, sender.id, receiver.id, self.minute, about, effect)
        self.minds[sender.id].messages.appendleft(m)
        self.minds[receiver.id].messages.appendleft(m)
        self.counts[f"message: {kind}"] += 1

    def part(self, r: Resident, objective: str, amount: float):
        if self.step_parts:
            self.step_parts[r.id][objective] += amount

    def wellbeing(self, r: Resident) -> float:
        return 1 - r.need / 4.1

    def known_closed(self, r: Resident) -> set[int]:
        return {m.who for m in r.memories if m.kind in ("closed", "closure report") and self.memory_weight(m) >= KNOWN}

    # ---- plans become promises -----------------------------------------------------------------
    def set_plans(self, plans):
        super().set_plans(plans)
        if self.minds:
            self.commit_to_plans()

    def commit_to_plans(self):
        base = floor(self.minute / 1440) * 1440
        for r in self.residents:
            mind = self.minds[r.id]
            mind.commitments = [c for c in mind.commitments if c.state == "open" and c.until > self.minute]
            for s in r.plan or ():
                if s["activity"] == "socialise" and s["with"] is not None and s["with"] < len(self.residents):
                    due, until = base + s["start"] * 60, base + s["end"] * 60
                    if until > self.minute:
                        mind.commitments.append(Commitment("meet", s["with"], due, until, s["place"], self.minute))
                        self.counts["commitments made"] += 1

    # ---- perception and beliefs ------------------------------------------------------------------
    def update_beliefs(self, r: Resident, s: Perception):
        mind = self.minds[r.id]
        for other in s.nearby:
            b = mind.belief(other.id)
            b.x, b.z, b.seen_at = other.x, other.z, self.minute
            b.went_home = other.goal == other.home and other.action in (Action.GO_HOME, Action.REST)
            if other.health < UNWELL or other.action == Action.SEEK_HELP:
                b.unwell, b.unwell_at, b.unwell_source = clip((UNWELL - other.health) / 0.4 + 0.3), self.minute, None
            elif b.unwell > 0:
                b.unwell = 0.0  # seen well again: the belief is corrected
            edge = r.relationships.get(other.id)
            if edge and edge.friendship > 0.2 and b.usual_food is None:
                b.usual_food = other.preferred_food  # friends know where each other usually eat

    def check_target(self, r: Resident) -> tuple[int, int] | None:
        """The person this resident believes most needs a visit, and where to find them."""
        if not self.beliefs_on:
            return None
        mind = self.minds[r.id]
        best, score = None, 0.05
        for oid, b in mind.beliefs.items():
            u = mind.believed_unwell(oid, self.minute)
            if u <= 0.05 or oid == r.id:
                continue
            edge = r.relationships.get(oid)
            value = u * clip(0.3 + (edge.friendship if edge else 0.0))
            if value > score:
                best, score = oid, value
        if best is None:
            return None
        b = mind.beliefs[best]
        other = self.residents[best]
        edge = r.relationships.get(best)
        knows_home = edge is not None and (edge.friendship > 0.2 or edge.familiarity > 0.3)
        node = other.home if (b.went_home and knows_home) else self.nav.nearest_node(b.x, b.z)
        return best, node

    def belief_informee(self, r: Resident, s: Perception) -> Resident | None:
        """Someone in view who, as far as this resident believes, is about to need news they lack."""
        known = self.known_closed(r)
        if not known:
            return None
        mind = self.minds[r.id]
        for other in s.nearby:
            b = mind.beliefs.get(other.id)
            heading = other.goal if other.action in EATING and not other.reached else None
            usual = b.usual_food if b else None
            for node in known:
                if node in (heading, usual) and (b is None or node not in b.knows_closed):
                    return other
        return None

    def observe(self) -> list[Observation]:
        rows = super().observe()
        if not self.minds:
            return rows
        for r, row in zip(self.residents, rows, strict=True):
            s, mind, p = row.senses, self.minds[r.id], self.minds[r.id].profile
            if self.beliefs_on and not r.unavailable:
                self.update_beliefs(r, s)
            target = self.check_target(r)
            informee = self.belief_informee(r, s) if self.beliefs_on else s.informee
            self.targets[r.id] = {"check": target, "inform": informee}
            needy = s.needs_help
            severity = clip((UNWELL - needy.health) / 0.5) if needy and needy.health < UNWELL else (0.2 if needy else 0.0)
            unwell, far = 0.0, 1.0
            if target:
                oid, node = target
                unwell = mind.believed_unwell(oid, self.minute)
                far = clip(distance(r, self.nodes[node]) / 160)
            owed = max((mind.ties[o.id].gratitude for o in s.nearby if o.id in mind.ties), default=0.0)
            due = float(any(c.state == "open" and c.due - 60 <= self.minute <= c.until for c in mind.commitments))
            helper = float(r.health < UNWELL and any(
                (e := r.relationships.get(o.id)) is not None and e.trust > 0.6 for o in s.nearby))
            row.features.extend([
                p["empathy"], p["responsibility"], p["self_interest"], p["community"], p["promises"], p["reciprocity"],
                severity, unwell, far, float(informee is not None), clip(owed), due, helper,
                mind.guilt, mind.gratitude, mind.satisfaction,
            ])
        return rows

    # ---- decisions ---------------------------------------------------------------------------------
    def go(self, r: Resident, action: Action, target: int):
        if not r.reached and r.goal != target:
            r.reward -= 0.015
        r.action, r.goal = action, target
        r.reached = distance(r, self.nodes[target]) <= 1
        r.indoors = False
        r.activity_since = self.minute
        r.route = deque() if r.reached else deque(self.nav.shortest_path(self.nav.nearest_node(r.x, r.z), target))

    def approach(self, r: Resident, other: Resident) -> int:
        location = r if distance(r, other) < 3 else other
        return self.nav.nearest_node(location.x, location.z)

    def assign(self, r: Resident, action, s: Perception):
        if r.unavailable:
            return
        mind = self.minds[r.id]
        action = int(action)
        if action == CHECK_ON:
            target = self.targets.get(r.id, {}).get("check")
            if target is None:
                return
            mind.checking = target[0]
            if r.goal != target[1] or r.action != Action.HELP:
                self.go(r, Action.HELP, target[1])
                self.counts["check on started"] += 1
            return
        if action != Action.CONTINUE:
            mind.checking = None
        # Somebody visibly in need overrides travel commitments, as a hazard does (round 8).
        if action == Action.HELP and s.needs_help is not None:
            target = self.approach(r, s.needs_help)
            if not (r.action == Action.HELP and r.goal == target):
                self.go(r, Action.HELP, target)
            return
        if action == Action.INFORM and self.beliefs_on:
            other = self.targets.get(r.id, {}).get("inform")
            if other is not None:
                target = self.approach(r, other)
                if not (r.action == Action.INFORM and r.goal == target):
                    self.go(r, Action.INFORM, target)
            return
        super().assign(r, Action(action), s)

    def social_rule(self, r: Resident, row: Observation) -> int:
        """Cooperative teacher for imitation: the original rules, plus helping decided by the
        resident's own moral weights, checking on friends believed unwell, warning people who
        lack news, and memory-aware meals at any hunger."""
        s, mind, f = row.senses, self.minds[r.id], row.features
        danger = s.event.intensity if s.event else 0
        if danger > 0.4 and r.fear + 0.38 * (1 - r.traits[5]) + 0.3 * f[24] > 0.48:
            return Action.AVOID
        if r.hunger > 0.6:  # even when unwell: going hungry while ill makes it much worse
            if s.food is not None and not self.scheduled_open(s.food.id):
                return Action.EAT_ELSEWHERE if s.alternative else Action.GO_HOME
            return Action.EAT_ELSEWHERE if s.food is not None and s.food.id in self.known_closed(r) and s.alternative else Action.EAT
        if r.health < 0.52:
            return Action.SEEK_HELP if s.nearby else Action.GO_HOME
        urgent = r.hunger > 0.75 or r.fatigue > 0.85
        on_shift = r.shift <= self.hour < r.shift + 8 and r.work_done < 0.93
        busy = clip(max(r.hunger, r.fatigue) + (0.2 if self.plan_slot(r) else 0.0))
        if s.needs_help is not None and not urgent:
            if r.action == Action.HELP and mind.checking is None:
                return Action.HELP  # keep helping once started
            edge = r.relationships.get(s.needs_help.id)
            others = any(o.action == Action.HELP and distance(o, s.needs_help) < 4 for o in s.nearby if o is not s.needs_help)
            if self.decide(r, ("help", s.needs_help.id), help_or_work(
                    clip((UNWELL - s.needs_help.health) / 0.4 + 0.3), on_shift, edge.friendship if edge else 0.0, others, busy)):
                return Action.HELP
        target = self.targets.get(r.id, {}).get("check")
        if target is not None and not urgent and not on_shift:
            if r.action == Action.HELP and mind.checking == target[0]:
                return CHECK_ON
            edge = r.relationships.get(target[0])
            if self.decide(r, ("check", target[0]), help_or_work(
                    mind.believed_unwell(target[0], self.minute), False, edge.friendship if edge else 0.0, False, busy)):
                return CHECK_ON
        informee = self.targets.get(r.id, {}).get("inform")
        if informee is not None and mind.profile["empathy"] + mind.profile["community"] > 0.7 + self.teacher_rand() * 0.5:
            return Action.INFORM
        action = self.rule(r, row)
        if action == Action.EAT and s.food is not None and not self.scheduled_open(s.food.id):
            return Action.EAT_ELSEWHERE if s.alternative else Action.GO_HOME
        if action == Action.EAT and s.food is not None and s.food.id in self.known_closed(r) and s.alternative:
            return Action.EAT_ELSEWHERE
        return action

    def decide(self, r: Resident, key: tuple, options) -> bool:
        """One moral choice per situation, remembered for an hour: a resident who decided not to
        help doesn't get to re-roll the dice every four minutes until they do."""
        mind = self.minds[r.id]
        made = mind.decisions.get(key)
        if made is None or self.minute - made[0] > 60:
            option, _ = choose(mind.profile, options, self.teacher_rand)
            made = mind.decisions[key] = (self.minute, option.name == options[0].name)
        return made[1]

    # ---- world dynamics ----------------------------------------------------------------------------
    def activity_effects(self, r: Resident, seconds: float, minutes: float):
        if not self.minds:
            return super().activity_effects(r, seconds, minutes)
        mind = self.minds[r.id]
        before, work, plan, novel = r.reward, r.work_done, r.plan_minutes, r.novel_places
        health = r.health
        super().activity_effects(r, seconds, minutes)
        goals = (r.work_done - work) * WORK_VALUE + (r.plan_minutes - plan) * PLAN_VALUE
        self.part(r, "goals", goals)
        self.part(r, "physical", r.reward - before - goals)
        self.part(r, "curiosity", (r.novel_places - novel) * NOVELTY)
        r.reward = before  # weighted back in at the end of the step
        if mind.ill:
            resting = r.reached and r.action in (Action.REST, Action.GO_HOME)
            if resting:  # resting alone helps, but much more slowly than when well
                r.health = clip(health + min(r.health - health, ILL_REST * minutes))
            elif self.minute - mind.last_helped > 20:
                r.health = max(0.2, r.health - ILL_DECLINE * minutes)
            if r.health < 0.25 and not r.unavailable:
                # Public services: a welfare check takes someone this unwell to the clinic. A
                # simulation safety net, logged as a scripted service, not a resident decision.
                r.health, r.hunger = 0.8, min(r.hunger, 0.3)
                mind.last_helped = self.minute
                self.note("clinic", f"Resident {r.id} was taken to the clinic", resident=r.id, origin="public service")
            if r.health >= UNWELL:
                mind.ill = False
                self.note("recovered", f"Resident {r.id} has recovered", resident=r.id, origin="outcome")
        for name, rate in (("guilt", 720), ("gratitude", 1440), ("satisfaction", 360), ("disappointment", 720)):
            setattr(mind, name, getattr(mind, name) * exp(-minutes / rate))

    def interact(self, minutes: float):
        if not self.minds:
            return super().interact(minutes)
        self.refresh_neighbours()
        for r in self.residents:
            if r.unavailable:
                continue
            mind = self.minds[r.id]
            if r.action == Action.INFORM and not r.indoors:
                self.call_out(r)
            elif r.action == Action.HELP:
                self.give_help(r, minutes)
            elif r.action == Action.SOCIALISE and not r.indoors:
                other = next((o for o in self.area.near(r, TALK_RANGE) if o is not r and o.action == Action.SOCIALISE
                              and o.id > r.id and self.area.clear(r, o)
                              and (not self.explicit_choices or
                                   (self.selected.get(r.id) == o.id and self.selected.get(o.id) == r.id))), None)
                if other is not None:
                    self.chat(r, other, minutes)
            if mind.ill and not r.indoors and (not self.explicit_choices or r.action == Action.SEEK_HELP):
                self.ask_for_help(r)
        self.keep_or_break_promises()

    def call_out(self, r: Resident):
        """Warn someone within calling distance about a shut café they don't know about."""
        known = self.known_closed(r)
        for other in self.area.near(r, CALL_RANGE):
            if other is r or other.indoors or not self.area.can_see(r, other):
                continue
            if self.explicit_choices and self.selected.get(r.id) != other.id:
                continue
            news = [n for n in known if self.knows_closed(other, n) < KNOWN]
            if not news:
                continue
            heading = other.goal if other.action in EATING and not other.reached else None
            b = self.minds[r.id].beliefs.get(other.id)
            relevant = [n for n in news if n in (heading, other.preferred_food)]
            if not self.share_closure(r, other, deliberate=True):
                continue
            told = next((m.who for m in other.memories if m.kind == "closure report" and m.source == r.id), news[0])
            useful = told in relevant
            r.informs += 1
            r.useful_informs += useful
            self.part(r, "cooperation", INFO_VALUE * useful)
            if b is not None or self.beliefs_on:
                self.minds[r.id].belief(other.id).knows_closed[told] = self.minute
            name = self.places[told].name if told in self.places else "the café"
            self.send("warn", r, other, f"{name} is shut", "memory: closure report" + (", changed plans" if useful else ""))
            self.note("warning", f"{r.id} warned {other.id} that {name} is shut", speaker=r.id, listener=other.id, useful=useful)
            for a, b2 in ((r, other), (other, r)):
                self.meet(a, b2, 0.04)
            r.action, r.reached = Action.CONTINUE, True
            return

    def give_help(self, r: Resident, minutes: float):
        mind = self.minds[r.id]
        other = None
        if mind.checking is not None:
            target = self.residents[mind.checking]
            at_home = target.indoors and target.goal == target.home and distance(r, self.nodes[target.home]) <= 2
            if at_home or (distance(r, target) <= TALK_RANGE and self.area.clear(r, target)):
                other = target
            elif r.reached:
                # Arrived and they aren't here, or they're fine: the belief was out of date.
                b = mind.belief(target.id)
                if distance(r, target) > SEE_RANGE:
                    b.unwell = 0.0 if r.reached else b.unwell
                    self.counts["check on: not found"] += 1
                mind.checking = None
                r.action = Action.CONTINUE
                return
        elif not self.explicit_choices:
            other = next((o for o in self.area.near(r, TALK_RANGE) if o is not r and self.area.clear(r, o)
                          and (o.health < UNWELL or (o.action == Action.SEEK_HELP and o.health < 0.91))), None)
        if other is None:
            return
        if other.health >= UNWELL and not self.minds[other.id].ill:
            if mind.checking is not None:
                self.note("visit", f"{r.id} checked on {other.id}, who is fine", helper=r.id, recipient=other.id)
                mind.belief(other.id).unwell = 0.0
                mind.checking = None
                self.visit_company(r, other, minutes)
            return
        given = min(0.95 - other.health, minutes * HELP_RATE)
        if given <= 0:
            return
        first = self.minds[other.id].last_helped < self.minute - 30
        other.health += given
        r.assists += given
        om = self.minds[other.id]
        om.last_helped = self.minute
        mind.tie(other.id).i_helped += given
        tie = om.tie(r.id)
        tie.helped_me += given
        tie.gratitude = clip(tie.gratitude + given * 1.5)
        om.gratitude = clip(om.gratitude + given)
        mind.satisfaction = clip(mind.satisfaction + given * mind.profile["empathy"])
        self.part(r, "cooperation", given * AID_VALUE)
        self.part(r, "moral", given * mind.profile["empathy"])
        self.visit_company(r, other, minutes)
        if first:
            how = "visited at home" if mind.checking is not None and other.indoors else "helped"
            self.send("offer help", r, other, "are you all right?", "health, gratitude")
            self.note("help", f"{r.id} {how} {other.id}", helper=r.id, recipient=other.id,
                      by_belief=mind.checking is not None)
            tie.shared += 1
            mind.tie(other.id).shared += 1
            om.remember_episode(self.minute, f"Resident {r.id} helped me", about=r.id, outcome="helped")
            for w in self.area.near(r, SEE_RANGE):
                if w is not r and w is not other and self.area.can_see(w, r):
                    wt = self.minds[w.id].tie(r.id)
                    wt.respect = clip(wt.respect + 0.05)
        if other.health >= UNWELL:
            self.send("thank", other, r, "thanks for helping", "gratitude, reliability")
            self.minds[other.id].tie(r.id).reliability = clip(tie.reliability + 0.05)
            mind.checking = None

    def visit_company(self, r: Resident, other: Resident, minutes: float):
        for a, b in ((r, other), (other, r)):
            gain = min(a.loneliness, minutes * 0.01)
            a.loneliness -= gain
            a.social += gain
            self.part(a, "social", gain * SOCIAL_VALUE)
            self.meet(a, b, min(0.08, minutes * 0.009))

    def ask_for_help(self, r: Resident):
        mind = self.minds[r.id]
        for other in self.area.near(r, SEE_RANGE):
            if other is r or other.indoors or not self.area.can_see(other, r):
                continue
            if self.explicit_choices and self.selected.get(r.id) != other.id:
                continue
            edge = r.relationships.get(other.id)
            if edge is None or (edge.trust < 0.6 and edge.friendship < 0.2):
                continue
            last = next((m for m in mind.messages if m.kind == "ask help" and m.sender == r.id), None)
            if last is not None and self.minute - last.minute < (30 if last.receiver != other.id else 120):
                continue
            if self.beliefs_on:
                b = self.minds[other.id].belief(r.id)
                b.unwell, b.unwell_at, b.unwell_source = 1.0, self.minute, None
            self.send("ask help", r, other, "I'm not feeling well", "belief: unwell")

    def chat(self, r: Resident, other: Resident, minutes: float):
        for a, b in ((r, other), (other, r)):
            slot = self.plan_slot(a)
            if slot and slot["with"] == b.id and slot["start"] not in a.met_slots:
                a.met_slots.add(slot["start"])
                a.meetups += 1
                self.part(a, "social", MEETUP)
        for participant in (r, other):
            gain = min(participant.loneliness, minutes * 0.026)
            participant.loneliness -= gain
            participant.social += gain
            self.part(participant, "social", gain * SOCIAL_VALUE)
        for a, b in ((r, other), (other, r)):
            self.meet(a, b, min(0.08, minutes * 0.009))
            a.trust = clip(a.trust + minutes * 0.001)
        if self.explicit_choices:
            return
        for a, b in ((r, other), (other, r)):
            self.share_warning(a, b)
            if self.share_closure(a, b):
                told = next((m.who for m in b.memories if m.kind == "closure report" and m.source == a.id), None)
                if told is not None:
                    if self.beliefs_on:
                        self.minds[a.id].belief(b.id).knows_closed[told] = self.minute
                    self.send("share", a, b, "a café is shut", "memory: closure report")
            self.gossip(a, b)
            self.apologise(a, b)

    def gossip(self, speaker: Resident, listener: Resident):
        """Pass on beliefs about third parties: who is unwell, and opinions of people both know."""
        sm, lm = self.minds[speaker.id], self.minds[listener.id]
        edge = listener.relationships.get(speaker.id)
        trust = edge.trust if edge else 0.5
        for third, tie in list(sm.ties.items()):
            if third in (speaker.id, listener.id) or third not in listener.relationships:
                continue
            lt = lm.tie(third)
            lt.respect = clip(lt.respect + 0.1 * trust * (tie.respect - lt.respect))
        if not self.beliefs_on:
            return
        for third, b in list(sm.beliefs.items()):
            if third in (speaker.id, listener.id) or third not in listener.relationships:
                continue
            u = sm.believed_unwell(third, self.minute)
            if u > 0.3 and lm.believed_unwell(third, self.minute) < u * trust:
                lb = lm.belief(third)
                lb.unwell, lb.unwell_at, lb.unwell_source = u * trust, b.unwell_at, speaker.id
                lb.x, lb.z, lb.seen_at, lb.went_home = b.x, b.z, b.seen_at, b.went_home
                self.send("share", speaker, listener, f"{third} is unwell", "belief: unwell")
                self.counts["unwell news passed on"] += 1

    def apologise(self, a: Resident, b: Resident):
        am = self.minds[a.id]
        broken = next((c for c in am.commitments if c.state == "broken" and c.to == b.id), None)
        if broken is None:
            return
        if am.profile["honesty"] + am.profile["promises"] > 0.8 + self.moral_rand() * 0.6:
            t = self.minds[b.id].tie(a.id)
            t.apologies += 1
            t.reliability = clip(t.reliability + 0.04)
            edge = b.relationships.get(a.id)
            if edge:
                edge.conflict = clip(edge.conflict - 0.1)
            am.guilt *= 0.5
            self.send("apologise", a, b, "sorry I missed our meeting", "reliability, conflict")
        broken.state = "settled"

    def keep_or_break_promises(self):
        for r in self.residents:
            mind = self.minds[r.id]
            for c in mind.commitments:
                if c.kind != "meet" or c.state != "open":
                    continue
                partner = self.residents[c.to]
                if c.due <= self.minute <= c.until:
                    if c.place is not None and distance(r, self.nodes[c.place]) <= CALL_RANGE:
                        c.attended = True
                    if distance(r, partner) <= CALL_RANGE and not r.indoors and not partner.indoors:
                        c.state = "kept"
                        t = self.minds[partner.id].tie(r.id)
                        t.promises_kept += 1
                        self.minds[partner.id].remember_episode(
                            self.minute, f"Resident {r.id} kept a promise to me", about=r.id, outcome="kept promise"
                        )
                        t.shared += 1
                        t.reliability = clip(t.reliability + 0.05)
                        mind.satisfaction = clip(mind.satisfaction + 0.1 * mind.profile["promises"])
                        self.part(r, "moral", 0.3 * mind.profile["promises"])
                        self.counts["promises kept"] += 1
                    elif not self.explicit_choices and self.minute - c.due < 4 and (r.fatigue > 0.55 or r.hunger > 0.55):
                        edge = r.relationships.get(partner.id)
                        option, _ = choose(mind.profile, keep_promise(r.fatigue, r.hunger, edge.friendship if edge else 0, True),
                                           self.moral_rand)
                        if option.name == "cancel":
                            c.state = "cancelled"
                            feel = appraise(mind.profile, option)
                            mind.guilt = clip(mind.guilt + feel["guilt"])
                            self.note("promise", f"{r.id} cancelled a meeting with {partner.id}", resident=r.id, partner=partner.id)
                elif self.minute > c.until:
                    self.break_promise(r, partner, c)
            for c in mind.commitments:
                if c.state == "cancelled" and self.minute > c.until:
                    self.break_promise(r, self.residents[c.to], c)

    def break_promise(self, r: Resident, partner: Resident, c: Commitment):
        mind, pm = self.minds[r.id], self.minds[partner.id]
        c.state = "broken"
        t = pm.tie(r.id)
        t.promises_broken += 1
        t.reliability = clip(t.reliability - 0.1)
        waited = any(pc.to == r.id and pc.due == c.due and pc.attended for pc in pm.commitments)
        if waited:
            pm.disappointment = clip(pm.disappointment + 0.2)
        mind.guilt = clip(mind.guilt + 0.15 * mind.profile["promises"])
        pm.remember_episode(self.minute, f"Resident {r.id} missed our meeting", about=r.id, outcome="broke promise")
        self.part(r, "moral", -0.3 * mind.profile["promises"])
        self.counts["promises broken"] += 1

    # ---- the step ------------------------------------------------------------------------------------
    def step(self, actions, rows):
        self.step_parts = [dict.fromkeys(OBJECTIVES, 0.0) for _ in self.residents]
        town_before = sum(self.wellbeing(r) for r in self.residents) / len(self.residents)
        day = floor(self.minute / 1440)
        rows = super().step(actions, rows)
        if floor(self.minute / 1440) > day:
            self.new_day()
        community = (sum(self.wellbeing(r) for r in self.residents) / len(self.residents) - town_before) * 10
        for r, parts in zip(self.residents, self.step_parts, strict=True):
            parts["community"] += community
            mind = self.minds[r.id]
            w = self.weights[r.id]
            r.reward += sum(w[k] * v for k, v in parts.items())
            for k, v in parts.items():
                mind.objectives[k] = mind.objectives.get(k, 0.0) + v
        self.step_parts = []
        return rows

    def new_day(self):
        """Friendships fade a little without contact; stale commitments are dropped."""
        for r in self.residents:
            for oid, edge in r.relationships.items():
                if self.minute - edge.at > 1440:
                    edge.friendship = clip(edge.friendship - 0.03)
                    edge.familiarity = clip(edge.familiarity - 0.01)
            mind = self.minds[r.id]
            mind.commitments = [c for c in mind.commitments if c.state in ("open", "broken") and c.until > self.minute - 1440]

    # ---- metrics ---------------------------------------------------------------------------------------
    def metrics(self) -> list[dict[str, float]]:
        base = super().metrics()
        for row, r, mind in zip(base, self.residents, self.minds, strict=True):
            row.update({f"objective: {k}": mind.objectives.get(k, 0.0) for k in OBJECTIVES})
            row["guilt"] = mind.guilt
            row["gratitude_felt"] = mind.gratitude
            row["friends"] = sum(1 for e in r.relationships.values() if e.friendship > FRIEND)
            row["wellbeing"] = self.wellbeing(r)
        return base
