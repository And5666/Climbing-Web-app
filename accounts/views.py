from datetime import date, timedelta

from django.contrib import messages
from django.contrib.auth import get_user_model, logout, update_session_auth_hash
from django.contrib.auth.decorators import login_required
from django.contrib.auth.forms import PasswordChangeForm
from django.db.models import Count, Sum
from django.http import Http404, JsonResponse
from django.shortcuts import get_object_or_404, redirect, render
from django.urls import reverse
from django.utils.timezone import now
from django.views.decorators.http import require_POST

from climbs.models import GRADE_CHOICES, WALL_CHOICES, ClimbSet, grade_number

from .card_tiers import next_tier, tier_for_points, tiers_for_points
from .forms import DeleteAccountForm, ProfileForm

STAT_METRICS = (
    ("grade", "Best grade"),
    ("sends", "Sends"),
    ("points", "Points"),
)
STAT_WALLS = [("all", "All walls")] + list(WALL_CHOICES)
STAT_RANGES = (("6", "6 months"), ("12", "12 months"), ("all", "All time"))


def _month_window(end, n):
    """make n month keys going back from end, oldest first"""
    keys = []
    year, month = end.year, end.month
    for _ in range(n):
        keys.append((year, month))
        month -= 1
        if month == 0:
            month, year = 12, year - 1
    return keys[::-1]


def _stats_months(user, metric, wall, months_back):
    """monthly numbers for the stats graph. grade is cumulative, sends
    and points are per month. empty months show as zero"""
    ascents = user.ascents.filter(
        is_voided=False).select_related("climb").order_by("logged_at")
    if wall != "all":
        ascents = ascents.filter(climb__wall=wall)
    ascents = list(ascents)
    today = now().date()
    if not ascents:
        return []
    if months_back is None:
        first = ascents[0].logged_at.date()
        span = ((today.year - first.year) * 12
                + (today.month - first.month) + 1)
        keys = _month_window(today, max(span, 1))
    else:
        keys = _month_window(today, months_back)
    buckets = {key: {"sends": 0, "points": 0, "best": 0} for key in keys}
    for ascent in ascents:
        key = (ascent.logged_at.year, ascent.logged_at.month)
        if key not in buckets:
            continue
        buckets[key]["sends"] += 1
        buckets[key]["points"] += ascent.points or 0
        number = grade_number(ascent.climb.grade) or 0
        buckets[key]["best"] = max(buckets[key]["best"], number)
    months = []
    running = 0
    dense = len(keys) > 12
    for year, month in keys:
        bucket = buckets[(year, month)]
        if metric == "points":
            value, display = bucket["points"], str(bucket["points"])
        elif metric == "sends":
            value, display = bucket["sends"], str(bucket["sends"])
        else:
            # grade graph shows the hardest grade so far, not the month
            running = max(running, bucket["best"])
            value = running
            display = f"V{running}" if running else "—"
        month_date = date(year, month, 1)
        full_label = month_date.strftime("%b %Y")
        # 12 bars fit side by side with short labels. Longer ranges
        # go vertical so the whole chart stays on the card.
        months.append({
            "label": full_label,
            "axis_label": (full_label if dense or len(keys) <= 6
                           else month_date.strftime("%b")),
            "value": value,
            "display": display,
            "sends": bucket["sends"],
        })
    ceiling = max([m["value"] for m in months] + [1])
    for month in months:
        month["pct"] = round(month["value"] / ceiling * 100)
    return months


def _grade_distribution(user, wall):
    """sends grouped by grade, hardest last"""
    ascents = user.ascents.filter(is_voided=False).select_related("climb")
    if wall != "all":
        ascents = ascents.filter(climb__wall=wall)
    counts = {}
    for grade in ascents.values_list("climb__grade", flat=True):
        counts[grade] = counts.get(grade, 0) + 1
    grades = sorted(counts, key=grade_number)
    top = max(counts.values(), default=0)
    return [{"grade": grade, "sends": counts[grade],
             "pct": round(counts[grade] / top * 100) if top else 0}
            for grade in grades]


def _stats_highlights(user, wall):
    """the tiles at the top, flashes, avg tries, hardest flash and
    favourite grade. none if the filter has no sends"""
    ascents = user.ascents.filter(
        is_voided=False).select_related("climb")
    if wall != "all":
        ascents = ascents.filter(climb__wall=wall)
    ascents = list(ascents)
    if not ascents:
        return None
    hardest = max(
        (grade_number(a.climb.grade) or 0
         for a in ascents if a.tries == 1),
        default=0)
    counts = {}
    for ascent in ascents:
        grade = ascent.climb.grade
        counts[grade] = counts.get(grade, 0) + 1
    fav = max(counts,
              key=lambda g: (counts[g], grade_number(g) or 0))
    avg = sum(a.tries for a in ascents) / len(ascents)
    return {
        "flashes": sum(1 for a in ascents if a.tries == 1),
        "avg_tries": f"{avg:.1f}",
        "hardest_flash": f"V{hardest}" if hardest else "—",
        "fav_grade": fav,
    }


WEEKDAY_LABELS = ("Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun")


def _stats_weekdays(user, wall):
    """sends by weekday, monday first"""
    ascents = user.ascents.filter(is_voided=False)
    if wall != "all":
        ascents = ascents.filter(climb__wall=wall)
    counts = [0] * 7
    for logged_at in ascents.values_list("logged_at", flat=True):
        counts[logged_at.weekday()] += 1
    if not any(counts):
        return []
    top = max(counts)
    return [{"label": label, "sends": sends,
             "pct": round(sends / top * 100)}
            for label, sends in zip(WEEKDAY_LABELS, counts)]


def _stats_tries(user, wall):
    """sends split into flash, quick, grind and project buckets"""
    ascents = user.ascents.filter(is_voided=False)
    if wall != "all":
        ascents = ascents.filter(climb__wall=wall)
    labels = ("Flash", "2–3 tries", "4–9 tries", "10+ tries")
    counts = [0, 0, 0, 0]
    for tries in ascents.values_list("tries", flat=True):
        if tries <= 1:
            counts[0] += 1
        elif tries <= 3:
            counts[1] += 1
        elif tries <= 9:
            counts[2] += 1
        else:
            counts[3] += 1
    if not any(counts):
        return []
    top = max(counts)
    return [{"label": label, "sends": sends,
             "pct": round(sends / top * 100)}
            for label, sends in zip(labels, counts)]


def _stats_milestones(user, wall):
    """first send of each grade, easiest first"""
    ascents = user.ascents.filter(
        is_voided=False).select_related("climb").order_by("logged_at")
    if wall != "all":
        ascents = ascents.filter(climb__wall=wall)
    firsts = {}
    for ascent in ascents:
        number = grade_number(ascent.climb.grade)
        if number is None or number in firsts:
            continue
        firsts[number] = ascent
    return [{
        "grade": f"V{number}",
        "tag_class": firsts[number].climb.tag_class,
        "name": (firsts[number].climb.name
                 or firsts[number].climb.colour_name),
        "date": firsts[number].logged_at,
    } for number in sorted(firsts)]


def _wall_ranks(user):
    """rank and points for this user on every wall"""
    ranks = {}
    for wall, _display in WALL_CHOICES:
        climb_set = ClimbSet.active(wall)
        if climb_set is None:
            continue
        # use the same scoring as the board, one query per wall
        from climbs.views import _deal_positions, _leaderboard_rows
        board = _deal_positions(_leaderboard_rows(climb_set))
        # find this user in the dealt rows
        position = next(
            (r["position"] for r in board
             if r["user__username"] == user.username),
            None,
        )
        mine = next(
            (r for r in board if r["user__username"] == user.username), None)
        ranks[wall] = {
            "position": position,
            "of": len(board),
            "points": mine["total_points"] if mine else 0,
        }
    return ranks


def _stats_start(span, today):
    """First day of the selected window, or None for all time."""
    if span == "all":
        return None
    months = int(span)
    year, month = today.year, today.month
    month -= months - 1
    while month <= 0:
        month += 12
        year -= 1
    return date(year, month, 1)


def _month_span(start_month, end_month):
    keys = []
    year, month = start_month.year, start_month.month
    while (year, month) <= (end_month.year, end_month.month):
        keys.append((year, month))
        month += 1
        if month == 13:
            month = 1
            year += 1
    return keys


def _stats_chart(ascents, metric, keys):
    """Cumulative line data for the progress card.

    Sends and points accumulate; the grade line is the hardest grade
    reached so far. Returns everything the template needs to draw one
    small SVG, including axis positions and tooltip values.
    """
    buckets = {key: {"sends": 0, "points": 0, "best": 0} for key in keys}
    for ascent in ascents:
        key = (ascent.logged_at.year, ascent.logged_at.month)
        if key not in buckets:
            continue
        buckets[key]["sends"] += 1
        buckets[key]["points"] += ascent.points or 0
        buckets[key]["best"] = max(
            buckets[key]["best"], grade_number(ascent.climb.grade) or 0)

    running = 0
    running_grade = 0
    rows = []
    for year, month in keys:
        bucket = buckets[(year, month)]
        running += bucket["sends"] if metric == "sends" else (
            bucket["points"] if metric == "points" else 0)
        running_grade = max(running_grade, bucket["best"])
        if metric == "grade":
            value = running_grade
            display = f"V{value}" if value else "—"
        elif metric == "points":
            value = running
            display = str(value)
        else:
            value = running
            display = str(value)
        month_date = date(year, month, 1)
        rows.append({
            "label": month_date.strftime("%b %Y"),
            "short": month_date.strftime("%b"),
            "year": year,
            "month": month,
            "value": value,
            "display": display,
            "sends": bucket["sends"],
            "points": bucket["points"],
        })

    ceiling = max([row["value"] for row in rows] + [1])
    count = len(rows)
    for index, row in enumerate(rows):
        row["x"] = 0 if count == 1 else round(index / (count - 1) * 100, 2)
        row["y"] = round(36 - (row["value"] / ceiling) * 30, 2)
    if rows:
        path = " ".join(
            ("M" if index == 0 else "L") + f"{row['x']},{row['y']}"
            for index, row in enumerate(rows))
        area = path + " L100,38 L0,38 Z"
    else:
        path = ""
        area = ""
    # Don't put a label under every month on a phone. Show at most six,
    # always including the first and last.
    if count <= 5:
        label_indexes = set(range(count))
    else:
        # At most five labels, and never two labels sitting on top of
        # each other at the right edge.
        step = max(1, (count + 4) // 5)
        label_indexes = set(range(0, count, step)) | {count - 1}
        previous = max((index for index in label_indexes
                        if index != count - 1), default=None)
        if previous is not None and count - 1 - previous < step * 0.6:
            label_indexes.discard(previous)
    labels = [
        {"x": row["x"], "text": row["short"] if count <= 12
         else f"{row['short']} {str(row['year'])[-2:]}"}
        for index, row in enumerate(rows) if index in label_indexes
    ]
    return {
        "path": path,
        "area": area,
        "points": rows,
        "labels": labels,
        "max": ceiling,
        "metric_label": {
            "sends": "cumulative sends",
            "points": "cumulative points",
            "grade": "best grade so far",
        }[metric],
    }


def _stats_heatmap(ascents, today):
    """Twelve whole weeks of daily activity, Monday first."""
    end = today + timedelta(days=6 - today.weekday())
    start = end - timedelta(days=83)
    daily = {}
    for ascent in ascents:
        day = ascent.logged_at.date()
        if start <= day <= end:
            daily[day] = daily.get(day, 0) + 1
    top = max(daily.values(), default=0)
    weeks = []
    cursor = start
    while cursor <= end:
        week = []
        for _ in range(7):
            count = daily.get(cursor, 0)
            if count <= 0:
                level = 0
            elif top <= 1:
                level = 2
            else:
                level = min(4, 1 + round((count - 1) / (top - 1) * 3))
            week.append({
                "date": cursor,
                "count": count,
                "level": level,
                "future": cursor > today,
                "label": cursor.strftime("%a %-d %b"),
            })
            cursor += timedelta(days=1)
        weeks.append(week)
    weekly = [sum(day["count"] for day in week) for week in weeks]
    # Current streak: completed weeks plus this week, walking backwards.
    streak = 0
    for total in reversed(weekly):
        if total:
            streak += 1
        else:
            break
    best_week = max(weekly, default=0)
    best_week_index = weekly.index(best_week) if best_week else None
    return {
        "weeks": weeks,
        "total": sum(daily.values()),
        "active_days": len(daily),
        "streak": streak,
        "best_week": best_week,
        "best_week_label": (
            weeks[best_week_index][0]["date"].strftime("%-d %b")
            if best_week_index is not None else ""),
        "start": start,
        "end": end,
    }


def _stats_weekly(ascents):
    """Week-start → sends for streaks and best-week figures."""
    counts = {}
    for ascent in ascents:
        day = ascent.logged_at.date()
        week = day - timedelta(days=day.weekday())
        counts[week] = counts.get(week, 0) + 1
    return counts


def _stats_milestones_for(ascents):
    firsts = {}
    for ascent in ascents:
        number = grade_number(ascent.climb.grade)
        if number is None or number in firsts:
            continue
        firsts[number] = ascent
    return [{
        "grade": f"V{number}",
        "tag_class": firsts[number].climb.tag_class,
        "name": (firsts[number].climb.name
                 or firsts[number].climb.colour_name),
        "date": firsts[number].logged_at,
    } for number in sorted(firsts)]


@login_required
def stats_view(request):
    metric = request.GET.get("metric", "sends")
    if metric not in dict(STAT_METRICS):
        metric = "sends"
    wall = request.GET.get("wall", "all")
    if wall not in dict(STAT_WALLS):
        wall = "all"
    span = request.GET.get("range", "12")
    if span not in ("6", "12", "all"):
        span = "12"

    today = now().date()
    start_date = _stats_start(span, today)
    base = (request.user.ascents.filter(is_voided=False)
            .select_related("climb").order_by("logged_at"))
    if wall != "all":
        base = base.filter(climb__wall=wall)
    wall_ascents = list(base)
    ascents = [
        ascent for ascent in wall_ascents
        if start_date is None or ascent.logged_at.date() >= start_date
    ]

    total_sends = len(ascents)
    total_points = sum(ascent.points or 0 for ascent in ascents)
    grades = [grade_number(ascent.climb.grade) for ascent in ascents]
    grades = [number for number in grades if number is not None]
    best_number = max(grades, default=None)
    best_grade = f"V{best_number}" if best_number is not None else "—"
    flashes = sum(1 for ascent in ascents if ascent.tries == 1)
    flash_rate = round(flashes / total_sends * 100) if total_sends else 0
    avg_tries = round(
        sum(ascent.tries for ascent in ascents) / total_sends, 1
    ) if total_sends else 0
    active_days = len({ascent.logged_at.date() for ascent in ascents})
    distinct_climbs = len({ascent.climb_id for ascent in ascents})
    points_per_send = round(total_points / total_sends) if total_sends else 0

    # Last 30 days vs the 30 before it, for a little forward motion.
    cutoff_30 = today - timedelta(days=30)
    cutoff_60 = today - timedelta(days=60)
    recent_30 = [a for a in wall_ascents if a.logged_at.date() >= cutoff_30]
    previous_30 = [
        a for a in wall_ascents
        if cutoff_60 <= a.logged_at.date() < cutoff_30]
    delta_sends = len(recent_30) - len(previous_30)
    delta_points = (sum(a.points or 0 for a in recent_30)
                    - sum(a.points or 0 for a in previous_30))

    # Grade distribution, including grades with no sends, so the shape
    # of the pyramid is visible rather than just a list of hits.
    grade_counts = {grade: 0 for grade, _label in GRADE_CHOICES}
    for ascent in ascents:
        if ascent.climb.grade in grade_counts:
            grade_counts[ascent.climb.grade] += 1
    top_grade_count = max(grade_counts.values(), default=0)
    distribution = [{
        "grade": grade,
        "sends": count,
        "pct": round(count / top_grade_count * 100) if top_grade_count else 0,
        "is_best": grade == best_grade,
    } for grade, count in grade_counts.items()]

    # Tries buckets. Circuit tries are capped at 5, so 5+ is the last.
    tries_labels = ("Flash", "2–3 tries", "4 tries", "5+ tries")
    tries_counts = [0, 0, 0, 0]
    for ascent in ascents:
        if ascent.tries <= 1:
            tries_counts[0] += 1
        elif ascent.tries <= 3:
            tries_counts[1] += 1
        elif ascent.tries == 4:
            tries_counts[2] += 1
        else:
            tries_counts[3] += 1
    tries_top = max(tries_counts, default=0)
    tries_rows = [{
        "label": label,
        "sends": count,
        "pct": round(count / tries_top * 100) if tries_top else 0,
    } for label, count in zip(tries_labels, tries_counts)]

    weekday_counts = [0] * 7
    for ascent in ascents:
        weekday_counts[ascent.logged_at.weekday()] += 1
    weekday_top = max(weekday_counts, default=0)
    weekday_rows = [{
        "label": label,
        "sends": count,
        "pct": round(count / weekday_top * 100) if weekday_top else 0,
    } for label, count in zip(
        ("Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"),
        weekday_counts)]

    # Monthly cumulative chart.
    chart_keys = []
    if ascents:
        first_date = ascents[0].logged_at.date()
        first_month = date(first_date.year, first_date.month, 1)
        if span == "all":
            chart_keys = _month_span(
                first_month, date(today.year, today.month, 1))
        else:
            chart_keys = _month_span(
                _stats_start(span, today), date(today.year, today.month, 1))
    chart = _stats_chart(ascents, metric, chart_keys) if chart_keys else {
        "path": "", "area": "", "points": [], "labels": [], "max": 1,
        "metric_label": ""}

    # Weekly rhythm for the highlights and heatmap.
    weekly = _stats_weekly(ascents)
    current_week = today - timedelta(days=today.weekday())
    streak = 0
    cursor = current_week
    while weekly.get(cursor, 0):
        streak += 1
        cursor -= timedelta(days=7)
    best_week = max(weekly.items(), key=lambda item: item[1],
                    default=(None, 0))
    favourite = None
    if grade_counts:
        favourite = max(
            grade_counts,
            key=lambda grade: (grade_counts[grade], grade_number(grade) or 0))
        if not grade_counts[favourite]:
            favourite = None

    # Hardest flash.
    top_flash = max(
        (grade_number(a.climb.grade) or 0
         for a in ascents if a.tries == 1),
        default=0)

    highlights = [{
        "value": flashes,
        "label": "flashes",
    }, {
        "value": f"{flash_rate}%",
        "label": "flash rate",
    }, {
        "value": avg_tries,
        "label": "avg tries",
    }, {
        "value": f"V{top_flash}" if top_flash else "—",
        "label": "top flash",
    }, {
        "value": favourite or "—",
        "label": "favourite grade",
    }, {
        "value": best_week[1],
        "label": "best week",
    }, {
        "value": streak,
        "label": "week streak",
    }, {
        "value": active_days,
        "label": "active days",
    }]

    # Board split, only when looking at both walls.
    board_split = []
    if wall == "all" and wall_ascents:
        for code, display in WALL_CHOICES:
            rows = [a for a in wall_ascents if a.climb.wall == code]
            board_split.append({
                "label": display,
                "sends": len(rows),
                "points": sum(a.points or 0 for a in rows),
            })

    ranks = _wall_ranks(request.user)
    rank_lines = []
    for code, display in WALL_CHOICES:
        if wall != "all" and code != wall:
            continue
        rank = ranks.get(code)
        if not rank:
            continue
        row = dict(rank)
        row["wall"] = display
        if row.get("position") and row.get("of"):
            row["percentile"] = round(row["position"] / row["of"] * 100)
        else:
            row["percentile"] = None
        rank_lines.append(row)

    period_label = {
        "6": "Last 6 months",
        "12": "Last 12 months",
        "all": "All time",
    }[span]
    wall_label = dict(STAT_WALLS)[wall]

    return render(request, "accounts/stats.html", {
        "metric": metric,
        "wall": wall,
        "span": span,
        "metric_choices": STAT_METRICS,
        "wall_choices": STAT_WALLS,
        "range_choices": STAT_RANGES,
        "period_label": period_label,
        "wall_label": wall_label,
        "total_sends": total_sends,
        "total_points": total_points,
        "best_grade": best_grade,
        "flashes": flashes,
        "flash_rate": flash_rate,
        "avg_tries": avg_tries,
        "active_days": active_days,
        "distinct_climbs": distinct_climbs,
        "points_per_send": points_per_send,
        "delta_sends": delta_sends,
        "delta_points": delta_points,
        "recent_30": len(recent_30),
        "chart": chart,
        "distribution": distribution,
        "tries_rows": tries_rows,
        "weekday_rows": weekday_rows,
        "heatmap": _stats_heatmap(ascents, today),
        "highlights": highlights,
        "streak": streak,
        "best_week": best_week,
        "board_split": board_split,
        "milestones": _stats_milestones_for(ascents),
        "rank_lines": rank_lines,
        "recent": list(reversed(ascents[-8:])),
        "empty": not ascents,
    })


def _profile_card_context(request, profile_user):
    """totals, best grade and ranks shared by settings and the public card."""
    totals = profile_user.ascents.filter(is_voided=False).aggregate(
        sends=Count("id"), points=Sum("points"))
    best = 0
    for grade in (profile_user.ascents.filter(is_voided=False)
                  .exclude(climb__tag="mystery")
                  .values_list("climb__grade", flat=True)):
        number = grade_number(grade)
        if number is not None and number > best:
            best = number
    ranks = _wall_ranks(profile_user)
    rank_lines = [(display, ranks[wall])
                  for wall, display in WALL_CHOICES if wall in ranks]
    points = totals["points"] or 0
    return {
        "card_user": profile_user,
        "total_sends": totals["sends"] or 0,
        "total_points": points,
        "best_grade": f"V{best}" if best else "—",
        "rank_lines": rank_lines,
        "card_tier": tier_for_points(points),
        "card_url": request.build_absolute_uri(reverse(
            "accounts:climber-card", args=[profile_user.username])),
    }


@login_required
def profile_view(request):
    card = _profile_card_context(request, request.user)
    password_form = PasswordChangeForm(request.user)
    # stop django autofocusing the password box, it scrolls the page
    # down every time you open profile
    password_form.fields["old_password"].widget.attrs.pop(
        "autofocus", None)
    next_card = next_tier(card["total_points"])
    return render(request, "accounts/profile.html", {
        **card,
        "card_tiers": tiers_for_points(card["total_points"]),
        "card_next": next_card,
        "card_points_to_next": (
            max(0, next_card["min_points"] - card["total_points"])
            if next_card else 0),
        "profile_form": ProfileForm(instance=request.user),
        "password_form": password_form,
        "delete_form": DeleteAccountForm(request.user),
    })


def climber_card_view(request, username):
    """public share card for a climber. hidden columns stay private."""
    profile_user = get_object_or_404(get_user_model(), username=username)
    if profile_user.leaderboard_hidden and not (
            request.user.is_authenticated and (
                request.user.is_staff or request.user.id == profile_user.id)):
        raise Http404()
    data = _profile_card_context(request, profile_user)
    data.update({
        "og_title": f"{profile_user.username} · Summit Map",
        "og_description": (
            f"{data['total_sends']} sends · {data['total_points']} points"
            f" · best {data['best_grade']}."),
        "og_url": data["card_url"],
    })
    return render(request, "accounts/climber_card.html", data)


@login_required
def profile_update_view(request):
    if request.method != "POST":
        return redirect("accounts:profile")
    form = ProfileForm(request.POST, request.FILES, instance=request.user)
    if form.is_valid():
        form.save()
        messages.success(request, "Profile updated.")
    else:
        for errors in form.errors.values():
            messages.error(request, errors[0])
    return redirect("accounts:profile")


@login_required
def password_change_view(request):
    if request.method != "POST":
        return redirect("accounts:profile")
    form = PasswordChangeForm(request.user, request.POST)
    if form.is_valid():
        form.save()
        update_session_auth_hash(request, form.user)
        messages.success(request, "Password changed.")
    else:
        for errors in form.errors.values():
            messages.error(request, errors[0])
    return redirect("accounts:profile")


@login_required
@require_POST
def install_prompt_shown_api(request):
    """the banner was shown or they hit maybe later. both count the same,
    it goes away till tomorrow. bad json is ignored"""
    try:
        if request.body:
            import json
            json.loads(request.body)
    except (ValueError, TypeError):
        pass
    request.user.install_prompt_last_shown = now()
    request.user.save(update_fields=["install_prompt_last_shown"])
    return JsonResponse({"status": "ok"})


@login_required
@require_POST
def install_prompt_never_api(request):
    """dont show the banner again on this account"""
    request.user.install_prompt_dismissed = True
    request.user.save(update_fields=["install_prompt_dismissed"])
    return JsonResponse({"status": "ok", "dismissed": True})


@login_required
@require_POST
def install_prompt_reset_api(request):
    """turn the banner back on from the profile page. clear the last
    shown date too so it can show straight away"""
    request.user.install_prompt_dismissed = False
    request.user.install_prompt_last_shown = None
    request.user.save(
        update_fields=["install_prompt_dismissed",
                       "install_prompt_last_shown"])
    return JsonResponse({"status": "ok", "dismissed": False})


@login_required
def account_delete_view(request):
    if request.method != "POST":
        return redirect("accounts:profile")
    form = DeleteAccountForm(request.user, request.POST)
    if not form.is_valid():
        for errors in form.errors.values():
            messages.error(request, errors[0])
        return redirect("accounts:profile")
    username = request.user.username
    # remove the avatar file first, then the user row cascades the rest
    if request.user.avatar:
        request.user.avatar.delete(save=False)
    request.user.delete()
    logout(request)
    messages.success(request, f"Account {username} deleted.")
    return redirect("climbs:map")
