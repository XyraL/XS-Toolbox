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

It stays until the console restarts. Nothing is installed.

## What it will not do

- **Listen to strangers.** The Toolbox writes a secret of its own into the file before it sends it. Without that secret the helper does not start, and nobody else on the network can use it. The connection itself is not encrypted, so use it on your home network only.
- **Change the system.** It only writes in `/data`, on USB drives and on extended storage, and it does not follow links out of there. Screenshots and clips are the one exception, and those are deleted by the PS5 itself.
- **Make the console hotter.** A fan target above the PS5's own is refused. When the helper stops, the PS5 gets its own target back.
- **Leave half files.** Everything has another name until it is complete.

## Building it

You need the [ps5-payload-sdk](https://github.com/ps5-payload-dev/sdk).

```
make PS5_PAYLOAD_SDK=/opt/ps5-payload-sdk
```

`xyral-helper.elf` in this folder is the built file that goes into the Toolbox. It holds no secret, so it does nothing when you send it by hand.

## Testing it

The same code also builds for Linux or WSL, with a pretend fan and pretend power buttons:

```
mkdir -p /tmp/xh
make pc OUT=/tmp/xh TAG=-asan FLAGS="-fsanitize=address,undefined"
make pc OUT=/tmp/xh TAG=-tsan FLAGS="-fsanitize=thread"
python3 test/test.py /tmp/xh
```

`HELPER_PC=/tmp/xh/helper-pc-asan node test/helper.test.mjs <exe> <empty folder>` in the folder above tests it together with the app.

## Licence

GPL-3.0-or-later, see [LICENSE](LICENSE), because the start-up code of the SDK is. The Toolbox around it is a separate program under the MIT licence.

The fan and power calls were worked out by others. Thanks to the people behind [fan_target](https://github.com/drakmor/fan_target), [ps5-homeassistant](https://github.com/Marice/ps5-homeassistant), [ps5-emc-re](https://github.com/c0w-ar/ps5-emc-re) [PS5_DevLoop](https://github.com/griches/PS5_DevLoop) and the ps5-payload-sdk. No code of theirs is copied here.
