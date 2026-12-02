"""Serialisation, visibility and validation for the spray wall API."""

from django.db.models import Avg, Count, IntegerField, OuterRef, Q, Subquery, Sum
from django.db.models.functions import Coalesce

from climbs.models import GRADE_CHOICES, grade_number

from .models import (
    Hold,
    MAX_HOLDS,
    MAX_NAME,
    ProblemHold,
    ROLE_KEYS,
    ROLES,
    SEND_STYLES,
    SprayAscent,
    SprayGradeVote,
    SprayProblem,
    SprayRating,
)

GRADE_VALUES = [grade for grade, _ in GRADE_CHOICES]


def visible_problems(user):
    """Published problems for everyone, drafts and retired ones only for
    their setter, every state for staff."""
    qs = SprayProblem.objects.select_related("setter", "wall")
    if not user.is_authenticated:
        return qs.filter(status="published")
    if user.is_staff:
        return qs
    return qs.filter(Q(status="published") | Q(setter=user))


def default_wall():
    from .models import SprayWall

    return SprayWall.objects.filter(is_visible=True).order_by("id").first()


def problem_queryset(user):
    """The list endpoint's base queryset with the counts it needs.

    The attempt total is a subquery, not another join: with ratings and
    holds also joined a plain Sum would multiply attempts by both."""
    attempt_total = (
        SprayAscent.objects
        .filter(problem=OuterRef("pk"), style="attempt")
        .values("problem")
        .annotate(total=Sum("attempts"))
        .values("total")[:1])
    return visible_problems(user).annotate(
        ascent_total=Count(
            "ascents", filter=Q(ascents__style__in=SEND_STYLES), distinct=True),
        send_total=Count(
            "ascents", filter=Q(ascents__style="send"), distinct=True),
        flash_total=Count(
            "ascents", filter=Q(ascents__style="flash"), distinct=True),
        repeat_total=Count(
            "ascents", filter=Q(ascents__style="repeat"), distinct=True),
        attempt_total=Coalesce(
            Subquery(attempt_total, output_field=IntegerField()), 0),
        star_avg=Avg("ratings__stars"),
        star_count=Count("ratings", distinct=True),
        hold_total=Count("problem_holds", distinct=True),
    )


def viewer_maps(user, problem_ids):
    """Bulk lookups of the viewer's ascent, rating and grade vote so the
    list serializer never runs a query per row."""
    maps = {"ascent": {}, "rating": {}, "grade": {}}
    if not user.is_authenticated or not problem_ids:
        return maps
    for ascent in SprayAscent.objects.filter(
            user=user, problem_id__in=problem_ids):
        maps["ascent"][ascent.problem_id] = {
            "style": ascent.style, "attempts": ascent.attempts}
    for rating in SprayRating.objects.filter(
            user=user, problem_id__in=problem_ids):
        maps["rating"][rating.problem_id] = rating.stars
    for vote in SprayGradeVote.objects.filter(
            user=user, problem_id__in=problem_ids):
        maps["grade"][vote.problem_id] = vote.grade
    return maps


def can_edit(user, problem):
    if not user.is_authenticated or problem.status == "retired":
        return False
    return user.is_staff or problem.setter_id == user.id


def _avatar_url(user):
    if not user or not getattr(user, "avatar", None):
        return None
    try:
        return user.avatar.url
    except (ValueError, AttributeError):
        return None


def problem_summary(problem, user, maps=None):
    maps = maps or {"ascent": {}, "rating": {}, "grade": {}}
    stars = getattr(problem, "star_avg", None)
    return {
        "id": problem.id,
        "name": problem.name,
        "grade": problem.grade,
        "setter": problem.setter.username if problem.setter_id else "",
        "setter_avatar": _avatar_url(problem.setter),
        "status": problem.status,
        "description": problem.description,
        "stars": round(float(stars), 1) if stars is not None else None,
        "star_count": getattr(problem, "star_count", 0) or 0,
        "ascent_count": getattr(problem, "ascent_total", 0) or 0,
        "send_count": getattr(problem, "send_total", 0) or 0,
        "flash_count": getattr(problem, "flash_total", 0) or 0,
        "repeat_count": getattr(problem, "repeat_total", 0) or 0,
        "attempt_count": getattr(problem, "attempt_total", 0) or 0,
        "hold_count": getattr(problem, "hold_total", 0) or 0,
        "my_ascent": maps["ascent"].get(problem.id),
        "my_rating": maps["rating"].get(problem.id),
        "my_grade": maps["grade"].get(problem.id),
        "can_edit": can_edit(user, problem),
        "created_at": problem.created_at.isoformat(),
        "published_at": (
            problem.published_at.isoformat() if problem.published_at else None),
    }


def problem_holds(problem):
    return [
        {"id": ph.hold.key, "key": ph.hold.key, "role": ph.role}
        for ph in problem.problem_holds.select_related("hold").all()
    ]


def grade_vote_counts(problem):
    rows = (problem.grade_votes.values("grade")
            .annotate(count=Count("id")))
    rows = sorted(rows, key=lambda row: grade_number(row["grade"]) or 0)
    return [{"grade": row["grade"], "count": row["count"]} for row in rows]


def recent_ascents(problem, limit=12):
    rows = (problem.ascents.select_related("user")
            .order_by("-logged_at")[:limit])
    return [
        {
            "user": row.user.username,
            "style": row.style,
            "attempts": row.attempts,
            "when": row.logged_at.isoformat(),
        }
        for row in rows
    ]


def detail_payload(problem, user, maps=None):
    data = problem_summary(problem, user, maps) if maps else problem_summary(
        problem, user, viewer_maps(user, [problem.id]))
    data.update({
        "description": problem.description,
        "holds": problem_holds(problem),
        "grade_votes": grade_vote_counts(problem),
        "recent_ascents": recent_ascents(problem),
    })
    return data


def board_payload(wall):
    """Everything the board page needs on first paint (the SVG itself is
    fetched as a cacheable static file)."""
    from django.templatetags.static import static

    holds = [
        {
            "id": hold.key,
            "key": hold.key,
            "cx": round(hold.cx, 2),
            "cy": round(hold.cy, 2),
            "r": round(hold.r, 2),
            "fill": hold.fill,
        }
        for hold in wall.active_holds.all()
    ]
    return {
        "wall": {
            "id": wall.id,
            "name": wall.name,
            "width": wall.width,
            "height": wall.height,
            "svg_url": static(wall.svg_name),
            "hold_count": len(holds),
        },
        "roles": ROLES,
        "holds": holds,
    }


def problem_stats(problem):
    stats = problem.ascents.aggregate(
        sends=Count("id", filter=Q(style__in=SEND_STYLES)),
        send_count=Count("id", filter=Q(style="send")),
        flashes=Count("id", filter=Q(style="flash")),
        attempts=Sum("attempts", filter=Q(style="attempt"), default=0),
        total=Count("id"),
    )
    ratings = problem.ratings.aggregate(
        avg=Avg("stars"), count=Count("id"))
    return {
        "ascent_count": stats["sends"] or 0,
        "send_count": stats["send_count"] or 0,
        "flash_count": stats["flashes"] or 0,
        "attempt_count": stats["attempts"] or 0,
        "stars": round(float(ratings["avg"]), 1) if ratings["avg"] else None,
        "star_count": ratings["count"] or 0,
        "logged_count": stats["total"] or 0,
    }


def clean_problem_fields(data, problem=None):
    """Validate the simple text fields. Returns (values, error)."""
    values = {}
    if problem is None or "name" in data:
        name = (data.get("name") or "").strip()
        if len(name) < 2 or len(name) > MAX_NAME:
            return None, f"Name must be between 2 and {MAX_NAME} characters."
        values["name"] = name
    if "grade" in data:
        grade = data.get("grade")
        if grade not in GRADE_VALUES:
            return None, f"Grade must be one of {', '.join(GRADE_VALUES)}."
        values["grade"] = grade
    if problem is None and "grade" not in data:
        return None, "A grade is required."
    if "description" in data:
        description = (data.get("description") or "").strip()
        if len(description) > 2000:
            return None, "Description must be 2000 characters or fewer."
        values["description"] = description
    if "status" in data and data["status"] not in ("draft", "published"):
        return None, "Status must be draft or published."
    if "status" in data:
        values["status"] = data["status"]
    return values, None


def clean_holds(wall, raw):
    """Resolve the posted holds against this wall. Accepts id/key for the
    SVG key. Returns ([(Hold, role)], error)."""
    if raw is None:
        return None, "Holds are required."
    if not isinstance(raw, list):
        return None, "Holds must be a list."
    if len(raw) > MAX_HOLDS:
        return None, f"A problem can use at most {MAX_HOLDS} holds."
    seen = set()
    resolved = []
    for item in raw:
        if not isinstance(item, dict):
            return None, "Each hold must be an object."
        try:
            key = int(item.get("id", item.get("key")))
        except (TypeError, ValueError):
            return None, "Each hold needs a numeric id."
        role = item.get("role")
        if role not in ROLE_KEYS:
            return None, f"Hold role must be one of {', '.join(ROLE_KEYS)}."
        if key in seen:
            return None, "A hold can only appear once in a problem."
        seen.add(key)
        hold = Hold.objects.filter(
            wall=wall, key=key, retired_at__isnull=True).first()
        if hold is None:
            return None, f"Unknown or retired hold {key}."
        resolved.append((hold, role))
    return resolved, None


def publish_error(resolved):
    """The start/finish rules. Drafts can be shapeless; published problems
    must read as a climb."""
    if len(resolved) < 2:
        return "A published problem needs at least a start and a finish."
    starts = sum(1 for _, role in resolved if role == "start")
    finishes = sum(1 for _, role in resolved if role == "finish")
    if starts < 1 or starts > 2:
        return "A published problem needs one or two start holds."
    if finishes < 1 or finishes > 2:
        return "A published problem needs one or two finish holds."
    return None


def save_problem_holds(problem, resolved):
    problem.problem_holds.all().delete()
    ProblemHold.objects.bulk_create([
        ProblemHold(problem=problem, hold=hold, role=role)
        for hold, role in resolved
    ])


def logbook_payload(user):
    ascents = (SprayAscent.objects.filter(user=user)
               .select_related("problem").order_by("-logged_at"))
    totals = ascents.aggregate(
        sends=Count("id", filter=Q(style__in=SEND_STYLES)),
        flashes=Count("id", filter=Q(style="flash")),
        attempts=Sum("attempts", filter=Q(style="attempt"), default=0),
        logged=Count("id"),
    )
    sent = [row for row in ascents if row.style in SEND_STYLES]
    highest = None
    highest_number = -1
    for row in sent:
        number = row.problem.grade_number
        if number > highest_number:
            highest_number, highest = number, row.problem.grade
    recent = [
        {
            "problem_id": row.problem_id,
            "name": row.problem.name,
            "grade": row.problem.grade,
            "style": row.style,
            "attempts": row.attempts,
            "when": row.logged_at.isoformat(),
        }
        for row in ascents[:20]
    ]
    return {
        "totals": {
            "problems": len({row.problem_id for row in sent}),
            "sends": totals["sends"] or 0,
            "flashes": totals["flashes"] or 0,
            "attempts": totals["attempts"] or 0,
            "logged": totals["logged"] or 0,
            "highest_grade": highest,
        },
        "recent": recent,
    }
