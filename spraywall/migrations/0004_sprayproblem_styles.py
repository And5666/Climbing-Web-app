from django.db import migrations, models


def copy_single_style(apps, schema_editor):
    SprayProblem = apps.get_model("spraywall", "SprayProblem")
    for problem in SprayProblem.objects.exclude(style="").iterator():
        problem.styles = problem.style
        problem.save(update_fields=["styles"])


class Migration(migrations.Migration):

    dependencies = [
        ("spraywall", "0003_sprayproblem_style_spraywall_status_spraywall_svg"),
    ]

    operations = [
        migrations.AddField(
            model_name="sprayproblem",
            name="styles",
            field=models.CharField(blank=True, default="", max_length=120),
        ),
        migrations.RunPython(copy_single_style, migrations.RunPython.noop),
    ]
