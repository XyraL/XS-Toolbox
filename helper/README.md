# XyraL Helper

A small payload for a jailbroken PS5. The XyraL Toolbox sends it to the ELF loader and then talks to it on port 9855. It does what a file server cannot:

- takes and gives many small files at once
- copies, moves, compares and deletes on the console itself, also from one drive to another
- unpacks `.zip` files
- restarts the console, turns it off, or puts it in rest mode
- sets the fan to a lower temperature target
- starts the install of a `.pkg` and says what the PS5 answered
- asks the PS5 to delete a screenshot or clip, so that it also leaves the gallery
- turns on remote play and asks the PS5 for its link code, so that the Toolbox can link with it
- keeps several saves of a game on the console and puts them back
- has a page for the PS5's own browser, on port 9856: mod menus, community uploads, saves and payloads, with the controller

It stays until the console restarts. Nothing is installed, unless you ask the page for an icon on the home screen.

## Without a PC

Sent as it is, without the secret of a Toolbox, it only listens to the PS5 itself and opens its page there. Send it again to open the page again. If you start it with an autoloader and do not want the page each time, turn that off on the page.

## What it will not do

- **Listen to strangers.** The Toolbox writes a secret of its own into the file before it sends it. Without that secret nobody on the network can use it. The page is only there for the PS5 itself, and other websites in its browser can't use it either. The connection itself is not encrypted, so use it on your home network only.
- **Change the system.** It writes in `/data`, on USB drives and on extended storage, and it does not follow links out of there. There are three exceptions, each only when you ask for it: screenshots and clips, which the PS5 deletes itself, the save of the game you load a slot into, and the icon on the home screen.
- **Lose a save.** Before a slot is loaded, the save that is there becomes a slot of its own. The new files are complete before they change places with the old ones, no save file is deleted, and it refuses while the game runs.
- **Make the console hotter.** A fan target above the PS5's own is refused. When the helper stops, the PS5 gets its own target back.
- **Leave half files.** Everything has another name until it is complete.

## Building it

You need the [ps5-payload-sdk](https://github.com/ps5-payload-dev/sdk).

```
make PS5_PAYLOAD_SDK=/opt/ps5-payload-sdk
```

`xyral-helper.elf` in this folder is the built file that goes into the Toolbox. It holds no secret.

## Testing it

The same code also builds for Linux or WSL, with a pretend fan, browser and power buttons:

```
mkdir -p /tmp/xh
make pc OUT=/tmp/xh TAG=-asan FLAGS="-fsanitize=address,undefined"
make pc OUT=/tmp/xh TAG=-tsan FLAGS="-fsanitize=thread"
python3 test/test.py /tmp/xh
```

`HELPER_PC=/tmp/xh/helper-pc-asan node test/helper.test.mjs <exe> <empty folder>` in the folder above tests it together with the app, and `test/ps5page.test.mjs` uses the page with the keys of a controller.

## Licence

GPL-3.0-or-later, see [LICENSE](LICENSE), because the start-up code of the SDK is. The Toolbox around it is a separate program under the MIT licence.

The fan and power calls were worked out by others. Thanks to the people behind [fan_target](https://github.com/drakmor/fan_target), [ps5-homeassistant](https://github.com/Marice/ps5-homeassistant), [ps5-emc-re](https://github.com/c0w-ar/ps5-emc-re) [PS5_DevLoop](https://github.com/griches/PS5_DevLoop) and the ps5-payload-sdk. No code of theirs is copied here.
