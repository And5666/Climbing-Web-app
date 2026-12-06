"""Dev-only sample problems so the spray wall is not empty on a fresh build.

    python manage.py seed_spray_demo            # add missing samples
    python manage.py seed_spray_demo --clear    # remove them again

The samples are marked in the description; everything else is left alone.
"""

import random

from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand, CommandError

from spraywall.models import (
    ProblemHold,
    SprayAscent,
    SprayProblem,
    SprayWall,
)

SAMPLE_PREFIX = "Sample problem — replace it with a real set."
# One sample send per sample problem, for the setter. The try count is the
# kind: 1 is a flash, anything higher is a send. The models tests use the
# same derivation, so the demo board shows both labels and a ranked set.
DEMO_TRIES = [1, 2, 1, 3, 1, 2, 1, 4, 2, 1]
SAMPLES = [
    ("Warm-up Traverse", "V0", "juggy"),
    ("Big Jug Ladder", "V1", "juggy"),
    ("Sloper Diaries", "V2", "slopey"),
    ("Pocket Patrol", "V3", "crimpy"),
    ("Crimp Ladder", "V4", "crimpy"),
    ("The Heel Hook", "V5", "technical"),
    ("Chalk & Cheese", "V6", "technical"),
    ("Sunday Project", "V7", "powerful"),
    ("Three Fingers Deep", "V8", "crimpy"),
    ("The Long Reach", "V9", "dynamic"),
]


def _nearest(holds, target_x, low_y, high_y, used, rng, jitter=0):
    """Closest unused hold to a target x inside a y band."""
    pool = [h for h in holds
            if low_y <= h.cy <= high_y and h.key not in used]
    if not pool:
        return None
    aim = target_x + rng.randint(-jitter, jitter)

    def distance(hold):
        return abs(hold.cx - aim) + abs(hold.cy - (low_y + high_y) / 2) * 0.2

    return min(pool, key=distance)


class Command(BaseCommand):
    help = "Dev only: create a set of sample spray problems."

    def add_arguments(self, parser):
        parser.add_argument(
            "--clear", action="store_true",
            help="Delete the sample problems and stop.")

    def handle(self, *args, **options):
        wall = (SprayWall.objects.filter(is_visible=True, status="current")
                .order_by("id").first())
        if wall is None:
            wall = SprayWall.objects.filter(is_visible=True).order_by("id").first()
        if wall is None:
            raise CommandError("No spray wall yet. Run import_spraywall first.")

        if options["clear"]:
            removed = SprayProblem.objects.filter(
                wall=wall, description__startswith=SAMPLE_PREFIX).count()
            SprayProblem.objects.filter(
                wall=wall, description__startswith=SAMPLE_PREFIX).delete()
            self.stdout.write(self.style.SUCCESS(
                f"Removed {removed} sample problems."))
            return

        holds = list(wall.active_holds.order_by("cy", "cx"))
        if len(holds) < 40:
            raise CommandError(
                f"Only {len(holds)} holds imported; need at least 40.")
        User = get_user_model()
        setter = (User.objects.filter(is_superuser=True).order_by("id").first()
                  or User.objects.order_by("id").first())
        if setter is None:
            raise CommandError("Create a user before seeding sample problems.")

        rng = random.Random(7)
        made = 0
        for index, (name, grade, style) in enumerate(SAMPLES):
            target_x = 220 + (index * 137) % 1150
            used = set()
            picked = []

            starts = []
            for _ in range(1 + index % 2):
                hold = _nearest(holds, target_x, 1620, 1850, used, rng, 60)
                if hold:
                    starts.append(hold)
                    used.add(hold.key)
            if not starts:
                continue

            finish = _nearest(holds, target_x, 80, 330, used, rng, 220)
            if finish is None:
                continue
            used.add(finish.key)

            hands = []
            band_count = 4 + index % 4
            for step in range(band_count):
                low = 380 + step * (1180 / band_count)
                high = low + (1180 / band_count) - 40
                hold = _nearest(holds, target_x, low, high, used, rng, 170)
                if hold:
                    hands.append(hold)
                    used.add(hold.key)

            feet = []
            for _ in range(2 + index % 2):
                hold = _nearest(holds, target_x, 1420, 1680, used, rng, 220)
                if hold:
                    feet.append(hold)
                    used.add(hold.key)

            picked.extend((hold, "start") for hold in starts)
            picked.extend((hold, "hand") for hold in hands)
            picked.extend((hold, "foot") for hold in feet)
            picked.append((finish, "finish"))

            existing = SprayProblem.objects.filter(wall=wall, name=name).first()
            if existing is not None and not existing.description.startswith(
                    SAMPLE_PREFIX):
                self.stdout.write(self.style.WARNING(
                    f"Skipped '{name}': a real problem already has that name."))
                continue
            problem, created = SprayProblem.objects.update_or_create(
                wall=wall, name=name,
                defaults={
                    "grade": grade,
                    "setter": setter,
                    "status": "published",
                    "style": style,
                    "description": SAMPLE_PREFIX,
                },
            )
            problem.problem_holds.all().delete()
            ProblemHold.objects.bulk_create([
                ProblemHold(problem=problem, hold=hold, role=role)
                for hold, role in picked
            ])
            if problem.published_at is None:
                from django.utils.timezone import now
                problem.published_at = now()
                problem.save(update_fields=["published_at"])
            # A sends-only row: the try count derives flash vs send.
            SprayAscent.objects.update_or_create(
                problem=problem, user=setter,
                defaults={"attempts": DEMO_TRIES[index % len(DEMO_TRIES)]})
            made += 1

        self.stdout.write(self.style.SUCCESS(
            f"Seeded {made} sample problems on '{wall.name}' as {setter}."))
