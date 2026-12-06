"""Estimated journey durations, mirrored in frontend/src/traffic/travelTimes.js."""


def trip_times(direct: float, to_car: float, from_parking: float, walking_speed: float) -> dict[str, float]:
    walking_time = direct / walking_speed
    driving_time = (to_car + from_parking) / walking_speed + direct / 8 + 16
    return {"walk": walking_time, "drive": driving_time}
