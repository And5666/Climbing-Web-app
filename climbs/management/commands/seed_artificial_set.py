"""Create one believable, artificial setting cycle.

This is a demo/testing tool: it builds a fresh set of climbs for a wall
without touching the real history of any other set. The climbs are
generated with a seeded RNG so a run is reproducible, and they follow the
same grade/tag rules as a hand-set climb.

The command refuses to run against a non-debug database unless --force is
passed, because an artificial set is not something the live wall should get
by accident.
"""

import calendar
import random

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils.timezone import now

from climbs.models import (
    Climb,
    ClimbSet,
    WALL_CHOICES,
    grade_number,
    tag_for_grade,
)

# A spread of grades that reads like a commercial reset: lots of middle,
# a couple of easy warm-ups and a project. Keep in step with V0-V10.
GRADE_WEIGHTS = {
    "V0": 2, "V1": 4, "V2": 6, "V3": 7, "V4": 6,
    "V5": 5, "V6": 4, "V7": 2, "V8": 1, "V9": 1, "V10": 1,
}

# Tape names that exist in the app's palette; the exact colour is shown on
# the wall map and the logbook, the tag drives the marker ring.
TAPES = [
    "white", "cream", "light grey", "grey", "charcoal", "black",
    "tan", "red", "orange", "yellow", "lime", "green", "teal",
    "blue", "navy", "purple", "pink", "brown", "maroon",
]

NAME_PARTS = [
    ("Crimp", "Reaper"), ("Sloper", "Operator"), ("Pinch", "Punch"),
    ("Heel", "Hooker"), ("Toe", "Jam"), ("Mantle", "Piece"),
    ("Gaston", "Castle"), ("Undercling", "King"), ("Sidepull", "Cindy"),
    ("Compression", "Session"), ("Dead", "Point"), ("Campus", "Life"),
    ("Pocket", "Rocket"), ("Dyno", "Mite"), ("Slab", "Happy"),
    ("Jug", "City"), ("Arete", "Racing"), ("Dihedral", "Dan"),
    ("Volume", "Mantle"), ("Roof", "Rider"),
]

MIN_GAP = 16.0


def _month_label(today):
    return f"{calendar.month_name[today.month]} {today.year}"


class Command(BaseCommand):
    help = "Create an artificial setting cycle for testing and demos."

    def add_arguments(self, parser):
        parser.add_argument(
            "--wall", choices=[key for key, _ in WALL_CHOICES],
            default="main", help="Wall to set (default %(default)s).")
        parser.add_argument(
            "--label", default="",
            help="Set label (default: this month and year).")
        parser.add_argument(
            "--climbs", type=int, default=30,
            help="Number of climbs to generate (default %(default)s).")
        parser.add_argument(
            "--seed", type=int, default=20261206,
            help="RNG seed, so a run is reproducible (default %(default)s).")
        parser.add_argument(
            "--no-activate", action="store_true",
            help="Create the set but leave the current set live.")
        parser.add_argument(
            "--replace", action="store_true",
            help="Replace an existing set with the same label and its climbs.")
        parser.add_argument(
            "--force", action="store_true",
            help="Allow this against a non-debug database (default: no).")

    def handle(self, *args, **options):
        if not settings.DEBUG and not options["force"]:
            raise CommandError(
                "Refusing to create an artificial set outside DEBUG. "
                "Pass --force if this is really intended.")
        if options["climbs"] < 1:
            raise CommandError("--climbs must be at least 1.")

        wall = options["wall"]
        label = options["label"].strip() or _month_label(now().date())
        activate = not options["no_activate"]

        existing = ClimbSet.objects.filter(wall=wall, label=label).first()
        if existing and not options["replace"]:
            raise CommandError(
                f"A '{label}' set already exists on {wall}. "
                "Pass --replace to rebuild it.")
        if existing:
            existing.climbs.all().delete()
            existing.delete()

        rng = random.Random(options["seed"])
        names = self._names(rng, options["climbs"])
        spots = self._spots(rng, options["climbs"])
        grades = rng.choices(
            list(GRADE_WEIGHTS), weights=list(GRADE_WEIGHTS.values()),
            k=options["climbs"])

        with transaction.atomic():
            if activate:
                ClimbSet.objects.filter(wall=wall).update(is_active=False)
            climb_set = ClimbSet.objects.create(
                wall=wall, label=label, is_active=activate)
            for index in range(options["climbs"]):
                grade = grades[index]
                # One mystery and one project give the map its special pins.
                if index == 0:
                    tag = "mystery"
                elif index == 1:
                    # A project is the top end of the circuit; V8+ only.
                    tag = "project"
                    grade = "V8"
                else:
                    tag = tag_for_grade(grade) or "white"
                x, y = spots[index]
                Climb.objects.create(
                    name=names[index],
                    colour=rng.choice(TAPES),
                    grade=grade,
                    tag=tag,
                    wall=wall,
                    climb_set=climb_set,
                    is_active=activate,
                    x_percent=round(x, 1),
                    y_percent=round(y, 1),
                )

        self.stdout.write(self.style.SUCCESS(
            f"Created '{label}' on {wall}: {options['climbs']} climbs, "
            f"{'live' if activate else 'not live'}."))

    def _names(self, rng, count):
        names = []
        used = set()
        pairs = list(NAME_PARTS)
        rng.shuffle(pairs)
        for index in range(count):
            # Roughly a third of a real set has no name written up.
            if index % 3 != 2:
                names.append("")
                continue
            first, second = pairs[index % len(pairs)]
            name = f"{first} {second}"
            if name in used:
                name = f"{name} {index}"
            used.add(name)
            names.append(name)
        return names

    def _spots(self, rng, count):
        """Scatter climbs over the board, keeping marker circles apart."""
        # The wall diagram is a narrow, tall band inside the marker
        # layer; keep pins on it rather than in the empty margins.
        left, right = 58.0, 198.0
        top, bottom = 14.0, 498.0
        placed = []
        for _ in range(count):
            spot = None
            for _attempt in range(400):
                x = rng.uniform(left, right)
                y = rng.uniform(top, bottom)
                if all((x - px) ** 2 + (y - py) ** 2 >= MIN_GAP ** 2
                       for px, py in placed):
                    spot = (x, y)
                    break
            if spot is None:
                # The wall is fuller than the random walk likes; place on a
                # simple jittered grid rather than looping forever.
                columns = max(1, int((right - left) // MIN_GAP))
                index = len(placed)
                x = left + (index % columns) * MIN_GAP
                y = top + (index // columns) * MIN_GAP
                spot = (min(x, right), min(y, bottom))
            placed.append(spot)
        return placed
