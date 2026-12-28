# A dead player stays where they fell until they respawn, so this is the place of death.
execute as @a[scores={wc_deaths=1..}] at @s run function winecraft:died

# Rule 5: the team goes to the Nether together. Give the others 30 seconds to follow.
scoreboard players add @a wc_away 1
execute as @a at @s if dimension minecraft:the_nether if score @s wc_away matches 1201.. run scoreboard players set @s wc_trip 600
execute as @a at @s if dimension minecraft:the_nether run scoreboard players set @s wc_away 0
execute as @a[scores={wc_trip=1}] at @s if dimension minecraft:the_nether if entity @a[scores={wc_away=1201..}] run function winecraft:alone
scoreboard players remove @a[scores={wc_trip=1..}] wc_trip 1
