# GGOverlay reads these lines from each player's own chat log. Keep the wording in step with
# desktop/detect/minecraft-log.cjs.
scoreboard players set @s wc_deaths 0
execute if dimension minecraft:the_nether run tellraw @a [{"text":"[Winecraft] ","color":"dark_red"},{"selector":"@s"},{"text":" died in the Nether"}]
execute unless dimension minecraft:the_nether run tellraw @a [{"text":"[Winecraft] ","color":"dark_red"},{"selector":"@s"},{"text":" died outside the Nether"}]
