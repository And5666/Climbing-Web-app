"""Sends-only ascents: drop the stored style and keep every send.

Every remaining row is a send. Flash is derived from attempts == 1, so the
old flash/send/repeat values need no preserving beyond the rows themselves.
The old "attempt" rows were non-sends by definition and must go: the new
board counts every row, and leaving them would turn a failed attempt into a
send. Live data only ever held flash and send rows, so this is a safety net
for older test databases.
"""

from django.db import migrations


def delete_attempt_rows(apps, schema_editor):
    SprayAscent = apps.get_model("spraywall", "SprayAscent")
    # Explicit, and commented for anyone reading the history: attempts were
    # never sends and the sends-only model has no way to mark them as such.
    SprayAscent.objects.filter(style="attempt").delete()


class Migration(migrations.Migration):

    dependencies = [
        ("spraywall", "0004_sprayproblem_styles"),
    ]

    operations = [
        migrations.RunPython(delete_attempt_rows, migrations.RunPython.noop),
        migrations.RemoveField(
            model_name="sprayascent",
            name="style",
        ),
    ]
