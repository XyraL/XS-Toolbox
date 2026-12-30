# Changelog

## v1.4.0

### Themes for the whole PS5

- **A new Themes tab**, in place of Looks: colours, backgrounds with a picture or a video, the game row, the frame, the top bar, text, menus, Settings, and what the page of a game shows
- **You see it before it goes over**, on Home, in the Options menu, on a game page and in Settings. Click anything on the picture to change it
- One click paints everything in two colours. Undo with `Ctrl+Z`
- Comes with Iced Out, Vice Nights and Liquid Chrome. Opens and saves `.ztheme` files
- The theme tool on the PS5 is XyraL Themes, a modified version of ZhiThemes by Zhi. On firmware 14.00 and newer it looks first, and stops when the PS5 hides the code it needs
- **Something went wrong?** fetches the tool's log and explains it
- Backgrounds and icons for one game are now under **Behind one game**

### XyraL on the PS5 itself

- **A page that opens on your PS5**, made for the controller: mod menus, the community, your saves and your payloads
- Sends a menu right away, or when its game starts. No PC needed while you use it
- Open it from Home, or start it without a PC with `xyral-ps5.elf`
- Can put an icon on the home screen

### Save slots

- **Keep several saves of one game on the PS5** and switch between them, in the app or on the PS5
- The save you have now is kept first, each time you load another one
- Refuses while the game runs, and never deletes a save file

### Changed

- You can give the save copies on your PC a name
- On the Games page, messages no longer cover the buttons of a game
- Putting a copy back no longer deletes save files that came later, and it stops before changing anything if the PS5 lacks a file of that copy
- The XyraL Helper is now version 0.5. The app offers to update it

## v1.3.0

### Community

- **A new tab with everything members shared on [xyralscripts.dev](https://xyralscripts.dev/community)** and XyraL approved
- One button downloads it and sends it to your PS5, installs a `.pkg`, or adds a theme to the app. Other files are saved on your PC
- Shows if it is made for your firmware, if XyraL tried it, and how many people it worked for on which firmware
- Search, sort, and pick a type or only what fits your firmware. `Ctrl+K` finds uploads too
- A file is only kept when it is the one that was approved
- Tells you when an upload you downloaded has an update

### Changed

- The public list in **Payloads** was called community list. It is now called **Public list**

## v1.2.1

- The Discord status works without an app ID of your own
- The app finds the running game through the shell or the file server. v1.2.0 and older could miss it
- Microsoft Defender started to block this version as `Wacatac.C!ml` on 2026-12-27. It is a false alarm, see the notes of v1.3.0. Use v1.3.0 instead

## v1.2.0

- **Your own themes**, with your colours and a background picture
- **Add-ons:** themes, payload lists and menus in one file
- **Discord status** with the game that runs on your PS5
- The GTA 6 menu is accepted on V2 and V3, firmware 14.40 to 14.42

## v1.1.0

### Remote play, built in

- **Play your PS5 on your PC**, inside the app. Nothing else to install
- Link once: with the new XyraL Helper the app does it for you, or you type the code from the PS5's settings
- Controller, keyboard, on-screen buttons and the mouse as the touchpad, with rumble
- Whole screen, a small window in the corner, pictures, recordings, and a choice of quality up to 1080p
- Wakes the PS5 from rest mode, also from Home
- Says so when the PS5 sends black because an app like YouTube does not allow Remote Play, with a button to the home screen
- For your own network. It is based on [chiaki-ng](https://github.com/chiaki-ng/chiaki-ng) and [PS5Upload](https://github.com/phantomptr/ps5upload), thank you

### A better layout

- The tabs are at the side, in groups. Settings can put them back along the top
- **Tools** shows a card for each tool, and each one has its own page

### New tools

- **Live folder:** pick a folder you work in. Each time you save, what changed is on the PS5. It can also send your payload again after each build
- **Crash catcher:** keeps the last lines of the PS5's log when something crashes, with the time, the game and what you sent before. Serial numbers are taken out
- **Console health:** the temperatures as a chart, and how long you played each game. Both are only counted while the app is open
- **What takes the room:** every game, folder and file on the PS5 and its drives, the biggest first
- **Move the Toolbox:** take your settings and setups to another PC
- When all copies are done, the PS5 can go to rest mode or turn off

### Packages

- **Join `.pkg` pieces:** big PS4 packages often come as `NAME_0.pkg`, `NAME_1.pkg` and so on. The app joins them into one file and never changes the pieces
- **Install straight from the pieces**, without joining them first and without extra room on your PC
- The app shows which pieces are missing or not completely downloaded, before anything goes to the PS5
- **Package check:** before an install you see the game, its version and its picture, and a warning when a package is for another copy of your game, is not newer, or stops one of our menus from loading

### Also new

- **Delete screenshots and clips** from the PS5, one or many, with a copy on your PC first if you want. They also leave the PS5's gallery. This needs the new XyraL Helper 0.4, which the app starts for you
- **kstuff-ng 14.xx (ElKerninoStuff)** is in the list, and a `kstuff.elf` on firmware 14 is no longer called kstuff-lite
- Enter no longer confirms something that can't be undone
- Rows in Files stay where they are when you pick one
- The GTA 6 menu knows both setups it was tested with: `PPSA01547` 01.003.001 on 14.40, and `PPSA38500` 01.002.001 on 14.42
- Play time, save copies and the crash catcher go on while the window is minimized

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
