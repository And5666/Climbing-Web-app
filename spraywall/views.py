"""The spray wall page and its JSON API.

The API mirrors the rest of Summit Map: JSON in, JSON out, login required for
writes, 400 with {"error": ...} for anything the client got wrong. Nothing
here touches the circuit leaderboard.
"""

import json

from django.contrib import messages
from django.contrib.auth.decorators import user_passes_test
from django.core.files.base import ContentFile
from django.db import transaction
from django.db.models import Count, Exists, OuterRef, Q
from django.http import JsonResponse
from django.shortcuts import get_object_or_404, redirect, render
from django.urls import reverse
from django.utils.text import slugify
from django.utils.timezone import now
from django.views.decorators.http import require_GET, require_http_methods, require_POST

from climbs.models import GRADE_CHOICES, grade_number

from .models import (
    ROLE_COLOURS,
    ROLES,
    STYLE_CHOICES,
    Hold,
    SprayAscent,
    SprayGradeVote,
    SprayProblem,
    SprayRating,
    SprayWall,
)
from .services import (
    board_payload,
    can_edit,
    clean_holds,
    clean_problem_fields,
    default_wall,
    detail_payload,
    grade_vote_counts,
    leaderboard_payload,
    logbook_payload,
    problem_queryset,
    problem_stats,
    problem_summary,
    publish_error,
    resolve_wall,
    save_problem_holds,
    visible_problems,
    visible_walls,
    viewer_maps,
    wall_cards,
)

GRADE_VALUES = [grade for grade, _ in GRADE_CHOICES]
# Legacy rows and clients exist with counts above five (the live data has
# sends with 2–10 tries), so the API keeps accepting 1–99 and only derives
# "flash" at exactly one try. The UI stepper stops at 5 and shows 5+.
MIN_ATTEMPTS = 1
MAX_ATTEMPTS = 99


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
    walls = list(visible_walls(request.user))
    wall = resolve_wall(request.user, request.GET.get("wall"))
    initial_problem_id = request.GET.get("problem", "")
    # The selected problem drives the board, page title and Open Graph tags
    # so a shared link previews as the problem on the right board.
    share_problem = None
    problem = None
    try:
        problem_id = int(initial_problem_id)
    except (TypeError, ValueError):
        problem_id = 0
    if problem_id:
        problem = (visible_problems(request.user)
                   .filter(pk=problem_id)
                   .select_related("setter", "wall")
                   .first())
        if problem is not None:
            wall = problem.wall
            if (problem.status == "published" and
                    problem.wall.status in ("current", "archived")):
                share_problem = problem
    share_url = ""
    if share_problem is not None:
        share_url = request.build_absolute_uri(
            reverse("spraywall:spray") +
            f"?wall={share_problem.wall.slug}&problem={share_problem.id}")
    return render(request, "spraywall/board.html", {
        "wall": wall,
        "walls": walls,
        "wall_slug": wall.slug if wall else "",
        "initial_problem_id": initial_problem_id,
        "share_problem": share_problem,
        "share_url": share_url,
        "og_title": (
            f"{share_problem.name} ({share_problem.grade}) · Spray wall"
            if share_problem else None),
        "og_description": (
            f"A {share_problem.grade} problem set by "
            f"{share_problem.setter.username}."
            if share_problem else None),
        "og_url": share_url or None,
        "grade_choices": GRADE_VALUES,
        "roles": ROLES,
        "role_colours": ROLE_COLOURS,
        "style_choices": STYLE_CHOICES,
        "is_staff": request.user.is_staff,
    })


@require_GET
def board_api(request):
    walls = list(
        visible_walls(request.user).annotate(
            problem_total=Count("problems", distinct=True),
            hold_total=Count(
                "holds", filter=Q(holds__retired_at__isnull=True),
                distinct=True)))
    wall = resolve_wall(request.user, request.GET.get("wall"))
    if wall is None:
        return JsonResponse({
            "wall": None, "walls": [], "roles": ROLES,
            "holds": [], "problems": []})
    payload = board_payload(wall)
    payload["walls"] = wall_cards(walls)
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
    wall = resolve_wall(request.user, request.GET.get("wall"))
    if wall is None:
        return JsonResponse({
            "problems": [], "total": 0, "offset": 0, "limit": 0,
            "has_more": False, "sort": request.GET.get("sort", "popular")})
    qs = (problem_queryset(request.user)
          .filter(wall=wall)
          .exclude(status="retired"))

    styles = request.GET.get("styles") or request.GET.get("style") or ""
    style_keys = [key.strip() for key in styles.split(",") if key.strip()]
    if style_keys:
        style_q = Q()
        for key in style_keys:
            style_q |= Q(styles__contains=key) | Q(style=key)
        qs = qs.filter(style_q)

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
        # Every ascent row is a send now, whatever its try count.
        sent = Exists(SprayAscent.objects.filter(
            problem=OuterRef("pk"), user=request.user))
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
    if wall.status != "current":
        return JsonResponse(
            {"error": "No current spray board. Ask an admin to publish one."},
            status=400)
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
            style=values.get("style", ""),
            styles=values.get("styles", ""),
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
    if not request.user.is_staff and (
            problem.setter_id != request.user.id or
            problem.wall.status != "current"):
        return JsonResponse(
            {"error": "Only the setter can retire a problem on the current board."},
            status=403)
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
    # The stored kind is gone. Old clients send {"style": "flash"} — say so
    # plainly instead of silently ignoring the field and logging a send.
    if "style" in data:
        return JsonResponse({
            "error": "This log no longer takes a style. Send attempts "
                     "(1 means a flash); every log is a send."},
            status=400)
    try:
        attempts = int(data.get("attempts", 1))
    except (TypeError, ValueError):
        return JsonResponse({"error": "Tries must be a number."}, status=400)
    if attempts < MIN_ATTEMPTS or attempts > MAX_ATTEMPTS:
        return JsonResponse(
            {"error": f"Tries must be between {MIN_ATTEMPTS} and "
                      f"{MAX_ATTEMPTS}."},
            status=400)
    ascent, _ = SprayAscent.objects.update_or_create(
        problem=problem, user=request.user,
        defaults={"attempts": attempts})
    return JsonResponse({
        "my_ascent": {
            "attempts": ascent.attempts,
            "is_flash": ascent.is_flash,
        },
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
def leaderboard_api(request):
    wall = resolve_wall(request.user, request.GET.get("wall"))
    if wall is None:
        return JsonResponse({
            "wall": None, "walls": [], "rows": [], "total_climbers": 0})
    payload = leaderboard_payload(wall)
    walls = list(
        visible_walls(request.user).annotate(
            problem_total=Count("problems", distinct=True),
            hold_total=Count(
                "holds", filter=Q(holds__retired_at__isnull=True),
                distinct=True)))
    payload["walls"] = wall_cards(walls)
    return JsonResponse(payload)


@require_GET
def logbook_api(request):
    denied = _login_required_json(request)
    if denied:
        return denied
    return JsonResponse(logbook_payload(request.user))


# ---------------------------------------------------------------------------
# staff board management
# ---------------------------------------------------------------------------

def _staff_check(user):
    return user.is_active and user.is_staff


def _unique_wall_slug(name):
    base = slugify(name) or "spray-wall"
    base = base[:50]
    slug = base
    index = 2
    while SprayWall.objects.filter(slug=slug).exists():
        suffix = f"-{index}"
        slug = base[:60 - len(suffix)] + suffix
        index += 1
    return slug


@user_passes_test(_staff_check)
def spray_admin_view(request):
    walls = SprayWall.objects.annotate(
        problem_total=Count("problems", distinct=True),
        hold_total=Count(
            "holds", filter=Q(holds__retired_at__isnull=True), distinct=True),
    ).order_by("-created_at")
    return render(request, "spraywall/admin.html", {
        "walls": walls,
        "wall_status_choices": SprayWall._meta.get_field(
            "status").choices,
    })


@user_passes_test(_staff_check)
@require_POST
def spray_admin_upload(request):
    name = (request.POST.get("name") or "").strip()
    status = request.POST.get("status") or "draft"
    upload = request.FILES.get("svg")
    if len(name) < 2 or len(name) > 100:
        messages.error(request, "Board name must be 2–100 characters.")
        return redirect("spraywall:admin")
    if status not in ("draft", "current"):
        status = "draft"
    if upload is None:
        messages.error(request, "Choose an SVG file.")
        return redirect("spraywall:admin")
    if not upload.name.lower().endswith(".svg"):
        messages.error(request, "The board must be an .svg file.")
        return redirect("spraywall:admin")
    if upload.size > 5 * 1024 * 1024:
        messages.error(request, "SVG is larger than 5 MB.")
        return redirect("spraywall:admin")
    try:
        text = upload.read().decode("utf-8")
    except UnicodeDecodeError:
        messages.error(request, "SVG must be UTF-8 text.")
        return redirect("spraywall:admin")
    from .svg_import import SvgImportError, parse_svg
    try:
        data = parse_svg(text)
    except SvgImportError as error:
        messages.error(request, str(error))
        return redirect("spraywall:admin")
    try:
        with transaction.atomic():
            if status == "current":
                SprayWall.objects.filter(status="current").update(
                    status="archived")
            wall = SprayWall.objects.create(
                name=name,
                slug=_unique_wall_slug(name),
                width=data["width"],
                height=data["height"],
                status=status,
                is_visible=True,
            )
            wall.svg.save(upload.name, ContentFile(text.encode("utf-8")),
                          save=True)
            Hold.objects.bulk_create([
                Hold(wall=wall, key=row["key"], cx=row["cx"],
                     cy=row["cy"], r=row["r"], fill=row["fill"])
                for row in data["holds"]
            ])
    except Exception as error:
        messages.error(request, f"Could not save board: {error}")
        return redirect("spraywall:admin")
    messages.success(
        request,
        f"Uploaded {wall.name} with {len(data['holds'])} holds"
        + (" and made it current." if status == "current" else " as a draft."))
    return redirect("spraywall:admin")


@user_passes_test(_staff_check)
@require_POST
def spray_admin_status(request, wall_id):
    wall = get_object_or_404(SprayWall, pk=wall_id)
    action = request.POST.get("action") or ""
    if action == "current":
        with transaction.atomic():
            SprayWall.objects.exclude(pk=wall.pk).filter(
                status="current").update(status="archived")
            wall.status = "current"
            wall.save(update_fields=["status"])
        messages.success(request, f"{wall.name} is now the current board.")
    elif action == "draft":
        if wall.status == "current":
            messages.error(
                request,
                "Make another board current before moving this one to draft.")
        else:
            wall.status = "draft"
            wall.save(update_fields=["status"])
            messages.success(request, f"{wall.name} is now a draft.")
    elif action == "archived":
        if wall.status == "current":
            messages.error(request, "Make another board current first.")
        else:
            wall.status = "archived"
            wall.save(update_fields=["status"])
            messages.success(request, f"{wall.name} is archived.")
    else:
        messages.error(request, "Unknown board action.")
    return redirect("spraywall:admin")
