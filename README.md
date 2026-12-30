# Verket: Dice Skins (verket-dice) 0.6.0

Add-on for **Dice So Nice** (required, 6.x) on Foundry VTT 13+ (written against the 14.370 API). Brings Verket dice skins into Foundry.

## Skins
Ten skins. Most have 8 face variants (256 px WebP in `assets/skins/<id>/`): colour, bump (height) and, for the glowing ones, an emissive map.
Hull and Dragon are painted per face shape (`assets/skins/<id>/<d20|d12|d10|d8|d6|d4|d2>/`, d100 uses d10): their seams and bones
follow the real outline of the face and meet the neighbouring face across every edge. A shape gets at most one variant per face,
so every face of a d6, d4 and d2 is different.
Lot goes further: every face of every shape has a tile of its own (`look.perFace`), painted for that face's place on the
die, so its orbits are whole circles around the die and run on across the edges.
The two pixel dice have one tile per shape, drawn square by square, and their own font of square digits.

| id | name | material | glow |
|---|---|---|---|
| d-hull | Обшивка / Hull: hull plates, seams cross the edges | plastic | — |
| d-scale | Чешуя / Scales | metal | — |
| r-dragon | Дракон / Dragon: gold wing bones on the edges, membrane with veins | metal | — |
| d-midnight | Полночь / Midnight | plastic | stars, amber numbers |
| d-obsidian | Обсидиан / Obsidian | plastic | embers, orange numbers |
| d-ice | Лёд / Ice: the site's own art, downscaled from 512 px | glass | cracks, numbers |
| d-lava | Лава / Lava | stone | cracks, numbers |
| d-lot | Жребий / Lot: deep blue, thin orbits around the whole die, a small moon on each | plastic | — |
| d-pixel | Синий пиксель / Blue Pixel: the d20 of old handheld screens, square digits, few inks | plastic, pixel light | — |
| d-rose | Малиновый пиксель / Raspberry Pixel: the same in raspberry | plastic, pixel light | — |

Lot's numbers are light (`look.number`, #e6ebff, as in the site's pictures of the die), with a navy outline so they
still read where the light hits a face. The site's `colors.number` for Lot (#6f93ff) stays in the catalog as it is.

Pixel light: Dice So Nice lights the pixel dice as usual, then every point of the die takes the nearest of the skin's
inks (those of the site's pixel dice), and a shade between two inks becomes a checker of both (`scripts/pixel.js`, through
DSN's `registerBeforeShaderCompileCallback`). The checker squares are the squares of the face art, so they turn with the die.
A Dice So Nice without shader callbacks shows the same faces with smooth light.

Numbers use **Unbounded** (SIL OFL 1.1, `fonts/OFL.txt`), cut to digits and renamed `VerketDice`. The pixel dice use
`VerketPixel` (`fonts/verket-pixel.woff2`): the site's digits three squares by five, a font of this module.
The code is under the MIT license (`LICENSE`); Unbounded keeps its own OFL.
Glow: with DSN quality high the glowing parts light up and bloom; on medium they light up without the halo; on low the dice keep their painted look.

How a skin reaches Dice So Nice:
- dice system `verket-<id>`: presets for d2, d4, d6, d8, d10, d12, d20, d100 with a different painted face behind every number
  (`backgrounds`), its bump and glow, the skin's colorset and font;
- colorset `verket-<id>` and texture `verket-tex-<id>`, so other dice (d3, dF…) get the skin's colours and one face of its art.

Both are hidden from the DSN pickers: a skin is worn through this module once the site confirms it. Every client registers all
bundled skins, so a die worn by one player renders for everyone. Wearing keeps the player's earlier DSN look and Take off brings it back.

The art was painted and checked with tools that live outside this repository (the render stand repeats Dice So Nice code, which is AGPL). They are not needed to run the module.

## Site API
- Address: `https://verket.club/api/v1` (setting "Verket API address"). Up to 0.5.0 the module used
  `https://verket-club.vercel.app/api/v1`; a world that saved it is moved to the new address on the GM's next login, and the
  old address counts as the new one until then. The linked key is the same on both and stays.
- Linking: one-time code from the site (Settings → Foundry integration) → `POST /api/v1/link` → key `vk_…`,
  kept in a **client** setting (not visible to other players or the GM). 409 `too_many_keys`: the member already has 10 keys.
- `GET /me` for the member's nick.
- `GET /dice?lang=ru|en|de` (since site 3.2.1): every die with `owned` and `twenty` true/false, the `worn` one and `wornTwenty` (3.2.14). The list always holds all ten dice (since 3.2.20); Lot and the two pixel dice never have a Twenty.
  Asked on world entry, on Refresh and right before wearing; never cached for good.
  401: the key is dead, the module forgets it, takes the skin off and asks to link again.
  429: waits `Retry-After`. 502 or no network: keeps the last answer.
- On linking, the die worn on the site is put on in Foundry too if nothing is worn yet.
- A die the site lists but the module has no art for gets a colorset with a texture drawn from its colours.

## «Двадцатка» (Natural 20)
A die with its Twenty answers a natural 20 on a d20 in its own way, as on the site:

| skin | effect |
|---|---|
| Hull | fires its engines, flies a lap around the table, lands where it was |
| Scales | flares with blue flame and opens two wings of fire |
| Midnight | the five stars of Cassiopeia light up above it one by one |
| Ice | breaks into shards, a violet light shows inside, comes back together |
| Obsidian | an eye opens on the face, the cracks in the stone flare up |

Lava, Dragon, Lot and the pixel dice have none, as on the site.

- The site says per die whether the member owns its Twenty (`twenty`) and whether the worn die is worn with it (`wornTwenty`).
  Wearing a die turns its Twenty on if the member owns it; for the die worn on the site it follows `wornTwenty`.
  The panel has a switch on the worn die. A switch made here stays until the site's own switch changes.
  When a refresh shows the Twenty is no longer owned, it goes off.
- It is a Dice So Nice special effect, `VerketTwenty` ("Verket: «Двадцатка»"), on the line "d20 shows 20".
  Players who never saved their DSN effects get the line as a default; for players who did, the module adds the line to their
  list while they wear a Twenty and takes it out when they stop. The effect checks the roll itself: the die must show a Verket skin
  and its roller must wear that skin with the Twenty on, otherwise nothing happens.
- Everyone at the table sees it, unless they turned off other players' effects in DSN.
- Drawn with the die's own three.js objects plus a 2D canvas over the dice board. Hull really moves the die and puts it back;
  Ice splits the die mesh into shards for the time of the effect.

## Ownership
Only owned dice can be worn (GM test mode unlocks the bundled ones). If a refresh shows the worn die is no longer owned,
the module takes it off. Limit: other clients trust a user's worn-die flag; catching a forged flag would need a signed
proof from the site (member id + die id + expiry, public key at `GET /api/v1/keys`).

## API
```js
const vd = game.modules.get("verket-dice").api;
await vd.connect("ABCD-EFGH");        // link account
await vd.refresh();                   // ask the site now (throws on 401/429/502)
await vd.listDice({ refresh: true }); // skins available to this user ({ all: true } adds locked ones)
await vd.owns("d-lava", { refresh: true });
vd.getDie("d-lava");                   // { id, owned, name, colors, material, look, preview, textures, bump, source }
await vd.getTexture("d-lava");                              // one face (URL)
await vd.getTexture("d-lava", { format: "bump" });          // its height map
await vd.getTexture("d-lava", { dieType: "d8", format: "faces" }); // { labels, bumpMaps, emissiveMaps } per face
await vd.getTexture("d-lava", { format: "preview" });       // rendered d20 picture
await vd.getTexture("d-lava", { format: "pixi" });          // PIXI texture; "image" → HTMLImageElement
await vd.wear("d-lava");               // put on (DSN + user flag)
await vd.wear("d-ice", { twenty: false }); // with or without its Twenty (default: as on the site, else on if owned)
await vd.setTwenty(true);              // switch the worn die's Twenty
vd.hasTwenty("d-ice");                 // the site confirms it and the module has the effect
vd.twentyEffect(dicemesh, { _messageId }); // which effect a DSN die would play now, or null
await vd.takeOff();
vd.status();                           // { linked, member, siteServesDice, worn, twenty, siteWorn, siteWornTwenty, checkedAt, error }
vd.openPanel();
```
Hooks: `verket-dice.ready(api)`, `verket-dice.refreshed(list)`, `verket-dice.worn(skin | null, user)`.

## Install
In Foundry: Add-on Modules → Install Module → Manifest URL
`https://github.com/x4isfate/verket-dice/releases/latest/download/module.json`,
then enable it together with Dice So Nice and open Settings → Verket dice.
By hand: unpack `verket-dice.zip` from a release into `<Foundry Data>/modules/verket-dice/` (module.json right inside that folder).

## Releases
`.github/workflows/release.yml` builds `verket-dice.zip` and attaches it with `module.json` to release `v<version>`
when module.json gets a version that has no release yet. Before pushing, set `version` and the matching `download` URL.
