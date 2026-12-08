# Специфікація арту (для Codex)

Арт і анімації робить Codex за задачами з позначкою `art`. Код не залежить від конкретних файлів: новий арт кладеться на місце заглушок і реєструється в `assets/manifest.json`.

## Маніфест

Кожен файл у `assets/` має запис у `assets/manifest.json`:

```json
{ "id": "portrait-moss-sentinel", "path": "assets/creatures/moss-sentinel/portrait.png", "kind": "portrait",
  "source": "atlas", "author": "…", "license": "…", "placeholder": false }
```

- `id` — kebab-case, унікальний.
- `source`: `atlas` (свій), `wesnoth`, `game-icons`, `kenney`, `community`.
- `license`: для Wesnoth — `CC BY-SA 4.0` або `GPL-2.0-or-later`; для game-icons — `CC BY 3.0`; для Kenney — `CC0`.
- `placeholder: true` — тимчасовий арт, який треба замінити до релізу.

Тест `packages/shared/src/content/content.test.ts` перевіряє, що кожен запис вказує на файл, який існує, і що кожна картка посилається на існуючий арт.

## Істоти

```
assets/creatures/<creature-id>/
  portrait.png        квадрат 512×512, прозорий фон
  card.png            768×1024 (3:4), фон картки за фракцією
  sprite.png          атлас кадрів для бою
  sprite.json         опис атласу (формат Phaser / TexturePacker JSON Hash)
```

Анімації в атласі, за іменами кадрів: `idle`, `attack`, `hit`, `death`, `ability`. Якщо анімації немає, бій показує статичний портрет із простим ефектом.

## Іконки

`assets/icons/<id>.svg` або `.png` 128×128. Ресурси, здібності, артефакти, заклинання, стани.

## Карта

- Файл стилю MapLibre: `assets/map/style.json` (з'явиться в етапі 1 на основі стилю OpenFreeMap).
- Шари для перемальовування: вода, ліс, парки, дороги, стежки, будівлі, підписи.
- Текстури: `assets/map/textures/` (пергамент, намальований ліс, вода).
- Атлас іконок об'єктів гри (точки, аванпости, замки, монстри): `assets/map/sprites/`.
- Шрифти для підписів: `assets/map/fonts/`.

Фентезійний стиль = новий `style.json`, код карти не змінюється.

## Стиль

Техно-фентезі: магія і механізми поруч. Напіваніме-картки. Один стиль для базових карток, щоб гра виглядала цілісно.

## Чого не можна

Арт, персонажі та назви з «Героїв», Pokémon та інших чужих ігор.
