"""Import the vector spray wall and its holds from the build assets.

Idempotent: re-running after a new outline/colour pass updates the wall and
the hold positions in place, and retires holds the new build no longer has
(never deletes them, so old problems stay readable).

    python manage.py import_spraywall
    python manage.py import_spraywall --holds path/to/holds.json --svg path/to/wall.svg
"""

import json
import re
from pathlib import Path

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils.timezone import now

from spraywall.models import Hold, SprayWall

DEFAULT_SLUG = "spray"
DEFAULT_NAME = "Spray Wall"


class Command(BaseCommand):
    help = "Import the spray wall SVG and hold map from spraywall/data/holds.json."

    def add_arguments(self, parser):
        parser.add_argument(
            "--holds", default=None,
            help="Path to the slim holds JSON (default spraywall/data/holds.json).")
        parser.add_argument(
            "--svg", default=None,
            help="Path to the wall SVG (default spraywall/static/spraywall/wall.svg).")
        parser.add_argument("--name", default=DEFAULT_NAME)
        parser.add_argument("--slug", default=DEFAULT_SLUG)

    def handle(self, *args, **options):
        base = Path(settings.BASE_DIR)
        holds_path = Path(options["holds"] or
                          base / "spraywall" / "data" / "holds.json")
        svg_path = Path(options["svg"] or
                        base / "spraywall" / "static" / "spraywall" / "wall.svg")
        for path in (holds_path, svg_path):
            if not path.exists():
                raise CommandError(f"Missing file: {path}")

        data = json.loads(holds_path.read_text())
        rows = data.get("holds") if isinstance(data, dict) else data
        if not isinstance(rows, list) or not rows:
            raise CommandError("No holds found in the holds file.")
        view_box = data.get("viewBox") if isinstance(data, dict) else None
        width = int(round(view_box[2])) if view_box else 1584
        height = int(round(view_box[3])) if view_box else 2000

        svg_text = svg_path.read_text()
        svg_keys = {int(value) for value in
                    re.findall(r'data-hold-id="(\d+)"', svg_text)}
        hold_keys = {int(row["id"]) for row in rows}
        if svg_keys and svg_keys != hold_keys:
            self.stdout.write(self.style.WARNING(
                f"SVG has {len(svg_keys)} hold ids, JSON has {len(hold_keys)}; "
                f"{len(svg_keys - hold_keys)} only in SVG, "
                f"{len(hold_keys - svg_keys)} only in JSON."))

        with transaction.atomic():
            wall, created = SprayWall.objects.update_or_create(
                slug=options["slug"],
                defaults={
                    "name": options["name"],
                    "svg_name": "spraywall/wall.svg",
                    "width": width,
                    "height": height,
                    "is_visible": True,
                },
            )
            made, updated, retired = self._import_holds(wall, rows)
            if not SprayWall.objects.filter(status="current").exists():
                wall.status = "current"
                wall.save(update_fields=["status"])
        self.stdout.write(self.style.SUCCESS(
            f"{'Created' if created else 'Updated'} wall '{wall.name}' "
            f"({wall.width}x{wall.height}) with {wall.hold_count} active holds "
            f"({made} new, {updated} updated, {retired} retired)."))

    def _import_holds(self, wall, rows):
        existing = {hold.key: hold for hold in wall.holds.all()}
        made = updated = 0
        for row in rows:
            key = int(row["id"])
            defaults = {
                "cx": float(row["cx"]),
                "cy": float(row["cy"]),
                "r": float(row["r"]),
                "fill": row.get("fill", ""),
                "retired_at": None,
            }
            hold = existing.pop(key, None)
            if hold is None:
                Hold.objects.create(wall=wall, key=key, **defaults)
                made += 1
            else:
                for field, value in defaults.items():
                    setattr(hold, field, value)
                hold.save(update_fields=list(defaults))
                updated += 1
        retired = 0
        for hold in existing.values():
            if hold.retired_at is None:
                hold.retired_at = now()
                hold.save(update_fields=["retired_at"])
                retired += 1
        return made, updated, retired
