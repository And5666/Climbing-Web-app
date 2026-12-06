import json
import tempfile
from io import StringIO
from pathlib import Path

from django.core.files.uploadedfile import SimpleUploadedFile
from django.core.management import call_command
from django.db import connection
from django.db.migrations.executor import MigrationExecutor
from django.test import TestCase, TransactionTestCase, override_settings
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
                 roles=("start", "hand", "finish"), status="published",
                 style=""):
    problem = SprayProblem.objects.create(
        wall=wall, name=name, grade=grade, setter=setter, status=status,
        style=style)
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

    def test_board_page_is_the_wall_with_one_action_bar(self):
        response = self.client.get(reverse("spraywall:spray"))
        # The wall is the page; browsing lives behind a sheet.
        self.assertContains(response, 'id="spray-open-list"')
        self.assertContains(response, 'class="spray-list-bar"')
        self.assertContains(response, 'id="spray-filters"')
        self.assertContains(response, 'id="spray-bar"')
        # One log action, with the try count beside it.
        self.assertContains(response, 'id="spray-log"')
        self.assertContains(response, 'id="spray-attempts"')
        # Leaderboard and logbook moved out of the spray page.
        self.assertNotContains(response, 'data-deck-view="leaderboard"')
        self.assertNotContains(response, 'data-deck-view="logbook"')
        self.assertContains(response, 'id="spray-ranks-link"')
        self.assertContains(response, 'id="spray-logbook-link"')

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
        # Every ascent row is a send, whatever the try count.
        SprayAscent.objects.create(
            problem=problem, user=self.user, attempts=2)
        sent = self.client.get(
            reverse("spraywall:problems") + "?status=sent").json()
        self.assertEqual([p["name"] for p in sent["problems"]], ["Sent One"])
        unsent = self.client.get(
            reverse("spraywall:problems") + "?status=unsent").json()
        self.assertEqual([p["name"] for p in unsent["problems"]], ["Not Sent"])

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
            "spraywall:problem-log", {"attempts": 3}, args=[problem.id])
        self.assertEqual(response.status_code, 200)
        payload = response.json()
        self.assertEqual(payload["my_ascent"],
                         {"attempts": 3, "is_flash": False})
        self.assertEqual(payload["stats"]["ascent_count"], 1)
        self.assertEqual(payload["stats"]["send_count"], 1)
        self.assertEqual(payload["stats"]["flash_count"], 0)
        logbook = self.client.get(reverse("spraywall:logbook")).json()
        self.assertEqual(logbook["totals"]["sends"], 1)
        self.assertEqual(logbook["totals"]["flashes"], 0)
        self.assertEqual(logbook["totals"]["highest_grade"], "V4")
        self.assertNotIn("attempts", logbook["totals"])
        self.assertEqual(len(logbook["recent"]), 1)
        self.assertEqual(logbook["recent"][0]["attempts"], 3)
        self.assertFalse(logbook["recent"][0]["is_flash"])
        deleted = self.client.delete(
            reverse("spraywall:problem-log", args=[problem.id]))
        self.assertEqual(deleted.status_code, 200)
        self.assertEqual(deleted.json()["stats"]["ascent_count"], 0)

    def test_log_first_try_derives_a_flash(self):
        problem = make_problem(self.wall, self.user)
        self.client.force_login(self.user)
        response = self.post_json(
            "spraywall:problem-log", {"attempts": 1}, args=[problem.id])
        self.assertEqual(response.status_code, 200)
        payload = response.json()
        self.assertEqual(payload["my_ascent"],
                         {"attempts": 1, "is_flash": True})
        self.assertEqual(payload["stats"]["send_count"], 1)
        self.assertEqual(payload["stats"]["flash_count"], 1)
        logbook = self.client.get(reverse("spraywall:logbook")).json()
        self.assertEqual(logbook["totals"]["sends"], 1)
        self.assertEqual(logbook["totals"]["flashes"], 1)
        self.assertTrue(logbook["recent"][0]["is_flash"])
        detail = self.client.get(
            reverse("spraywall:problem-detail", args=[problem.id])).json()
        self.assertEqual(detail["my_ascent"],
                         {"attempts": 1, "is_flash": True})
        self.assertTrue(detail["recent_ascents"][0]["is_flash"])
        self.assertEqual(detail["recent_ascents"][0]["attempts"], 1)

    def test_log_without_attempts_defaults_to_a_flash(self):
        problem = make_problem(self.wall, self.user)
        self.client.force_login(self.user)
        payload = self.post_json(
            "spraywall:problem-log", {}, args=[problem.id]).json()
        self.assertEqual(payload["my_ascent"],
                         {"attempts": 1, "is_flash": True})

    def test_log_high_try_count_is_kept_and_is_not_a_flash(self):
        # Live rows exist with counts above the UI's 5; the API keeps them.
        problem = make_problem(self.wall, self.user)
        self.client.force_login(self.user)
        payload = self.post_json(
            "spraywall:problem-log", {"attempts": 10},
            args=[problem.id]).json()
        self.assertEqual(payload["my_ascent"],
                         {"attempts": 10, "is_flash": False})
        self.assertEqual(payload["stats"]["flash_count"], 0)
        self.assertEqual(SprayAscent.objects.get(
            problem=problem, user=self.user).attempts, 10)

    def test_legacy_style_payload_is_rejected(self):
        problem = make_problem(self.wall, self.user)
        self.client.force_login(self.user)
        response = self.post_json(
            "spraywall:problem-log", {"style": "flash", "attempts": 1},
            args=[problem.id])
        self.assertEqual(response.status_code, 400)
        self.assertIn("style", response.json()["error"].lower())
        self.assertFalse(SprayAscent.objects.filter(
            problem=problem, user=self.user).exists())

    def test_attempts_must_be_in_range(self):
        problem = make_problem(self.wall, self.user)
        self.client.force_login(self.user)
        for value in (0, 100, "many"):
            response = self.post_json(
                "spraywall:problem-log", {"attempts": value},
                args=[problem.id])
            self.assertEqual(response.status_code, 400, value)

    def test_logging_twice_keeps_one_row_not_two_counts(self):
        problem = make_problem(self.wall, self.user)
        self.client.force_login(self.user)
        self.post_json("spraywall:problem-log", {"attempts": 4},
                       args=[problem.id])
        payload = self.post_json("spraywall:problem-log", {"attempts": 2},
                                 args=[problem.id]).json()
        self.assertEqual(payload["my_ascent"],
                         {"attempts": 2, "is_flash": False})
        self.assertEqual(SprayAscent.objects.filter(
            problem=problem, user=self.user).count(), 1)
        self.assertEqual(payload["stats"]["ascent_count"], 1)
        self.assertEqual(payload["stats"]["send_count"], 1)
        logbook = self.client.get(reverse("spraywall:logbook")).json()
        self.assertEqual(logbook["totals"]["sends"], 1)

    def test_counts_are_not_multiplied_by_ratings_and_holds(self):
        problem = make_problem(
            self.wall, self.user, roles=("start", "hand", "hand", "finish"))
        other = User.objects.create_user(
            username="rater", email="rater@example.com", password="x")
        SprayRating.objects.create(problem=problem, user=self.user, stars=4)
        SprayRating.objects.create(problem=problem, user=other, stars=2)
        self.client.force_login(self.user)
        self.post_json("spraywall:problem-log",
                       {"attempts": 3}, args=[problem.id])
        payload = self.client.get(
            reverse("spraywall:problems")).json()["problems"][0]
        self.assertEqual(payload["ascent_count"], 1)
        self.assertEqual(payload["send_count"], 1)
        self.assertEqual(payload["flash_count"], 0)
        self.assertEqual(payload["hold_count"], 4)
        detail = self.client.get(
            reverse("spraywall:problem-detail", args=[problem.id])).json()
        self.assertEqual(detail["send_count"], 1)
        self.assertEqual(detail["flash_count"], 0)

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

    # styles, boards and leaderboard -----------------------------------------

    def test_style_filter_accepts_multiple_values(self):
        make_problem(self.wall, self.user, name="Crimpy", style="crimpy")
        make_problem(self.wall, self.user, name="Power", style="powerful")
        make_problem(self.wall, self.user, name="Other", style="slopey")
        payload = self.client.get(
            reverse("spraywall:problems") +
            "?styles=crimpy,powerful").json()
        self.assertEqual(
            sorted(p["name"] for p in payload["problems"]), ["Crimpy", "Power"])
        single = self.client.get(
            reverse("spraywall:problems") + "?style=slopey").json()
        self.assertEqual([p["name"] for p in single["problems"]], ["Other"])

    def test_style_is_stored_and_returned(self):
        self.client.force_login(self.user)
        response = self.post_json("spraywall:problem-create", {
            "name": "Styled", "grade": "V5", "style": "crimpy",
            "status": "draft", "holds": [{"id": 1, "role": "start"}]})
        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.json()["style"], "crimpy")
        self.assertEqual(response.json()["style_label"], "Crimpy")
        detail = self.client.get(reverse(
            "spraywall:problem-detail", args=[response.json()["id"]])).json()
        self.assertEqual(detail["style"], "crimpy")

    def test_multiple_styles_are_stored_returned_and_filtered(self):
        self.client.force_login(self.user)
        response = self.post_json("spraywall:problem-create", {
            "name": "Mixed", "grade": "V5",
            "styles": ["crimpy", "powerful", "endurance"],
            "status": "published",
            "holds": [{"id": 1, "role": "start"},
                      {"id": 2, "role": "hand"},
                      {"id": 3, "role": "finish"}]})
        self.assertEqual(response.status_code, 201)
        data = response.json()
        self.assertEqual(data["styles"], ["crimpy", "powerful", "endurance"])
        self.assertEqual(data["style_labels"], ["Crimpy", "Powerful", "Endurance"])
        # The legacy single style mirrors the first pick.
        self.assertEqual(data["style"], "crimpy")
        self.assertEqual(data["style_label"], "Crimpy")

        for key, expected in (("crimpy", True), ("powerful", True),
                              ("endurance", True), ("juggy", False)):
            payload = self.client.get(
                reverse("spraywall:problems") + "?styles=" + key).json()
            found = any(p["name"] == "Mixed" for p in payload["problems"])
            self.assertEqual(found, expected, key)

    def test_styles_can_be_edited_and_cleared(self):
        problem = make_problem(self.wall, self.user, name="Editable")
        self.client.force_login(self.user)
        response = self.post_json(
            "spraywall:problem-update",
            {"styles": ["slopey", "technical"]}, args=[problem.id])
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["styles"], ["slopey", "technical"])
        cleared = self.post_json(
            "spraywall:problem-update", {"styles": []}, args=[problem.id])
        self.assertEqual(cleared.status_code, 200)
        self.assertEqual(cleared.json()["styles"], [])
        self.assertEqual(cleared.json()["style"], "")

    def test_unknown_style_is_rejected(self):
        self.client.force_login(self.user)
        response = self.post_json("spraywall:problem-create", {
            "name": "Nope", "grade": "V5", "styles": ["crimpy", "sparkly"],
            "status": "draft", "holds": [{"id": 1, "role": "start"}]})
        self.assertEqual(response.status_code, 400)
        self.assertIn("style", response.json()["error"].lower())

    def test_archived_wall_is_browsable_but_read_only(self):
        old = SprayWall.objects.create(
            name="Old Board", slug="old-board", width=1584, height=2000,
            status="archived")
        for index in range(3):
            Hold.objects.create(
                wall=old, key=index + 1, cx=100 + index * 50,
                cy=100, r=20, fill="#fff")
        problem = make_problem(old, self.user, name="Old Problem")
        board = self.client.get(
            reverse("spraywall:board") + "?wall=old-board").json()
        self.assertEqual(board["wall"]["slug"], "old-board")
        self.assertFalse(board["wall"]["is_current"])
        self.assertIn("old-board", [w["slug"] for w in board["walls"]])
        self.client.force_login(self.user)
        updated = self.post_json(
            "spraywall:problem-update", {"name": "Changed"},
            args=[problem.id])
        self.assertEqual(updated.status_code, 403)
        retired = self.post_json(
            "spraywall:problem-retire", {}, args=[problem.id])
        self.assertEqual(retired.status_code, 403)

    def test_draft_wall_is_hidden_from_climbers(self):
        draft = SprayWall.objects.create(
            name="Secret Board", slug="secret-board", status="draft")
        board = self.client.get(
            reverse("spraywall:board") + "?wall=secret-board").json()
        self.assertNotEqual(board["wall"]["slug"], "secret-board")
        self.client.force_login(self.staff)
        staff_board = self.client.get(
            reverse("spraywall:board") + "?wall=secret-board").json()
        self.assertEqual(staff_board["wall"]["slug"], "secret-board")

    def test_leaderboard_orders_by_spray_points(self):
        easy = make_problem(self.wall, self.user, name="Easy", grade="V2")
        hard = make_problem(self.wall, self.other, name="Hard", grade="V5")
        # A first-try send is a flash; every row is a send.
        SprayAscent.objects.create(
            problem=easy, user=self.user, attempts=1)
        SprayAscent.objects.create(
            problem=hard, user=self.other, attempts=2)
        rows = self.client.get(
            reverse("spraywall:leaderboard")).json()["rows"]
        self.assertEqual([row["user"] for row in rows], ["other", "climber"])
        self.assertEqual(rows[0]["points"], 35)  # 10 + 5*5
        self.assertEqual(rows[0]["sends"], 1)
        self.assertEqual(rows[0]["flashes"], 0)
        self.assertEqual(rows[1]["points"], 25)  # 10 + 5*2 + flash 5
        self.assertEqual(rows[1]["sends"], 1)
        self.assertEqual(rows[1]["flashes"], 1)

    def test_leaderboard_flash_is_derived_from_one_try(self):
        problem = make_problem(self.wall, self.user, name="First Go", grade="V3")
        SprayAscent.objects.create(
            problem=problem, user=self.user, attempts=1)
        row = self.client.get(
            reverse("spraywall:leaderboard")).json()["rows"][0]
        self.assertEqual(row["flashes"], 1)
        self.assertEqual(row["points"], 30)  # 10 + 5*3 + flash 5

    def test_staff_can_upload_and_promote_a_board(self):
        self.client.force_login(self.staff)
        svg = (
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 300">'
            '<rect class="wall" x="0" y="0" width="200" height="300" fill="#000"/>'
            '<g class="hold" data-hold-id="1"><path class="hold-shape" '
            'd="M 10 10 L 30 10 L 30 30 L 10 30 Z" fill="#fff"/></g>'
            '<g class="hold" data-hold-id="2"><path class="hold-shape" '
            'd="M 50 50 L 70 50 L 70 70 Z" fill="#fff"/></g>'
            '</svg>')
        upload = SimpleUploadedFile(
            "new-board.svg", svg.encode("utf-8"),
            content_type="image/svg+xml")
        with tempfile.TemporaryDirectory() as media_root:
            with override_settings(MEDIA_ROOT=media_root):
                response = self.client.post(
                    reverse("spraywall:admin-upload"), {
                        "name": "New Board", "status": "current", "svg": upload})
        self.assertEqual(response.status_code, 302)
        new_wall = SprayWall.objects.get(slug="new-board")
        self.assertEqual(new_wall.status, "current")
        self.assertEqual(new_wall.hold_count, 2)
        self.wall.refresh_from_db()
        self.assertEqual(self.wall.status, "archived")

    def test_staff_can_revert_to_an_old_board(self):
        self.client.force_login(self.staff)
        old = SprayWall.objects.create(
            name="Old", slug="old", status="archived")
        response = self.client.post(reverse(
            "spraywall:admin-status", args=[old.id]), {"action": "current"})
        self.assertEqual(response.status_code, 302)
        old.refresh_from_db()
        self.wall.refresh_from_db()
        self.assertEqual(old.status, "current")
        self.assertEqual(self.wall.status, "archived")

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
            response, "problem=" + str(problem.id), html=False)
        self.assertContains(response, "wall=" + self.wall.slug, html=False)

    def test_draft_is_not_shared_in_page_meta(self):
        problem = make_problem(
            self.wall, self.user, name="Private Draft", status="draft")
        self.client.force_login(self.user)
        response = self.client.get(
            reverse("spraywall:spray") + "?problem=" + str(problem.id))
        self.assertEqual(response.status_code, 200)
        # A draft gets the generic site card, never the problem's name.
        self.assertContains(
            response, 'property="og:title" content="Summit Map"', html=False)
        self.assertContains(response, "Spray wall · Summit Map")


class SprayAscentMigrationTests(TransactionTestCase):
    """0005 keeps send/flash/repeat rows and drops the old attempt rows.

    Every remaining row is a send; flash is derived from attempts == 1. The
    reverse migration re-adds the column, so migrate back down first, seed
    the old shape, then run the real migration forward.
    """

    migrate_from = [("spraywall", "0004_sprayproblem_styles")]
    migrate_to = [("spraywall", "0005_sprayascent_sends_only")]

    def tearDown(self):
        # Leave the schema at the newest migration whatever the test did.
        executor = MigrationExecutor(connection)
        executor.migrate(executor.loader.graph.leaf_nodes())
        super().tearDown()

    def test_attempt_rows_are_deleted_and_sends_are_kept(self):
        executor = MigrationExecutor(connection)
        executor.migrate(self.migrate_from)
        old_apps = executor.loader.project_state(self.migrate_from).apps
        Wall = old_apps.get_model("spraywall", "SprayWall")
        Problem = old_apps.get_model("spraywall", "SprayProblem")
        Ascent = old_apps.get_model("spraywall", "SprayAscent")
        # The accounts table is not being migrated down, so insert through
        # the current model rather than the historical one (which predates
        # the columns later account migrations added).
        user = User.objects.create(
            username="migrator", email="migrator@example.com")
        wall = Wall.objects.create(name="Migration Wall", slug="migration-wall")

        rows = [
            ("flash", 1),
            ("send", 3),
            ("repeat", 7),
            ("attempt", 5),
        ]
        for index, (style, attempts) in enumerate(rows):
            problem = Problem.objects.create(
                wall=wall, name=f"Problem {index}", grade="V4",
                setter_id=user.id)
            Ascent.objects.create(
                problem=problem, user_id=user.id, style=style,
                attempts=attempts)

        executor = MigrationExecutor(connection)
        executor.migrate(self.migrate_to)
        new_apps = executor.loader.project_state(self.migrate_to).apps
        NewAscent = new_apps.get_model("spraywall", "SprayAscent")

        kept = sorted(NewAscent.objects.values_list("attempts", flat=True))
        # flash + send + repeat stay as sends; the attempt row is gone.
        self.assertEqual(kept, [1, 3, 7])
        self.assertFalse(hasattr(NewAscent, "style"))
