import unittest
from workload import validate, quantiles, plan, verify, transitions


class RampTest(unittest.TestCase):
    def test_invalid(self):
        for stages in ([], [0], [33], [8, 4], [True], [4, 4]):
            with self.assertRaises(ValueError):
                validate(dict(stages=stages, seed=1, readers=2, cycles=1, seconds=3))

    def test_seeded_inventory(self):
        self.assertEqual(plan(8, 17), plan(16, 17)[:8])
        self.assertEqual(len(set(plan(32, 17))), 32)

    def test_path_and_type(self):
        expected = dict(type="file-digital", parameters=dict(Path="safe"))
        for bad in [dict(type="rpi"), dict(type="file-digital", parameters=dict(Path="other"))]:
            with self.assertRaises(ValueError):
                verify(bad, expected)

    def test_edges(self):
        self.assertEqual(transitions([10, 10.2, 15], [10, 12]), (1, 2))
        self.assertEqual(transitions([10.1, 12], [10, 12]), (0, 0))

    def test_quantiles(self):
        self.assertEqual(quantiles(range(1, 101)), [50, 95, 99])

    def test_stop_never_creates(self):
        from workload import recover
        def empty(route):
            return []
        self.assertEqual(recover(empty), ([], []))

    def test_foreign_outlet_is_rejected(self):
        from workload import recover
        def wrong(route):
            return {"equipment": [dict(name="Lab3452 01 Foo", id="8", outlet="1")],
                    "drivers": [], "outlets": [dict(id="1", driver="rpi")],
                    "timers": []}[route]
        with self.assertRaises(ValueError):
            recover(wrong)

    def test_no_duplicate_targets(self):
        from workload import find
        with self.assertRaises(ValueError):
            find([dict(name="a"), dict(name="a")], "a")

    def test_disposable_only(self):
        from run import ssh
        with self.assertRaises(ValueError):
            ssh(dict(address="10.0.0.1", disposable=False))

    def test_current_requires_measurement(self):
        from report import peak_current
        self.assertIsNone(peak_current([], 10, 11))
        self.assertEqual(peak_current([{"ts": 8, "amps": 9}, {"ts": 10.2, "amps": 1.4}], 10, 11), 1.4)
        with self.assertRaises(ValueError):
            peak_current([{"ts": 10, "amps": -1}], 9, 11)

    def test_cleanup_continues_after_error(self):
        from workload import disarm
        seen = []
        def api(path, method, body):
            seen.append(path)
            if path == "timers/1":
                raise RuntimeError("unavailable")
        with self.assertRaises(RuntimeError):
            disarm(api, ["2"], [("1", {}), ("3", {})])
        self.assertEqual(seen, ["timers/1", "timers/3", "equipment/2/control"])

    def test_login_jar_must_be_private(self):
        from run import session
        import tempfile
        with tempfile.NamedTemporaryFile() as jar:
            import os
            os.chmod(jar.name, 0o644)
            with self.assertRaises(ValueError):
                session({"jar": jar.name})

    def test_reject_unsupported_fields(self):
        with self.assertRaises(ValueError):
            validate(dict(stages=[8], readers=4, seed=1, cycles=1, seconds=10, gpio=18))
