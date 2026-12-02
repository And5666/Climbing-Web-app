import json
import tempfile
from io import StringIO
from pathlib import Path

from django.core.management import call_command
from django.test import TestCase
from django.urls import reverse

from accounts.models import User
from spraywall.models import (
    Hold,
    ProblemHold,
    SprayAscent,
    SprayGradeVote,
    SprayProblem,
    SprayRating,
    SprayWall,
)


def make_wall(holds=12):
    wall = SprayWall.objects.create(
        name="Test Spray Wall", slug="test-spray", width=1584, height=2000)
    for index in range(holds):
        Hold.objects.create(
            wall=wall, key=index + 1, cx=100 + index * 90,
            cy=1800 - index * 120, r=20, fill="#aabbcc")
    return wall


def make_problem(wall, setter, name="Test Problem", grade="V4",
                 roles=("start", "hand", "finish"), status="published"):
    problem = SprayProblem.objects.create(
        wall=wall, name=name, grade=grade, setter=setter, status=status)
    holds = list(wall.active_holds.order_by("key")[:len(roles)])
    ProblemHold.objects.bulk_create([
        ProblemHold(problem=problem, hold=hold, role=role)
        for hold, role in zip(holds, roles)
    ])
    return problem


class SprayWallImportTests(TestCase):
    def test_import_command_is_idempotent(self):
        with tempfile.TemporaryDirectory() as tmp:
            tmp = Path(tmp)
            holds_path = tmp / "holds.json"
            svg_path = tmp / "wall.svg"
            holds_path.write_text(json.dumps({
                "viewBox": [0, 0, 100, 200],
                "holds": [
                    {"id": 1, "cx": 10, "cy": 20, "r": 5, "fill": "#fff"},
                    {"id": 2, "cx": 30, "cy": 40, "r": 6, "fill": "#000"},
                ],
            }))
            svg_path.write_text(
                '<svg><g data-hold-id="1"></g><g data-hold-id="2"></g></svg>')
            call_command("import_spraywall", holds=str(holds_path),
                         svg=str(svg_path), stdout=StringIO())
            wall = SprayWall.objects.get(slug="spray")
            self.assertEqual(wall.hold_count, 2)
            self.assertEqual(wall.width, 100)
            self.assertEqual(wall.height, 200)
            call_command("import_spraywall", holds=str(holds_path),
                         svg=str(svg_path), stdout=StringIO())
            self.assertEqual(wall.holds.count(), 2)
            self.assertEqual(wall.hold_count, 2)


class SprayWallAPITests(TestCase):
    def setUp(self):
        self.wall = make_wall()
        self.user = User.objects.create_user(
            username="climber", email="climber@example.com", password="x")
        self.other = User.objects.create_user(
            username="other", email="other@example.com", password="x")
        self.staff = User.objects.create_user(
            username="setter", email="setter@example.com", password="x",
            is_staff=True)

    def post_json(self, name, data, args=None):
        return self.client.post(
            reverse(name, args=args or []), data=data,
            content_type="application/json")

    # board -----------------------------------------------------------------

    def test_board_api_returns_wall_holds_and_roles(self):
        response = self.client.get(reverse("spraywall:board"))
        self.assertEqual(response.status_code, 200)
        payload = response.json()
        self.assertEqual(payload["wall"]["id"], self.wall.id)
        self.assertEqual(len(payload["holds"]), self.wall.hold_count)
        self.assertEqual(payload["holds"][0]["id"], 1)
        colours = {role["key"]: role["colour"] for role in payload["roles"]}
        self.assertEqual(colours["start"], "#33DF4C")
        self.assertEqual(colours["hand"], "#0CCCF2")
        self.assertEqual(colours["foot"], "#FFF700")
        self.assertEqual(colours["finish"], "#FF00FF")

    def test_board_without_wall_is_empty_not_an_error(self):
        Hold.objects.all().delete()
        SprayWall.objects.all().delete()
        response = self.client.get(reverse("spraywall:board"))
        self.assertEqual(response.status_code, 200)
        self.assertIsNone(response.json()["wall"])

    # listing ---------------------------------------------------------------

    def test_list_hides_drafts_from_other_climbers(self):
        make_problem(self.wall, self.user, name="Draft", status="draft")
        make_problem(self.wall, self.user, name="Live", status="published")
        anon = self.client.get(reverse("spraywall:problems")).json()
        self.assertEqual([p["name"] for p in anon["problems"]], ["Live"])
        self.client.force_login(self.other)
        other = self.client.get(reverse("spraywall:problems")).json()
        self.assertEqual([p["name"] for p in other["problems"]], ["Live"])
        self.client.force_login(self.user)
        mine = self.client.get(
            reverse("spraywall:problems") + "?status=drafts").json()
        self.assertEqual([p["name"] for p in mine["problems"]], ["Draft"])

    def test_list_filters_and_sorts_by_grade(self):
        make_problem(self.wall, self.user, name="Easy", grade="V1")
        make_problem(self.wall, self.user, name="Hard", grade="V8")
        payload = self.client.get(
            reverse("spraywall:problems") + "?sort=hardest").json()
        self.assertEqual(payload["problems"][0]["name"], "Hard")
        filtered = self.client.get(
            reverse("spraywall:problems") + "?grade_min=7&grade_max=10").json()
        self.assertEqual([p["name"] for p in filtered["problems"]], ["Hard"])

    def test_grade_filter_accepts_v_prefixed_values(self):
        make_problem(self.wall, self.user, name="Easy", grade="V1")
        make_problem(self.wall, self.user, name="Hard", grade="V8")
        payload = self.client.get(
            reverse("spraywall:problems") +
            "?grade_min=V7&grade_max=V9").json()
        self.assertEqual([p["name"] for p in payload["problems"]], ["Hard"])

    def test_list_sent_filter(self):
        problem = make_problem(self.wall, self.user, name="Sent One")
        make_problem(self.wall, self.user, name="Not Sent")
        self.client.force_login(self.user)
        SprayAscent.objects.create(
            problem=problem, user=self.user, style="send", attempts=2)
        sent = self.client.get(
            reverse("spraywall:problems") + "?status=sent").json()
        self.assertEqual([p["name"] for p in sent["problems"]], ["Sent One"])

    # create / edit ---------------------------------------------------------

    def test_create_requires_login(self):
        response = self.post_json("spraywall:problem-create", {
            "name": "Anon", "grade": "V3", "holds": []})
        self.assertEqual(response.status_code, 403)

    def test_create_draft_allows_no_start_or_finish(self):
        self.client.force_login(self.user)
        response = self.post_json("spraywall:problem-create", {
            "name": "Empty Draft", "grade": "V3", "status": "draft",
            "holds": [{"id": 1, "role": "hand"}]})
        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.json()["status"], "draft")

    def test_publish_requires_start_and_finish(self):
        self.client.force_login(self.user)
        response = self.post_json("spraywall:problem-create", {
            "name": "No Finish", "grade": "V3", "status": "published",
            "holds": [{"id": 1, "role": "start"},
                      {"id": 2, "role": "hand"}]})
        self.assertEqual(response.status_code, 400)
        self.assertIn("finish", response.json()["error"])

    def test_publish_creates_readable_problem(self):
        self.client.force_login(self.user)
        response = self.post_json("spraywall:problem-create", {
            "name": "Crimp Ladder", "grade": "V4", "status": "published",
            "description": "Tiny edges.",
            "holds": [
                {"id": 1, "role": "start"},
                {"id": 2, "role": "hand"},
                {"id": 3, "role": "finish"},
                {"id": 4, "role": "foot"},
            ]})
        self.assertEqual(response.status_code, 201)
        problem_id = response.json()["id"]
        self.client.logout()
        detail = self.client.get(
            reverse("spraywall:problem-detail", args=[problem_id]))
        self.assertEqual(detail.status_code, 200)
        payload = detail.json()
        self.assertEqual(payload["name"], "Crimp Ladder")
        self.assertEqual(payload["grade"], "V4")
        self.assertEqual(len(payload["holds"]), 4)
        self.assertTrue(payload["can_edit"] is False)

    def test_create_on_collection_endpoint(self):
        self.client.force_login(self.user)
        response = self.post_json("spraywall:problems", {
            "name": "Collection Create", "grade": "V3", "status": "draft",
            "holds": [{"id": 1, "role": "start"}]})
        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.json()["name"], "Collection Create")

    def test_duplicate_hold_is_rejected(self):
        self.client.force_login(self.user)
        response = self.post_json("spraywall:problem-create", {
            "name": "Twice", "grade": "V3", "status": "draft",
            "holds": [{"id": 1, "role": "start"},
                      {"id": 1, "role": "finish"}]})
        self.assertEqual(response.status_code, 400)

    def test_only_the_setter_can_edit(self):
        problem = make_problem(self.wall, self.user)
        self.client.force_login(self.other)
        response = self.post_json(
            "spraywall:problem-update", {"name": "Hijacked"},
            args=[problem.id])
        self.assertEqual(response.status_code, 403)
        self.client.force_login(self.user)
        response = self.post_json(
            "spraywall:problem-update", {"name": "Renamed"}, args=[problem.id])
        self.assertEqual(response.status_code, 200)
        problem.refresh_from_db()
        self.assertEqual(problem.name, "Renamed")

    def test_staff_can_edit_someone_elses_problem(self):
        problem = make_problem(self.wall, self.user)
        self.client.force_login(self.staff)
        response = self.post_json(
            "spraywall:problem-update", {"name": "Staff Fix"}, args=[problem.id])
        self.assertEqual(response.status_code, 200)

    def test_retire_hides_the_problem(self):
        problem = make_problem(self.wall, self.user)
        self.client.force_login(self.user)
        response = self.post_json(
            "spraywall:problem-retire", {}, args=[problem.id])
        self.assertEqual(response.status_code, 200)
        self.client.logout()
        listing = self.client.get(reverse("spraywall:problems")).json()
        self.assertEqual(listing["problems"], [])
        detail = self.client.get(
            reverse("spraywall:problem-detail", args=[problem.id]))
        self.assertEqual(detail.status_code, 404)

    # logging ---------------------------------------------------------------

    def test_log_send_updates_stats_and_logbook(self):
        problem = make_problem(self.wall, self.user)
        self.client.force_login(self.user)
        response = self.post_json(
            "spraywall:problem-log", {"style": "send", "attempts": 3},
            args=[problem.id])
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["stats"]["ascent_count"], 1)
        logbook = self.client.get(reverse("spraywall:logbook")).json()
        self.assertEqual(logbook["totals"]["sends"], 1)
        self.assertEqual(logbook["totals"]["highest_grade"], "V4")
        self.assertEqual(len(logbook["recent"]), 1)
        deleted = self.client.delete(
            reverse("spraywall:problem-log", args=[problem.id]))
        self.assertEqual(deleted.status_code, 200)
        self.assertEqual(deleted.json()["stats"]["ascent_count"], 0)

    def test_log_attempt_does_not_count_as_an_ascent(self):
        problem = make_problem(self.wall, self.user)
        self.client.force_login(self.user)
        response = self.post_json(
            "spraywall:problem-log", {"style": "attempt", "attempts": 2},
            args=[problem.id])
        self.assertEqual(response.json()["stats"]["ascent_count"], 0)
        self.assertEqual(response.json()["stats"]["attempt_count"], 2)

    def test_attempt_count_is_not_multiplied_by_ratings_and_holds(self):
        problem = make_problem(
            self.wall, self.user, roles=("start", "hand", "hand", "finish"))
        other = User.objects.create_user(
            username="rater", email="rater@example.com", password="x")
        SprayRating.objects.create(problem=problem, user=self.user, stars=4)
        SprayRating.objects.create(problem=problem, user=other, stars=2)
        self.client.force_login(self.user)
        self.post_json("spraywall:problem-log",
                       {"style": "attempt", "attempts": 2},
                       args=[problem.id])
        payload = self.client.get(
            reverse("spraywall:problems")).json()["problems"][0]
        self.assertEqual(payload["attempt_count"], 2)

    def test_logbook_requires_login(self):
        response = self.client.get(reverse("spraywall:logbook"))
        self.assertEqual(response.status_code, 403)

    # ratings and grades ----------------------------------------------------

    def test_rate_and_clear(self):
        problem = make_problem(self.wall, self.user)
        self.client.force_login(self.user)
        response = self.post_json(
            "spraywall:problem-rate", {"stars": 5}, args=[problem.id])
        self.assertEqual(response.json()["my_rating"], 5)
        self.assertEqual(response.json()["stars"], 5.0)
        cleared = self.post_json(
            "spraywall:problem-rate", {"stars": 0}, args=[problem.id])
        self.assertIsNone(cleared.json()["my_rating"])

    def test_grade_vote_counts(self):
        problem = make_problem(self.wall, self.user)
        self.client.force_login(self.user)
        self.post_json("spraywall:problem-grade", {"grade": "V5"},
                       args=[problem.id])
        payload = self.post_json(
            "spraywall:problem-grade", {"grade": "V5"}, args=[problem.id]).json()
        self.assertEqual(payload["my_grade"], "V5")
        self.assertEqual(payload["grade_votes"],
                         [{"grade": "V5", "count": 1}])

    # page ------------------------------------------------------------------

    def test_page_renders_for_anonymous(self):
        response = self.client.get(reverse("spraywall:spray"))
        self.assertEqual(response.status_code, 200)
        self.assertTemplateUsed(response, "spraywall/board.html")

    def test_shared_problem_sets_title_and_open_graph(self):
        problem = make_problem(self.wall, self.user, name="Share Me", grade="V6")
        response = self.client.get(
            reverse("spraywall:spray") + "?problem=" + str(problem.id))
        self.assertEqual(response.status_code, 200)
        self.assertContains(response, "Share Me (V6) · Spray wall · Summit Map")
        self.assertContains(response, 'property="og:title"', html=False)
        self.assertContains(response, 'property="og:url"', html=False)
        self.assertContains(
            response, "?problem=" + str(problem.id), html=False)

    def test_draft_is_not_shared_in_page_meta(self):
        problem = make_problem(
            self.wall, self.user, name="Private Draft", status="draft")
        self.client.force_login(self.user)
        response = self.client.get(
            reverse("spraywall:spray") + "?problem=" + str(problem.id))
        self.assertEqual(response.status_code, 200)
        self.assertNotContains(response, 'property="og:title"', html=False)
        self.assertContains(response, "Spray wall · Summit Map")
