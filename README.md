# Dungeon State Overlay

## Quick info
A borderless image overlay that shows a dungeon's alert level on every player's screen.
The GM switches between 7 states (`SL`, `1`–`5`, `X`) with small buttons next to the image.
Press **`TR`** to roll for a rise in alert: the image shakes on every screen, the GM picks the odds (1–6 in 6), a d6 decides if the alert advances.
Drag the image to move it, mouse wheel to resize. Each client keeps its own position and size.

[Usage.webm](https://github.com/user-attachments/assets/2aa7854c-e9ae-4bae-b0b1-78dddf8895d7)



# Readme
A borderless, draggable overlay for [Foundry VTT](https://foundryvtt.com) (v14) that shows the **alert level of a dungeon** to your players. The bundled example is a little mushroom in a lantern that falls asleep, gets curious, panics... and eventually doesn't make it.

| SL | 1 | 2 | 3 | 4 | 5 | X |
|---|---|---|---|---|---|---|
| <img src="assets/state-0-sl.png" width="90"> | <img src="assets/state-1.png" width="90"> | <img src="assets/state-2.png" width="90"> | <img src="assets/state-3.png" width="90"> | <img src="assets/state-4.png" width="90"> | <img src="assets/state-5.png" width="90"> | <img src="assets/state-6-x.png" width="90"> |

The GM switches between up to seven states from a tiny button strip, or presses **TR** (*trigger*) to ask "did the players' actions make the dungeon more alert?". The image slowly grows toward the center of every screen and starts to tremble like an egg about to hatch, while the GM picks the odds. Then a d6 decides whether the alert advances to the next image.

## Installation

### From the manifest URL (recommended)

1. In Foundry, open **Add-on Modules → Install Module**.
2. Paste this URL in **Manifest URL** and click **Install**:

   ```
   https://github.com/Madeiner/dungeon-state-overlay/releases/latest/download/module.json
   ```

3. Open your world, go to **Manage Modules** and enable **Dungeon State Overlay**.

### Manually

Download `module.zip` from the [latest release](../../releases/latest) and extract it into `Data/modules/dungeon-state-overlay/`, then enable the module in your world.


## Features

- **Overlay with no frame**: use any image with transparency, an animated GIF/WebP/APNG, or a looping video (WebM/MP4, muted).
- **Drag and resize on every screen**: click on the image to drag it, use the mouse wheel to resize it. Position and size are saved *per client*, so the GM and each player can have their own. A lock option makes the image click-through.
- **Seven states**: `SL` (sleep), `1` to `5`, and `X` (death), each with its own image. The GM changes state with numbered buttons attached to the image, on the side of your choice. A quick control shrinks the image to a thumbnail and keeps the buttons visible.
- **Trigger (`TR`)**: the image grows toward the center and vibrates, more and more as the level rises. The GM chooses the odds from 1 in 6 to 6 in 6, a Foundry d6 is rolled (private to the GM by default, [Dice So Nice](https://foundryvtt.com/packages/dice-so-nice) is supported) and, on success, the alert advances to the next image.
- **Burst effect** when the alert advances: a white flash with particles on the lantern, or a black one when it reaches `X`.
- **Falling drops** from the face on the higher levels (configurable range and intensity), amplified while the trigger is waiting.
- **Smooth image changes** with three fade modes, including one that avoids the "flash" of a plain crossfade.
- **GM tools** to reset every client's position, or the whole configuration, with one click.
- A small **macro API**.



## Getting started

When the module is enabled, everyone sees the overlay in the top-right corner, and the GM sees a button strip attached to it. The module ships with the seven example images, so it works out of the box.

### The GM button strip

| Control | What it does |
|---|---|
| grip | Drag the whole overlay from here (you can also drag the image itself). |
| `SL`, `1`–`5`, `X` | Switch to that state. Pressing `X` asks for confirmation first. Empty slots are greyed out. |
| minimize | Shrinks the image to a small thumbnail (only on your screen), keeping the buttons visible. |
| eye | Hides or shows the overlay for everybody. |
| gear | Opens the tools window (variants, advanced settings, resets, effect tests). |
| `TR` | Runs the trigger (see below). |

### Moving and resizing

- **Drag** the image with the left mouse button.
- **Resize** with the mouse wheel while hovering the image.
- Each client stores its own position and size. Turn on **Lock position and size** in the module settings to make the image click-through.
- The GM can reset everyone's position from the tools window.

### The trigger

1. The GM presses `TR`. If the current state is already `X`, you only get the notification *"It's dead..."*.
2. On every screen the image slowly grows toward the center and then vibrates. The vibration is light at the first levels and strongest near the end. If drops are enabled for that level, they intensify.
3. On the GM's screen a dialog asks for the odds: **1 in 6** up to **6 in 6** (or Cancel).
4. A d6 is rolled. If it is equal to or lower than the chosen odds, the image changes to the next configured state, with a burst effect, and then returns to its normal size. Otherwise nothing changes and it returns to normal.

While a trigger is running, the other buttons are locked.

## Using your own images

Open the gear → **Configure the 7 variants…** and pick an image or video for each slot, and give it a name. Tips:

- Use transparent PNG/WebP images, and the **same dimensions for all of them**: if the proportions differ, the box height changes when the image does.
- Around 700 px wide is plenty unless players will enlarge the image a lot.
- Videos are muted and loop.
- Drops and the burst effect are positioned for the bundled lantern artwork. Drop positions are set in `DROP_SPOTS` in `scripts/main.js` if you need to adjust them for different art.

## Settings

**Main settings list**

| Setting | Scope | Description |
|---|---|---|
| Default position / width | world | Where the overlay appears until a client moves it, and after a reset. |
| Opacity | world | Overall opacity. |
| Show the overlay | client | Hide the overlay on your screen only. |
| Lock position and size | client | Makes the image click-through and not draggable. |
| Show special effects | client | Turns the burst and the drops off on your screen only. |
| Button side / width when minimized | client (GM) | Where the buttons sit around the image, and the thumbnail size. |

**Advanced settings** (submenu, GM only) are grouped in five sections: fade between images, trigger movement, trigger vibration, trigger dice roll, and effects (burst, drops, drops range and intensity). Everything can be restored to its default values with one button.

## Macro API

```js
const api = game.modules.get("dungeon-state-overlay").api;

api.show(3);          // switch to state 3 (0 = SL, 6 = X); also accepts "v3" or the variant name
api.hide();           // hide for everybody
api.toggle();         // hide/show for everybody
api.trigger();        // run the trigger
api.minimize();       // toggle the minimized view (on your screen)
api.openTools();      // open the GM tools window
api.resetMine();      // reset your own position and size
api.resetAll();       // reset every client's position and size
api.resetConfig();    // reset every module setting to its default
api.testBurst(false); // preview the burst on your screen (true = black burst)
```

## Compatibility and notes

- Requires Foundry VTT **v14**.
- Uses modern CSS (individual `translate`/`scale` properties, `filter`) and the Web Animations API, supported by current Chrome, Edge and Firefox.
- The animations only use properties browsers can animate cheaply. The burst (a brightness filter plus particles) is the heaviest part and only lasts about a second. If you stream your game, continuous motion on screen uses more bandwidth: **Show special effects** can be switched off per client.

## Contributing

Bug reports and pull requests are welcome. Please open an [issue](../../issues) describing what happened, your Foundry version and, if there is one, the error in the browser console (F12).

## License

[MIT](LICENSE): do whatever you want with it, just keep the license notice. The bundled example artwork in `assets/` is released under the same license.
