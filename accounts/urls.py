from django.urls import path

from . import views

app_name = "accounts"

urlpatterns = [
    # profile pages
    path("profile/", views.profile_view, name="profile"),
    path("stats/", views.stats_view, name="stats"),
    path("card/<str:username>/", views.climber_card_view,
         name="climber-card"),
    path("profile/update/", views.profile_update_view, name="profile-update"),
    path("profile/password/", views.password_change_view, name="password-change"),
    path("profile/delete/", views.account_delete_view, name="account-delete"),
    # install banner buttons
    path("install-prompt/shown/", views.install_prompt_shown_api,
         name="install-prompt-shown"),
    path("install-prompt/never/", views.install_prompt_never_api,
         name="install-prompt-never"),
    path("install-prompt/reset/", views.install_prompt_reset_api,
         name="install-prompt-reset"),
]
