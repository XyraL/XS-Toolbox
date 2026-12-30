#!/bin/bash
# Builds XyraL-Themes.elf. Run it inside the unpacked XyraL-Themes-source folder, on Linux, with LLVM 18, CMake, Ninja and Python 3.
# PS5_PAYLOAD_SDK is a PS5 payload SDK that knows firmware 14.00 to 14.42.
set -e
: "${PS5_PAYLOAD_SDK:?set it to the folder of the PS5 payload SDK}"
export PS5_PAYLOAD_SDK PATH="$PS5_PAYLOAD_SDK/bin:/usr/lib/llvm-18/bin:$PATH" LLVM_CONFIG="${LLVM_CONFIG:-/usr/lib/llvm-18/bin/llvm-config}"
include=src/source/shellui/include
python3 theme/make_factory.py theme/theme.js theme/theme_factory.js
python3 theme/gen_theme_header.py theme/theme_factory.js $include/theme_default_js.hpp kThemeDefaultJs
python3 theme/gen_theme_header.py theme/editor.html $include/theme_web_page.hpp kThemeWebPage
python3 theme/gen_particles_header.py theme/particles $include/zt_particle_textures.hpp
prospero-cmake -G Ninja -S src/source -B src/build -DCMAKE_BUILD_TYPE=Release -DRSVG_CONVERT_EXECUTABLE=/bin/false
ninja -C src/build zhithemes
ls -la src/build/bin/XyraL-Themes.elf
