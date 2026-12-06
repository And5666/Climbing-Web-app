"""Models for the spray wall.

A spray wall is the opposite of a tape circuit: the holds are fixed and the
climbers set their own problems. Nothing here touches the circuit scoring,
the leaderboard or the anticheat heuristics; spray sends are personal stats.

Holds are never deleted. A reset retires holds and new problems stop using
them, while old problems stay readable as history. A full re-shoot creates a
new SprayWall row, so the old wall and every problem on it keep working.
"""

from django.conf import settings
from django.db import models
from django.utils import timezone

from climbs.models import GRADE_CHOICES, grade_number


ROLE_CHOICES = [
    ("start", "Start"),
    ("hand", "Hand"),
    ("foot", "Foot only"),
    ("finish", "Finish"),
]
ROLE_KEYS = [key for key, _ in ROLE_CHOICES]

# The exact ring colours of the Kilter Board app, sampled pixel for pixel
# from its official board view (Play Store screenshot, 2026). They are the
# app's hold-role colours, not the colour of the physical hold.
ROLE_COLOURS = {
    "start": "#33DF4C",   # green
    "hand": "#0CCCF2",    # cyan
    "foot": "#FFF700",    # yellow
    "finish": "#FF00FF",  # magenta
}
ROLE_LABELS = dict(ROLE_CHOICES)
ROLES = [
    {"key": key, "label": label, "colour": ROLE_COLOURS[key]}
    for key, label in ROLE_CHOICES
]

STATUS_CHOICES = [
    ("draft", "Draft"),
    ("published", "Published"),
    ("retired", "Retired"),
]
WALL_STATUS_CHOICES = [
    ("draft", "Draft"),
    ("current", "Current"),
    ("archived", "Archived"),
]
# A problem's style is a setters' label, not a grade. Keep it short and
# stable; the public filter allows several at once (OR).
STYLE_CHOICES = [
    ("powerful", "Powerful"),
    ("technical", "Technical"),
    ("crimpy", "Crimpy"),
    ("slopey", "Slopey"),
    ("juggy", "Juggy"),
    ("pinchy", "Pinchy"),
    ("dynamic", "Dynamic"),
    ("endurance", "Endurance"),
]
STYLE_KEYS = [key for key, _ in STYLE_CHOICES]

MAX_HOLDS = 60
MAX_NAME = 120
MAX_DESCRIPTION = 2000


class SprayWall(models.Model):
    """One physical spray wall and its photo-derived vector map."""

    name = models.CharField(max_length=100)
    slug = models.SlugField(max_length=60, unique=True)
    # static path under spraywall/static, e.g. "spraywall/wall.svg".
    # Imported builds use this; admin uploads use the svg FileField below.
    svg_name = models.CharField(max_length=120, default="spraywall/wall.svg")
    svg = models.FileField(upload_to="spray/walls/", blank=True, null=True)
    # canonical coordinate space, the same as the SVG viewBox
    width = models.PositiveIntegerField(default=1584)
    height = models.PositiveIntegerField(default=2000)
    # draft: admin only; current: the board users set on; archived: old
    # board users can still browse and read.
    status = models.CharField(
        max_length=10, choices=WALL_STATUS_CHOICES, default="current")
    is_visible = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["id"]

    def __str__(self):
        return self.name

    @property
    def active_holds(self):
        return self.holds.filter(retired_at__isnull=True)

    @property
    def hold_count(self):
        return self.active_holds.count()

    @property
    def is_current(self):
        return self.status == "current"

    @property
    def svg_url(self):
        from django.templatetags.static import static
        if self.svg:
            return self.svg.url
        return static(self.svg_name or "spraywall/wall.svg")


class Hold(models.Model):
    """A physical hold on the vector wall.

    key is the data-hold-id in the SVG, which is what the browser sees.
    Coordinates are canonical pixels, not percentages, so the SVG overlay and
    the ring layer share one coordinate space.
    """

    wall = models.ForeignKey(
        SprayWall, on_delete=models.PROTECT, related_name="holds")
    key = models.PositiveIntegerField()
    cx = models.FloatField()
    cy = models.FloatField()
    r = models.FloatField(default=10)
    fill = models.CharField(max_length=7, blank=True, default="")
    # a retired hold is still on the wall photo, it just is not part of any
    # new problem. never delete: old problems must keep their holds.
    retired_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["key"]
        constraints = [
            models.UniqueConstraint(
                fields=["wall", "key"], name="unique_hold_key_per_wall"),
        ]

    def __str__(self):
        return f"hold {self.key} on {self.wall}"

    def retire(self):
        self.retired_at = timezone.now()
        self.save(update_fields=["retired_at"])

    def restore(self):
        self.retired_at = None
        self.save(update_fields=["retired_at"])


class SprayProblem(models.Model):
    wall = models.ForeignKey(
        SprayWall, on_delete=models.PROTECT, related_name="problems")
    name = models.CharField(max_length=MAX_NAME)
    grade = models.CharField(max_length=5, choices=GRADE_CHOICES)
    # denormalised so ordering by grade does not sort V10 before V2
    grade_number = models.PositiveSmallIntegerField(default=0)
    setter = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE,
        related_name="spray_problems")
    status = models.CharField(
        max_length=10, choices=STATUS_CHOICES, default="draft")
    description = models.TextField(max_length=MAX_DESCRIPTION, blank=True,
                                   default="")
    # Legacy single style kept in step for older clients and filters;
    # styles is the list the setter actually picked, comma separated.
    style = models.CharField(
        max_length=20, choices=STYLE_CHOICES, blank=True, default="")
    styles = models.CharField(max_length=120, blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    published_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-published_at", "-id"]
        indexes = [
            models.Index(fields=["wall", "status"]),
            models.Index(fields=["status", "-published_at"]),
        ]

    def __str__(self):
        return f"{self.name} ({self.grade})"

    @property
    def style_list(self):
        """Unique, known style keys in the order the setter picked them."""
        seen = []
        for key in (self.styles or "").split(","):
            key = key.strip()
            if key in STYLE_KEYS and key not in seen:
                seen.append(key)
        return seen

    def save(self, *args, **kwargs):
        self.grade_number = grade_number(self.grade) or 0
        keys = self.style_list
        if keys:
            self.styles = ",".join(keys)
            self.style = keys[0]
        elif self.style in STYLE_KEYS:
            self.styles = self.style
        else:
            self.styles = ""
            self.style = ""
        super().save(*args, **kwargs)

    @property
    def is_published(self):
        return self.status == "published"

    @property
    def hold_count(self):
        return self.problem_holds.count()

    def role_counts(self):
        counts = {key: 0 for key in ROLE_KEYS}
        for problem_hold in self.problem_holds.all():
            if problem_hold.role in counts:
                counts[problem_hold.role] += 1
        return counts


class ProblemHold(models.Model):
    """A hold in a problem, with the role it plays in that problem."""

    problem = models.ForeignKey(
        SprayProblem, on_delete=models.CASCADE, related_name="problem_holds")
    hold = models.ForeignKey(
        Hold, on_delete=models.PROTECT, related_name="problem_holds")
    role = models.CharField(max_length=8, choices=ROLE_CHOICES)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["problem", "hold"], name="unique_hold_per_problem"),
        ]
        ordering = ["hold__key"]

    def __str__(self):
        return f"{self.role} {self.hold.key} on {self.problem}"


class SprayAscent(models.Model):
    """One send per problem per climber, with the try count that took it.

    There is no stored kind: every row is a send. A flash is derived from
    ``attempts == 1`` rather than stored, so the same climb can never be both
    a flash and a send and there is no separate "attempt" row to filter out of
    the counts. The row is upserted on repeat logging, so the logbook always
    has one current entry per problem.
    """

    problem = models.ForeignKey(
        SprayProblem, on_delete=models.CASCADE, related_name="ascents")
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE,
        related_name="spray_ascents")
    attempts = models.PositiveSmallIntegerField(default=1)
    logged_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["problem", "user"], name="one_spray_ascent_per_user"),
        ]
        ordering = ["-logged_at"]

    def __str__(self):
        return f"{self.user} {self.problem}"

    @property
    def is_flash(self):
        """A first-try send. The only kind distinction the model keeps."""
        return self.attempts == 1


class SprayRating(models.Model):
    problem = models.ForeignKey(
        SprayProblem, on_delete=models.CASCADE, related_name="ratings")
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE,
        related_name="spray_ratings")
    stars = models.PositiveSmallIntegerField()
    submitted_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["problem", "user"], name="one_spray_rating_per_user"),
        ]

    def __str__(self):
        return f"{self.user}: {self.stars} on {self.problem}"


class SprayGradeVote(models.Model):
    problem = models.ForeignKey(
        SprayProblem, on_delete=models.CASCADE, related_name="grade_votes")
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE,
        related_name="spray_grade_votes")
    grade = models.CharField(max_length=5, choices=GRADE_CHOICES)
    submitted_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["problem", "user"], name="one_spray_grade_vote_per_user"),
        ]

    def __str__(self):
        return f"{self.user}: {self.grade} on {self.problem}"
