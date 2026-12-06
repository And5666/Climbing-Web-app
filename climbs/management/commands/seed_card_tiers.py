"""Put one demo climber for every card tier on the Main Wall leaderboard.

This is a review tool, not real data: each climber is given only sends in
the Main Wall's live set, with hand-set points chosen so their all-time
total lands in a different card tier. Clicking each row on the leaderboard
opens that climber's card, so all eight metals can be seen side by side.

It refuses to touch a non-debug database without --force.
"""

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

from climbs.models import Ascent, Climb, ClimbSet

# username, all-time points. Bands live in accounts/card_tiers.py.
TIER_CLIMBERS = [
    ("card_chalk", 480),
    ("card_slate", 2400),
    ("card_granite", 6800),
    ("card_bronze", 15200),
    ("card_silver", 27400),
    ("card_gold", 55000),
    ("card_platinum", 128000),
    ("card_diamond", 214000),
]


class Command(BaseCommand):
    help = "Create one demo climber per card tier on the Main Wall board."

    def add_arguments(self, parser):
        parser.add_argument(
            "--wall", default="main", choices=["main", "cave"],
            help="Wall whose leaderboard gets the climbers (default main).")
        parser.add_argument(
            "--force", action="store_true",
            help="Allow this against a non-debug database (default: no).")

    def handle(self, *args, **options):
        if not settings.DEBUG and not options["force"]:
            raise CommandError(
                "Refusing to create demo card climbers outside DEBUG. "
                "Pass --force if this is really intended.")
        wall = options["wall"]
        climb_set = ClimbSet.active(wall)
        if climb_set is None:
            raise CommandError(f"No live set on the {wall} wall.")
        climbs = list(Climb.objects.filter(
            climb_set=climb_set, is_active=True))
        if len(climbs) < len(TIER_CLIMBERS):
            raise CommandError(
                "The live set needs at least "
                f"{len(TIER_CLIMBERS)} climbs to seed every tier.")

        User = get_user_model()
        made = []
        with transaction.atomic():
            # Rebuild only our own demo climbers; real accounts are kept.
            demo_names = [name for name, _points in TIER_CLIMBERS]
            User.objects.filter(username__in=demo_names).delete()
            for index, (username, points) in enumerate(TIER_CLIMBERS):
                user = User.objects.create_user(
                    username=username,
                    email=f"{username}@example.com")
                user.set_unusable_password()
                user.save(update_fields=["password"])
                # Each climber sends every live climb once; the points are
                # split evenly with the remainder added to the first rows.
                count = len(climbs)
                base, extra = divmod(points, count)
                for step, climb in enumerate(climbs):
                    Ascent.objects.create(
                        user=user, climb=climb, tries=1 + (step % 3),
                        points=base + (1 if step < extra else 0))
                made.append(f"{username} ({points})")

        self.stdout.write(self.style.SUCCESS(
            f"Created {len(made)} card climbers on the {wall} set "
            f"'{climb_set.label}': " + ", ".join(made)))
