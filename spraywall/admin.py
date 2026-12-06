from django.contrib import admin

from .models import (
    Hold,
    ProblemHold,
    SprayAscent,
    SprayGradeVote,
    SprayProblem,
    SprayRating,
    SprayWall,
)


class HoldInline(admin.TabularInline):
    model = ProblemHold
    extra = 0
    autocomplete_fields = ["hold"]


@admin.register(SprayWall)
class SprayWallAdmin(admin.ModelAdmin):
    list_display = ("name", "slug", "status", "hold_count", "is_visible",
                    "created_at")
    list_filter = ("status", "is_visible")
    search_fields = ("name", "slug")


@admin.register(Hold)
class HoldAdmin(admin.ModelAdmin):
    list_display = ("key", "wall", "cx", "cy", "r", "retired_at")
    list_filter = ("wall", "retired_at")
    search_fields = ("key",)


@admin.register(SprayProblem)
class SprayProblemAdmin(admin.ModelAdmin):
    list_display = ("name", "grade", "styles", "setter", "status", "wall",
                    "published_at")
    list_filter = ("wall", "status", "grade", "style")
    search_fields = ("name", "setter__username")
    exclude = ("style",)
    inlines = [HoldInline]


@admin.register(SprayAscent)
class SprayAscentAdmin(admin.ModelAdmin):
    list_display = ("problem", "user", "attempts", "is_flash", "logged_at")
    list_filter = ("problem__grade",)
    search_fields = ("problem__name", "user__username")

    @admin.display(boolean=True, description="Flash")
    def is_flash(self, obj):
        return obj.is_flash


@admin.register(SprayRating)
class SprayRatingAdmin(admin.ModelAdmin):
    list_display = ("problem", "user", "stars", "submitted_at")
    search_fields = ("problem__name", "user__username")


@admin.register(SprayGradeVote)
class SprayGradeVoteAdmin(admin.ModelAdmin):
    list_display = ("problem", "user", "grade", "submitted_at")
    search_fields = ("problem__name", "user__username")
