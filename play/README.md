# XyraL Play

Remote play for the [XyraL Toolbox](../README.md): it links with a PS5 on your own network, receives its picture and sound, and sends what you press.

It is a program of its own. The Toolbox carries the built file, starts it hidden and talks to it through its standard input and output. No port is open on your PC, and the keys of your PS5 are never on a command line. How the two talk is written at the top of [src/main.rs](src/main.rs).

## What it does

- Links with the PS5 by its 8 digit code, wakes it from rest mode, and starts a session
- Gives the picture (H.264 or H.265) and sound (Opus) on as they come. The Toolbox decodes them
- Sends the controller, the touchpad and motion, and gets the rumble back
- Repairs lost packets where it can, and asks for a new picture where it can't
- Ends the session properly when you stop, and also when the Toolbox closes

It only works inside your own network, and with a PS5 that you can sign in to. It doesn't need the jailbreak itself, and it leaves the PS5's software alone.

## Building it

You need [Rust](https://rustup.rs).

```
cargo build --release
cargo test
```

Copy `xyral-play.exe` from the build folder into this folder. The Toolbox build puts it in the app. `node ../test/play.test.mjs <xyral-play.exe>` tries it against a pretend PS5 on your PC.

## Where it comes from

Most of this program is the work of others, and it exists thanks to them:

- **[chiaki-ng](https://github.com/chiaki-ng/chiaki-ng)** and **Chiaki** by Florian Märkl, Street Pea and the other authors, who worked out how remote play works. AGPL-3.0 only
- **[PS5Upload](https://github.com/phantomptr/ps5upload)** by phantomptr, whose Rust version of it this program is made from (commit `02791cb`). GPL-3.0, with the parts that come from chiaki-ng under AGPL-3.0
- **[playactor](https://github.com/dhleong/playactor)** by Daniel Leong, for how a console is found and woken. ISC
- **[ps5-wake](https://github.com/iharosi/ps5-wake)**, for the message that wakes a PS5. GPL-3.0
- The Rust libraries in [licenses/rust-libraries.txt](licenses/rust-libraries.txt)

What is new here: the program around it (`main.rs`, `glue.rs`), changes to fit the Toolbox, and the tests.

## Licence

AGPL-3.0 only, see [LICENSE](LICENSE). This folder is the full source of the file in the app. The rest of the Toolbox is a separate program under the MIT licence.

Not affiliated with Sony. PS5 is a trademark of Sony Interactive Entertainment.
