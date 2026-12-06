# «Мимолёт» — картинки

Мяч, ворота с сеткой и полёт мяча остаются в 3D. Всё остальное я заменяю
нарисованными картинками: каждая встаёт в 3D-сцену на место своей мишени.

Готовые PNG клади в `Downloads\Иконки\VICTOR_FC_assets` с именами из списка ниже.
Можно частями: всё, что ещё не нарисовано, пока останется 3D-моделью.

## Общая строка стиля (добавляй к каждому промпту объекта)

```
bright stylized 3D cartoon game asset, soft studio lighting, clean chunky shapes,
saturated colors, front view from slightly above (camera 10° down), the object
stands on the bottom edge of the image, centered, isolated on a transparent
background, no background, no ground, no shadow, no text, 1024x1024 PNG
```

Если генератор не умеет прозрачный фон: «plain pure white background», вырежу сам.

## Фон и поле

| Файл | Промпт |
|---|---|
| `range_bg_yard.png` (1536×1024, без прозрачности) | Backyard football practice scene, the back of the yard seen from the pitch: a cozy two-storey suburban house wall in warm brick and cream plaster across the whole width, a tiled roof, a few upper windows with curtains, ivy, a wooden fence at both sides, leafy trees and a bright blue summer sky with soft clouds above. The lower third of the wall is plain (no windows, no doors) because game objects stand there. Bright stylized 3D cartoon render, soft daylight, saturated colors, no people, no text, no ball, no goal. |
| `range_grass_tile.png` (1024×1024, бесшовная) | Seamless tileable top-down texture of a freshly mown football lawn, two light and dark mowing stripes running vertically, small grass detail, stylized cartoon, bright green, even lighting, no shadows, no lines, no objects. |
| `range_window.png` | A neighbour's house window with a white frame, light blue glass with a reflection highlight, flower box with red geraniums under it, a curious grandma's curtain half open. |

## Мишени

| Файл | Что | Промпт (+ строка стиля) |
|---|---|---|
| `range_rubber_duck.png` | резиновая утка | A classic yellow rubber bath duck with an orange beak floating in a small round pink inflatable kiddie pool full of blue water. |
| `range_chicken.png` | курица (идёт) | A plump white farm hen walking to the right, red comb and wattle, yellow beak, orange legs mid-step, cheeky expression, side view. |
| `range_chicken_fly.png` | курица в полёте | The same plump white hen tumbling through the air after being hit by a football, wings flapping wildly, feathers flying off, eyes swirling, funny shocked face. |
| `range_chicken_dazed.png` | курица после | The same plump white hen lying on its back on the ground, legs up, little stars circling above its head, dazed. |
| `range_melon.png` | арбуз | A big striped watermelon sitting on top of an orange training cone. |
| `range_balloons.png` | шары | A bunch of five shiny party balloons (red, blue, yellow, green, white with a football print) tied together with curly ribbons. |
| `range_coffee.png` | кофе тренера | A small folding camping table with a steaming paper coffee cup on it, a clipboard with football tactics and a whistle next to it. |
| `range_gong.png` | гонг | A large bronze gong hanging on a dark wooden frame with a red-wrapped mallet resting on the side. |
| `range_dummy.png` | манекен | A football free-kick training dummy: a flat human-shaped blue plastic mannequin on a spring base, arms down, simple face. |
| `range_pin.png` | бутылка-кегля | A green plastic water bottle standing upright, white cap, used as a bowling pin, slight cartoon proportions. |
| `range_bin_open.png` | бак открыт | A green wheelie trash bin with the lid flipped wide open, front view. |
| `range_bin_shut.png` | бак закрыт | The same green wheelie trash bin with the lid shut. |
| `range_bus.png` | автобус (бок, 1536×1024) | A yellow team bus seen exactly from the side, wide open front door glowing with warm light inside, a football club stripe along the side, big windows. |
| `range_spidercam.png` | спайдер-кэм | A black broadcast spidercam camera rig hanging from four cables, a red recording light, lens facing the viewer. |
| `range_mascot.png` | талисман | A football club mascot in a fox costume holding a big round wooden shield, running sideways, cheerful. |
| `range_duck_target.png` | утка тира | A flat tin shooting-gallery duck target, painted green and white, on a small stand. |
| `range_duck_gold.png` | золотая утка | The same flat shooting-gallery duck target but made of shining gold with sparkles. |
| `range_drone.png` | дрон | A white quadcopter drone with four spinning propellers and a small camera, hovering. |
| `range_cat.png` | кот (анти) | A grumpy fat black cat sitting on top of a fence plank, tail hanging down, judging look. |
| `range_pigeon.png` | голубь (анти) | A grey city pigeon sitting, side view, puffed chest, purple-green neck. |
| `range_pigeon_fly.png` | голубь спугнут | The same grey pigeon flying away in panic, wings spread, a few feathers falling. |

Ворота, сетку и мяч рисовать не нужно.

## Вторая партия (дом целиком кирпичный, небо, стенка)

Окно, которое разбивается, я вырежу из окна второго этажа на новой картинке дома,
поэтому оно совпадёт с остальными окнами. `range_window.png` больше не нужен.

| Файл | Промпт |
|---|---|
| `range_bg_yard.png` (1536×1024, заменяет старый) | Backyard seen from the pitch: the back of a cozy two-storey suburban house in warm red brick across the whole width, the whole wall is brick from the ground to the roof (no plaster), a tiled roof with a chimney, three identical upper-floor windows with white frames, light blue glass and a flower box with red geraniums, ivy on the brick, the ground floor is solid brick with no windows and no doors, wooden fences and leafy trees at both sides, a strip of mown lawn at the bottom. The sky is left completely transparent (or plain pure white, nothing else). Bright stylized 3D cartoon render, soft daylight, saturated colors, no people, no text, no ball, no goal. |
| `range_sky.png` (2048×1024) | A bright cartoon summer sky panorama: fluffy white clouds of different sizes, a soft warm sun glow in the top left corner, a couple of tiny birds, the colour deep blue at the top fading to light blue at the bottom edge. Only sky: no ground, no buildings, no trees, no text. Bright stylized 3D cartoon render. |
| `range_wall_1.png` … `range_wall_5.png` | (+ строка стиля) A free-kick wall dummy: a flat plywood cut-out of a cartoon footballer standing on a red spring base, painted in a bright home kit (white shirt with a red stripe, red shorts), full body, front view, the same size and kit in every picture of the set. Pose and face: 1 — a huge bearded defender with arms crossed and a fierce frown; 2 — a scared skinny player with eyes squeezed shut and hands covering his face; 3 — a player cupping his hands over the groin, cheeks puffed, nervous; 4 — a jumping player with arms up and a goofy grin; 5 — a tiny player on tiptoes with a big mustache, trying to look tall. |
