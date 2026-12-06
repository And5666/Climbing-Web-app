"""Tests for the demo card-tier climbers."""

from io import StringIO

from django.contrib.auth import get_user_model
from django.core.management import call_command
from django.test import TestCase

from accounts.card_tiers import tier_for_points
from climbs.models import Ascent, Climb, ClimbSet


class SeedCardTiersTests(TestCase):
    def setUp(self):
        self.climb_set = ClimbSet.objects.create(
            wall="main", label="Test Set", is_active=True)
        for index in range(12):
            Climb.objects.create(
                name="", colour="white", grade="V3", tag="green",
                wall="main", climb_set=self.climb_set, is_active=True,
                x_percent=10 + index, y_percent=20 + index)

    def run_command(self, **options):
        options.setdefault("force", True)
        out = StringIO()
        call_command("seed_card_tiers", stdout=out, **options)
        return out.getvalue()

    def test_creates_one_climber_in_every_tier(self):
        self.run_command(wall="main")
        User = get_user_model()
        rows = []
        for username in ("card_chalk", "card_slate", "card_granite",
                         "card_bronze", "card_silver", "card_gold",
                         "card_platinum", "card_diamond"):
            user = User.objects.get(username=username)
            points = sum(user.ascents.values_list("points", flat=True))
            rows.append((username, points, tier_for_points(points)["key"]))
        self.assertEqual(
            [row[2] for row in rows],
            ["chalk", "slate", "granite", "bronze",
             "silver", "gold", "platinum", "diamond"])
        self.assertEqual(Ascent.objects.count(), 8 * 12)

    def test_rerun_rebuilds_without_duplicating(self):
        self.run_command(wall="main")
        first = Ascent.objects.count()
        self.run_command(wall="main")
        self.assertEqual(Ascent.objects.count(), first)
        self.assertEqual(
            get_user_model().objects.filter(
                username__startswith="card_").count(), 8)

    def test_refuses_outside_debug_without_force(self):
        with self.assertRaisesMessage(Exception, "outside DEBUG"):
            call_command("seed_card_tiers", wall="main", stdout=StringIO())

    def test_needs_a_live_set(self):
        ClimbSet.objects.update(is_active=False)
        with self.assertRaisesMessage(Exception, "No live set"):
            self.run_command(wall="main")
