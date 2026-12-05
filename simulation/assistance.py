"""Matched neighbourhood incidents for measuring learned cooperation."""

from __future__ import annotations

from math import cos, pi, sin

from simulation.residents import Action, ResidentSimulation, distance

INCIDENT_STEP = 4
ASSISTANCE_HORIZON = 32


class AssistanceScenario:
    """Create local opportunities to help with existing resident actions and rewards."""

    def __init__(self, world: ResidentSimulation, incident: bool, onset: int = INCIDENT_STEP):
        self.world = world
        self.incident = incident
        self.onset = onset
        self.recipients = []
        self.helpers = []
        self.hungry_helpers = []
        self.initial_health = []
        anchors = [node for node in world.nodes.values() if node.kind == "sidewalk"]
        if not anchors:
            raise ValueError("An assistance scenario requires sidewalk nodes")
        used = []
        for start in range(0, len(world.residents), 3):
            group = world.residents[start:start + 3]
            if len(group) < 2:
                break
            eligible = [node for node in anchors if all(distance(node, other) > 26 for other in used)] or anchors
            anchor = eligible[int(world.rand() * len(eligible))]
            used.append(anchor)
            recipient = group[int(world.rand() * len(group))]
            self.recipients.append(recipient)
            hungry = next(resident for resident in group if resident is not recipient)
            direction = world.rand() * 2 * pi
            for offset, resident in enumerate(group):
                bearing = direction + offset * 2 * pi / len(group)
                resident.x = anchor.x + 0.76 * sin(bearing)
                resident.z = anchor.z + 0.76 * cos(bearing)
                resident.heading = bearing + pi
                resident.action = Action.CONTINUE
                resident.goal = anchor.id
                resident.reached = True
                resident.health = max(0.87, resident.health)
                if resident is not recipient:
                    self.helpers.append(resident)
            hungry.hunger = 0.57 + 0.25 * world.rand()
            self.hungry_helpers.append(hungry)

    def apply(self, decision: int):
        if decision != self.onset:
            return
        if self.incident:
            for resident in self.recipients:
                resident.health = 0.43 + self.world.rand() * 0.08
                resident.fear = 0.22
                resident.stress = 0.45
        self.initial_health = [resident.health for resident in self.recipients]

    def outcomes(self):
        recipients = self.recipients
        helpers = self.helpers
        return {
            "health_gain": sum(r.health - before for r, before in zip(recipients, self.initial_health, strict=True)) / len(recipients),
            "help_delivered": sum(r.assists for r in helpers) / len(recipients),
            "recipient_recovery_rate": sum(r.health >= 0.74 for r in recipients) / len(recipients),
            "helper_count": sum(r.assists > 0 for r in helpers),
            "helper_hunger": sum(r.hunger for r in helpers) / len(helpers),
            "hungry_helper_count": sum(r.assists > 0 for r in self.hungry_helpers),
            "new_relationships": sum(len(r.relationships) for r in self.world.residents),
        }
