# A dead player stays where they fell until they respawn, so this is the place of death.
execute as @a[scores={wc_deaths=1..}] at @s run function winecraft:died
