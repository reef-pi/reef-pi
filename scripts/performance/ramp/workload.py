"""Deterministic virtual inventory and strict reconciliation."""
import datetime
import math
import random

TAG = "Lab3452 "
NAMES = ("Return", "Skimmer", "Refugium", "Wave pump", "Heater", "Chiller", "UV", "Feeder")


def validate(p):
    required = {"stages", "seed", "cycles", "readers", "seconds"}
    if not required <= p.keys() or p.keys() - required - {"pause_ms", "limit_ms", "pattern"}:
        raise ValueError("profile schema")
    stages = p["stages"]
    for key, low, high in [("pause_ms", 5, 1000), ("limit_ms", 1, 5000)]:
        if key in p and (type(p[key]) is not int or not low <= p[key] <= high):
            raise ValueError("invalid " + key)
    if not stages or sorted(set(stages)) != stages:
        raise ValueError("expected increasing stages")
    for value, limit in [(s, 32) for s in stages] + [
            (p["readers"], 8), (p["cycles"], 10), (p["seconds"], 120)]:
        if type(value) is not int or not 1 <= value <= limit:
            raise ValueError("outside profile bounds")
    if type(p["seed"]) is not int or p.get("pattern", "burst") not in ("burst", "spread"):
        raise ValueError("invalid seed or pattern")


def plan(n, seed):
    names = list(NAMES)
    random.Random(seed).shuffle(names)
    return [TAG + f"{i+1:02} {names[i % len(names)]} (Virtual)" for i in range(n)]


def quantiles(values):
    data = sorted(values)
    return [round(data[math.ceil(len(data)*p/100)-1], 2) for p in (50, 95, 99)] if data else []


def transitions(actual, expected):
    remaining = list(actual)
    missed = 0
    for due in expected:
        match = next((x for x in remaining if -.15 <= x-due < 1), None)
        if match is None:
            missed += 1
        else:
            remaining.remove(match)
    return missed, len(remaining)


def verify(item, expected):
    if isinstance(expected, dict):
        for key, value in expected.items():
            if not isinstance(item, dict) or key not in item:
                raise ValueError("missing field " + key)
            verify(item[key], value)
    elif isinstance(expected, list):
        if not isinstance(item, list) or len(item) != len(expected):
            raise ValueError("unexpected steps")
        for left, right in zip(item, expected):
            verify(left, right)
    elif type(item) is not type(expected) or item != expected:
        raise ValueError("tag collision or unsafe mapping")


def find(rows, name):
    matches = [v for v in rows if v.get("name") == name]
    if len(matches) > 1:
        raise ValueError("ambiguous name")
    if matches and not matches[0]["id"].isdigit():
        raise ValueError("invalid id")
    return matches[0] if matches else None


def ensure(api, route, body, check=None):
    row = find(api(route), body["name"])
    if not row:
        api(route, "PUT", body)
        row = find(api(route), body["name"])
    verify(row, body if check is None else check)
    return row["id"]


def schedule(name, target, when=None):
    at = datetime.datetime.fromtimestamp(when) if when else None
    return dict(name=name, type="equipment", enable=bool(at), month="*", week="*",
                day="*", hour=str(at.hour) if at else "*", minute=str(at.minute) if at else "*",
                second=str(at.second) if at else "0",
                target=dict(id=target, on=True, revert=True, duration=1))


def provision(api, paths, seed):
    equipment, timers, macros = [], [], []
    for i, name in enumerate(plan(len(paths), seed)):
        path = str(paths[i])
        spec = dict(name=name, type="file-digital")
        driver = ensure(api, "drivers", dict(**spec, config={"Path": path}),
                        dict(**spec, parameters={"Path": path}))
        rows = [v for v in api("outlets") if v["driver"] == driver]
        verify(rows, [dict(pin=0, reverse=False, name=name+"-0")])
        eq = ensure(api, "equipment", dict(name=name, outlet=rows[0]["id"],
                                          stay_off_on_boot=True))
        equipment.append(eq)
        for k in ("A", "B"):
            job = schedule(name+" "+k, eq)
            existing = find(api("timers"), job["name"])
            if existing:
                verify(existing, dict(type="equipment", target=job["target"]))
                if existing["enable"]:
                    api("timers/"+existing["id"], "POST", job)
            timers.append((ensure(api, "timers", job), job))
        if i % 2 == 0:
            def switch(on):
                return dict(type="equipment", config=dict(id=eq, on=on))
            steps = [switch(True), dict(type="wait", config=dict(duration=1)), switch(False)]
            macros.append(ensure(api, "macros", dict(name=name+" flush", steps=steps)))
    return equipment, timers, macros


def disarm(api, equipment, timers):
    errors = []
    for key, body in timers:
        try:
            api("timers/"+key, "POST", body)
        except Exception:
            errors.append("timer "+key)
    for key in equipment:
        try:
            api("equipment/"+key+"/control", "POST", dict(on=False))
        except Exception:
            errors.append("equipment "+key)
    if errors:
        raise RuntimeError("cleanup failed " + str(errors))
    jobs = {x["id"]: x for x in api("timers")}
    states = {x["id"]: x["on"] for x in api("equipment")}
    if any(jobs[k]["enable"] for k, _ in timers) or any(states[k] for k in equipment):
        raise RuntimeError("unsafe final state")


def recover(api):
    """Resolve installed managed outputs afresh before sending any stop command."""
    drivers = api("drivers")
    outlets = api("outlets")
    jobs = api("timers")
    equipment, timers = [], []
    for item in api("equipment"):
        name = item["name"]
        if not name.startswith(TAG):
            continue
        index = int(name[len(TAG):].split()[0])-1
        if not 0 <= index < 32 or not item["id"].isdigit():
            raise ValueError("unexpected lab id")
        driver = find(drivers, name)
        expected = f"/var/lib/reef-pi/virtual-ramp-3452-{index:02}.state"
        verify(driver, dict(type="file-digital", parameters=dict(Path=expected)))
        verify(find(outlets, name+"-0"), dict(id=item["outlet"], driver=driver["id"],
                                              pin=0, reverse=False))
        equipment.append(item["id"])
        for k in ("A", "B"):
            job = schedule(name+" "+k, item["id"])
            existing = find(jobs, job["name"])
            if existing:
                verify(existing, dict(type="equipment", target=job["target"]))
                timers.append((existing["id"], job))
    return equipment, timers
