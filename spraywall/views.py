"""The spray wall page and its JSON API.

The API mirrors the rest of Summit Map: JSON in, JSON out, login required for
writes, 400 with {"error": ...} for anything the client got wrong. Nothing
here touches the circuit leaderboard.
"""

import json

from django.db import transaction
from django.db.models import Exists, OuterRef
from django.http import JsonResponse
from django.shortcuts import get_object_or_404, render
from django.utils.timezone import now
from django.views.decorators.http import require_GET, require_http_methods, require_POST

from climbs.models import GRADE_CHOICES, grade_number

from .models import (
    ROLE_COLOURS,
    ROLES,
    SEND_STYLES,
    SprayAscent,
    SprayGradeVote,
    SprayProblem,
    SprayRating,
)
from .services import (
    board_payload,
    can_edit,
    clean_holds,
    clean_problem_fields,
    default_wall,
    detail_payload,
    grade_vote_counts,
    logbook_payload,
    problem_queryset,
    problem_stats,
    problem_summary,
    publish_error,
    save_problem_holds,
    visible_problems,
    viewer_maps,
)

GRADE_VALUES = [grade for grade, _ in GRADE_CHOICES]
ASCENT_STYLE_VALUES = [style for style, _ in SprayAscent._meta.get_field(
    "style").choices]


def _login_required_json(request):
    if not request.user.is_authenticated:
        return JsonResponse({"error": "Sign in to do that."}, status=403)
    return None


def _json_body(request):
    try:
        data = json.loads(request.body or b"{}")
    except (ValueError, TypeError, json.JSONDecodeError):
        return None, JsonResponse({"error": "Invalid data."}, status=400)
    if not isinstance(data, dict):
        return None, JsonResponse({"error": "Invalid data."}, status=400)
    return data, None


def _int_param(request, name, default, low, high):
    try:
        value = int(request.GET.get(name, default))
    except (TypeError, ValueError):
        return default
    return max(low, min(high, value))


def _grade_param(request, name, default):
    """Accept both 4 and V4 (the client sends the V-scale option value)."""
    raw = request.GET.get(name)
    if raw in (None, ""):
        return default
    text = str(raw).strip().lower()
    if text.startswith("v"):
        text = text[1:]
    try:
        value = int(text)
    except (TypeError, ValueError):
        return default
    return max(0, min(10, value))


def spray_view(request):
    wall = default_wall()
    initial_problem_id = request.GET.get("problem", "")
    # The selected problem drives the page title and Open Graph tags so a
    # shared link previews as the problem, not the generic board.
    share_problem = None
    try:
        problem_id = int(initial_problem_id)
    except (TypeError, ValueError):
        problem_id = 0
    if problem_id:
        share_problem = (
            visible_problems(request.user)
            .filter(pk=problem_id, status="published")
            .select_related("setter")
            .first())
    return render(request, "spraywall/board.html", {
        "wall": wall,
        "initial_problem_id": initial_problem_id,
        "share_problem": share_problem,
        "share_url": request.build_absolute_uri() if share_problem else "",
        "grade_choices": GRADE_VALUES,
        "roles": ROLES,
        "role_colours": ROLE_COLOURS,
        "is_staff": request.user.is_staff,
    })


@require_GET
def board_api(request):
    wall = default_wall()
    if wall is None:
        return JsonResponse({
            "wall": None, "roles": ROLES, "holds": [], "problems": []})
    payload = board_payload(wall)
    qs = (problem_queryset(request.user)
          .filter(wall=wall)
          .exclude(status="retired")
          .order_by("-ascent_total", "-star_avg", "-published_at")[:24])
    maps = viewer_maps(request.user, [problem.id for problem in qs])
    payload["problems"] = [
        problem_summary(problem, request.user, maps) for problem in qs]
    return JsonResponse(payload)


@require_http_methods(["GET", "POST"])
def problems_api(request):
    # The contract puts create on this same collection URL. Keep the
    # explicit /create/ route as an alias for older clients.
    if request.method == "POST":
        return problem_create_api(request)
    qs = (problem_queryset(request.user)
          .exclude(status="retired"))

    grade_min = _grade_param(request, "grade_min", 0)
    grade_max = _grade_param(request, "grade_max", 10)
    if grade_min > grade_max:
        grade_min, grade_max = grade_max, grade_min
    qs = qs.filter(grade_number__gte=grade_min,
                   grade_number__lte=grade_max)

    status = request.GET.get("status", "all")
    if status == "drafts":
        if not request.user.is_authenticated:
            qs = qs.none()
        elif request.user.is_staff:
            qs = qs.filter(status="draft")
        else:
            qs = qs.filter(status="draft", setter=request.user)
    elif status in ("sent", "unsent") and request.user.is_authenticated:
        sent = Exists(SprayAscent.objects.filter(
            problem=OuterRef("pk"), user=request.user,
            style__in=SEND_STYLES))
        qs = qs.annotate(viewer_sent=sent)
        qs = qs.filter(viewer_sent=(status == "sent"))
    elif status == "retired":
        if not (request.user.is_authenticated and request.user.is_staff):
            qs = qs.none()
        else:
            qs = qs.filter(status="retired")
    else:
        qs = qs.filter(status="published")

    try:
        stars = float(request.GET.get("stars", 0) or 0)
    except (TypeError, ValueError):
        stars = 0
    if stars > 0:
        qs = qs.filter(star_avg__gte=stars)

    query = (request.GET.get("q") or "").strip()
    if query:
        from django.db.models import Q
        qs = qs.filter(
            Q(name__icontains=query) | Q(setter__username__icontains=query))

    sort = request.GET.get("sort", "popular")
    if sort == "newest":
        qs = qs.order_by("-published_at", "-id")
    elif sort == "hardest":
        qs = qs.order_by("-grade_number", "-published_at")
    elif sort == "easiest":
        qs = qs.order_by("grade_number", "-published_at")
    elif sort == "rating":
        qs = qs.order_by("-star_avg", "-star_count", "-published_at")
    else:
        qs = qs.order_by("-ascent_total", "-star_avg", "-published_at")

    total = qs.count()
    limit = _int_param(request, "limit", 40, 1, 100)
    offset = _int_param(request, "offset", 0, 0, 100000)
    rows = list(qs[offset:offset + limit])
    maps = viewer_maps(request.user, [row.id for row in rows])
    return JsonResponse({
        "problems": [problem_summary(row, request.user, maps) for row in rows],
        "total": total,
        "offset": offset,
        "limit": limit,
        "has_more": offset + len(rows) < total,
        "sort": sort,
    })


@require_GET
def problem_detail_api(request, problem_id):
    problem = get_object_or_404(
        problem_queryset(request.user), pk=problem_id)
    return JsonResponse(detail_payload(problem, request.user))


@require_POST
def problem_create_api(request):
    denied = _login_required_json(request)
    if denied:
        return denied
    wall = default_wall()
    if wall is None:
        return JsonResponse(
            {"error": "No spray wall has been imported yet."}, status=400)
    data, error = _json_body(request)
    if error:
        return error
    values, error = clean_problem_fields(data)
    if error:
        return JsonResponse({"error": error}, status=400)
    resolved, error = clean_holds(wall, data.get("holds"))
    if error:
        return JsonResponse({"error": error}, status=400)
    status = values.get("status", "draft")
    if status == "published":
        error = publish_error(resolved)
        if error:
            return JsonResponse({"error": error}, status=400)
    with transaction.atomic():
        problem = SprayProblem(
            wall=wall,
            setter=request.user,
            name=values["name"],
            grade=values["grade"],
            description=values.get("description", ""),
            status=status,
            published_at=now() if status == "published" else None,
        )
        problem.save()
        save_problem_holds(problem, resolved)
    return JsonResponse(detail_payload(problem, request.user), status=201)


@require_POST
def problem_update_api(request, problem_id):
    denied = _login_required_json(request)
    if denied:
        return denied
    problem = get_object_or_404(
        visible_problems(request.user), pk=problem_id)
    if not can_edit(request.user, problem):
        return JsonResponse(
            {"error": "Only the setter can edit this problem."}, status=403)
    data, error = _json_body(request)
    if error:
        return error
    values, error = clean_problem_fields(data, problem)
    if error:
        return JsonResponse({"error": error}, status=400)
    if "holds" in data:
        resolved, error = clean_holds(problem.wall, data["holds"])
        if error:
            return JsonResponse({"error": error}, status=400)
    else:
        resolved = [(ph.hold, ph.role)
                    for ph in problem.problem_holds.select_related("hold")]
    final_status = values.get("status", problem.status)
    if final_status == "published":
        error = publish_error(resolved)
        if error:
            return JsonResponse({"error": error}, status=400)
    with transaction.atomic():
        for field, value in values.items():
            setattr(problem, field, value)
        if final_status == "published" and problem.published_at is None:
            problem.published_at = now()
        problem.save()
        if "holds" in data:
            save_problem_holds(problem, resolved)
    return JsonResponse(detail_payload(problem, request.user))


@require_POST
def problem_retire_api(request, problem_id):
    denied = _login_required_json(request)
    if denied:
        return denied
    problem = get_object_or_404(
        visible_problems(request.user), pk=problem_id)
    if not (request.user.is_staff or problem.setter_id == request.user.id):
        return JsonResponse(
            {"error": "Only the setter can retire this problem."}, status=403)
    problem.status = "retired"
    problem.save(update_fields=["status", "updated_at"])
    return JsonResponse({"id": problem.id, "status": problem.status})


@require_http_methods(["POST", "DELETE"])
def problem_log_api(request, problem_id):
    denied = _login_required_json(request)
    if denied:
        return denied
    problem = get_object_or_404(
        visible_problems(request.user), pk=problem_id)
    if problem.status != "published" and not request.user.is_staff:
        return JsonResponse(
            {"error": "Publish the problem before logging it."}, status=400)
    if request.method == "DELETE":
        SprayAscent.objects.filter(
            problem=problem, user=request.user).delete()
        return JsonResponse({
            "my_ascent": None, "stats": problem_stats(problem)})
    data, error = _json_body(request)
    if error:
        return error
    style = data.get("style", "attempt")
    if style not in ASCENT_STYLE_VALUES:
        return JsonResponse(
            {"error": "Style must be attempt, send, flash or repeat."},
            status=400)
    try:
        attempts = int(data.get("attempts", 1))
    except (TypeError, ValueError):
        return JsonResponse({"error": "Attempts must be a number."}, status=400)
    if attempts < 1 or attempts > 99:
        return JsonResponse(
            {"error": "Attempts must be between 1 and 99."}, status=400)
    ascent, _ = SprayAscent.objects.update_or_create(
        problem=problem, user=request.user,
        defaults={"style": style, "attempts": attempts})
    return JsonResponse({
        "my_ascent": {"style": ascent.style, "attempts": ascent.attempts},
        "stats": problem_stats(problem),
    })


@require_http_methods(["POST", "DELETE"])
def problem_rate_api(request, problem_id):
    denied = _login_required_json(request)
    if denied:
        return denied
    problem = get_object_or_404(
        visible_problems(request.user), pk=problem_id)
    if request.method == "DELETE":
        SprayRating.objects.filter(
            problem=problem, user=request.user).delete()
        return JsonResponse(problem_stats(problem) | {"my_rating": None})
    data, error = _json_body(request)
    if error:
        return error
    try:
        stars = int(data.get("stars", 0))
    except (TypeError, ValueError):
        return JsonResponse({"error": "Stars must be a number."}, status=400)
    if stars == 0:
        SprayRating.objects.filter(
            problem=problem, user=request.user).delete()
        return JsonResponse(problem_stats(problem) | {"my_rating": None})
    if not 1 <= stars <= 5:
        return JsonResponse(
            {"error": "Stars must be between 1 and 5."}, status=400)
    SprayRating.objects.update_or_create(
        problem=problem, user=request.user, defaults={"stars": stars})
    return JsonResponse(problem_stats(problem) | {"my_rating": stars})


@require_http_methods(["POST", "DELETE"])
def problem_grade_api(request, problem_id):
    denied = _login_required_json(request)
    if denied:
        return denied
    problem = get_object_or_404(
        visible_problems(request.user), pk=problem_id)
    if request.method == "DELETE":
        SprayGradeVote.objects.filter(
            problem=problem, user=request.user).delete()
        return JsonResponse({
            "my_grade": None, "grade_votes": grade_vote_counts(problem)})
    data, error = _json_body(request)
    if error:
        return error
    grade = (data.get("grade") or "").strip()
    if grade == "":
        SprayGradeVote.objects.filter(
            problem=problem, user=request.user).delete()
        return JsonResponse({
            "my_grade": None, "grade_votes": grade_vote_counts(problem)})
    if grade not in GRADE_VALUES:
        return JsonResponse(
            {"error": f"Grade must be one of {', '.join(GRADE_VALUES)}."},
            status=400)
    SprayGradeVote.objects.update_or_create(
        problem=problem, user=request.user, defaults={"grade": grade})
    return JsonResponse({
        "my_grade": grade, "grade_votes": grade_vote_counts(problem)})


@require_GET
def logbook_api(request):
    denied = _login_required_json(request)
    if denied:
        return denied
    return JsonResponse(logbook_payload(request.user))
