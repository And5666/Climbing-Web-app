from django.urls import path

from . import views

app_name = "spraywall"

urlpatterns = [
    path("", views.spray_view, name="spray"),
    path("api/board/", views.board_api, name="board"),
    path("api/logbook/", views.logbook_api, name="logbook"),
    path("api/problems/", views.problems_api, name="problems"),
    path("api/problems/create/", views.problem_create_api,
         name="problem-create"),
    path("api/problems/<int:problem_id>/", views.problem_detail_api,
         name="problem-detail"),
    path("api/problems/<int:problem_id>/update/", views.problem_update_api,
         name="problem-update"),
    path("api/problems/<int:problem_id>/retire/", views.problem_retire_api,
         name="problem-retire"),
    path("api/problems/<int:problem_id>/log/", views.problem_log_api,
         name="problem-log"),
    path("api/problems/<int:problem_id>/rate/", views.problem_rate_api,
         name="problem-rate"),
    path("api/problems/<int:problem_id>/grade/", views.problem_grade_api,
         name="problem-grade"),
]
