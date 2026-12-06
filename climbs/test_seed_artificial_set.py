"""Tests for the artificial setting-cycle command."""

from io import StringIO

from django.core.management import call_command
from django.test import TestCase

from climbs.models import (
    Climb,
    ClimbSet,
    GRADES_BY_TAG,
    TAG_VALUES,
    WALL_MAP_HEIGHT,
    WALL_MAP_WIDTH,
)
from climbs.models import grade_number


class SeedArtificialSetTests(TestCase):
    def run_command(self, **options):
        out = StringIO()
        # Django runs tests with DEBUG=False, so the live-data guard needs
        # the explicit flag; the guard itself is covered below.
        options.setdefault("force", True)
        call_command("seed_artificial_set", stdout=out, **options)
        return out.getvalue()

    def test_creates_one_live_set_of_valid_climbs(self):
        self.run_command(wall="main", label="Test Reset", climbs=12)
        climb_set = ClimbSet.objects.get(wall="main", label="Test Reset")
        self.assertTrue(climb_set.is_active)
        self.assertEqual(climb_set.climbs.count(), 12)
        self.assertEqual(
            ClimbSet.objects.filter(wall="main", is_active=True).count(), 1)
        for climb in climb_set.climbs.all():
            self.assertEqual(climb.wall, "main")
            self.assertTrue(0 < climb.x_percent < WALL_MAP_WIDTH)
            self.assertTrue(0 < climb.y_percent < WALL_MAP_HEIGHT)
            self.assertIn(climb.tag, TAG_VALUES)
            if climb.tag == "mystery":
                continue
            number = grade_number(climb.grade)
            self.assertIsNotNone(number)
            self.assertIn(climb.grade, GRADES_BY_TAG[climb.tag])
        # V8+ climbs become projects; the command always seeds one V8.
        projects = climb_set.climbs.filter(tag="project")
        self.assertGreaterEqual(projects.count(), 1)
        self.assertIn("V8", set(projects.values_list("grade", flat=True)))
        # One named climb, one mystery pin, the rest are normal set climbs.
        self.assertEqual(climb_set.climbs.filter(tag="mystery").count(), 1)
        self.assertGreaterEqual(
            climb_set.climbs.exclude(name="").count(), 1)

    def test_can_be_created_without_taking_over_the_wall(self):
        self.run_command(wall="cave", label="Hidden Reset", climbs=4,
                         no_activate=True)
        climb_set = ClimbSet.objects.get(wall="cave", label="Hidden Reset")
        self.assertFalse(climb_set.is_active)
        self.assertFalse(climb_set.climbs.filter(is_active=True).exists())

    def test_refuses_to_reuse_a_label_without_replace(self):
        self.run_command(wall="main", label="Repeat Me", climbs=3)
        with self.assertRaisesMessage(Exception, "already exists"):
            self.run_command(wall="main", label="Repeat Me", climbs=3)

    def test_replace_rebuilds_the_same_set(self):
        self.run_command(wall="main", label="Swap Me", climbs=3)
        first = ClimbSet.objects.get(wall="main", label="Swap Me")
        self.run_command(wall="main", label="Swap Me", climbs=5,
                         replace=True)
        second = ClimbSet.objects.get(wall="main", label="Swap Me")
        self.assertNotEqual(first.id, second.id)
        self.assertEqual(second.climbs.count(), 5)

    def test_a_seeded_run_is_reproducible(self):
        self.run_command(wall="main", label="Seed A", climbs=6, seed=11,
                         no_activate=True)
        self.run_command(wall="main", label="Seed B", climbs=6, seed=11,
                         no_activate=True)
        a = list(Climb.objects.filter(
            climb_set__label="Seed A").order_by("id").values_list(
                "grade", "tag", "x_percent", "y_percent", "name", "colour"))
        b = list(Climb.objects.filter(
            climb_set__label="Seed B").order_by("id").values_list(
                "grade", "tag", "x_percent", "y_percent", "name", "colour"))
        self.assertEqual(a, b)


    def test_refuses_outside_debug_without_force(self):
        with self.assertRaisesMessage(Exception, "outside DEBUG"):
            call_command("seed_artificial_set", wall="main",
                         label="Unsafe", climbs=2, stdout=StringIO())
