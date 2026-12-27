# Changelog

## v1.0.1

- The Black Ops III Zombies menu downloads and sends on the first try. In v1.0.0 you had to press "Check for updates" first
- Home says when to send the Black Ops III menu: with the game open, at its main menu. It said to close the game
- Menus also download when "Check for updates at start" is turned off
- "Check for updates" reads the menu list again too

## v1.0.0

The first full release. Everything here is new since the beta.

### Payload manager

- **Payload manager** in the Payloads tab. "On your PS5" shows every payload that stays on the console, in the autoloader folders and in Payload Manager, with its version and what runs right now
- Versions are told by the file itself, not by its name. A file the app does not know is shown as unknown, never guessed
- Update one payload or all of them, start and end them, remove them, and put new ones on the PS5
- The app keeps the last three versions of each file it replaces in an autoloader folder, so you can go back
- **Start-up** shows and changes what starts by itself after the jailbreak: the order, the waits in between, and which list the PS5 uses. Comments and lines the app does not know stay as they are
- The start-up list is checked before you save: missing files, no wait after the ELF loader, a build for another firmware, and lists that never get their turn
- Each list you replace is kept on your PC and can be put back

### XyraL Helper

- **XyraL Helper**, our own payload. Start it on Home, and everything below works
- Folders with many small files copy much faster, both ways
- Copy and move on the PS5 itself, also to and from USB and extended storage
- Unpack a `.zip` on the PS5
- Restart the PS5 or turn it off
- Set the fan to a lower temperature. The app never lets the console run hotter than the PS5 wants by itself
- `.pkg` installs show the error code when the PS5 refuses the package
- "Compare every byte" no longer reads each file back over the network when the helper runs
- The app also works without the helper

### Captures, games and search

- **Captures** tab: see your screenshots and clips, HDR ones too, and copy them to your PC
- Install `.pkg` files straight from your PC
- Games show their size, where they are installed and their artwork, and can be sorted by size
- Saves can be copied to your PC by themselves when you close a game
- `Ctrl+K` finds any game, payload, menu, folder or tab
- Files: filter a folder, search in the folders inside it, move things, pin folders, and look at pictures
- Tools: see which games and payloads run and end one that hangs, show a message on the PS5, and open a web page there

### Copies, games and storage

- Copies run in a list of their own: pause, continue, change the order, and see the speed and the time left
- A copy goes on where it stopped, also after a lost connection or when you closed the app
- Big files only get their real name on the PS5 once they are complete, so a half file never looks finished
- Sizes are always checked. "Compare every byte" also reads each copy back
- Start and close games from Home and the Games tab
- Storage, temperatures and rest mode on Home
- Signed files (`eboot.bin`, `.sprx`) are now copied exactly as they are. Before, the file server unpacked them on the way
- The shell no longer shows the serial number of your PS5

## v0.1.0-beta

First beta, for Windows 10 and 11.

- Finds your PS5 on the network and shows its firmware and the game that is running
- Sends `.elf` and `.bin` files, and several in a row with a setup
- Downloads and updates 39 payloads, plus the community list
- XyraLScripts mod menus with a check of your firmware and game version, and sending when the game starts
- File manager, game list and save copies
- Backgrounds and icons for the PS5 home screen, through Home Screen Manager
- Tells you when a new version of the app is out
- Live system log, menu logs in plain words, and a shell
