import unittest
from fleet import summary, validate


class FleetTest(unittest.TestCase):
    def test_nearest_rank(self):
        self.assertEqual(summary(list(range(20, 0, -1))), dict(n=20, p50=10, p95=19))

    def test_reject_unmarked_or_live(self):
        for settings in [{}, {"name": "Fleet 3452"}, {"capabilities": {"dev_mode": True}}]:
            with self.assertRaises(ValueError):
                validate(settings)

    def test_accept_disposable(self):
        validate({"name": "Fleet 3452", "capabilities": {"dev_mode": True}})
