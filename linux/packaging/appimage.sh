#!/usr/bin/env bash
# Puts everything into one file. Runs in the system of packaging/Dockerfile, see build.sh.
#
# Usage: appimage.sh PROGRAMS FILE
#   PROGRAMS: the folder with mouse-master, AppRun, mouse-masterd and mouse-masterctl
#
# WebKit comes along, for computers that don't have one or an older one. Which libraries are taken where, AppRun decides
# (window/start/src/libraries.rs): whatever the computer has itself is better than what is in here.
set -euo pipefail

programs=$1
image=$2
linux=$(cd "$(dirname "$0")/.." && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
app=$work/app
lib=$app/usr/lib
id=io.github.burakgon.MouseMaster
system=/usr/lib/x86_64-linux-gnu

mkdir -p "$app/usr/bin" "$lib" "$app/usr/share/"{applications,metainfo,mouse-master,glib-2.0/schemas}
install -m 755 "$programs/AppRun" "$app/"
install -m 755 "$programs"/mouse-master{,d,ctl} "$app/usr/bin/"

# What it is ------------------------------------------------------------------------------------------------------------
cp "$linux/data/desktop/$id.desktop" "$app/usr/share/applications/"
version=$(cat "$linux/../VERSION")
date=$(sed -n "s/^## \[$version\] - //p" "$linux/../CHANGELOG.md")
[[ -n "$date" ]] || { echo "CHANGELOG.md says nothing about $version" >&2; exit 1; }
sed "s|<releases/>|<releases><release version=\"$version\" date=\"$date\"/></releases>|" \
  "$linux/data/metainfo/$id.metainfo.xml" >"$app/usr/share/metainfo/$id.metainfo.xml"
for icon in "$linux"/data/icons/*.png; do
  size=$(basename "$icon" .png)
  install -D -m 644 "$icon" "$app/usr/share/icons/hicolor/${size}x$size/apps/$id.png"
done
ln -s "usr/share/applications/$id.desktop" "$app/$id.desktop"
ln -s "usr/share/icons/hicolor/256x256/apps/$id.png" "$app/$id.png"
ln -s "$id.png" "$app/.DirIcon"

# WebKit, and what it needs ----------------------------------------------------------------------------------------------
webkit=$system/webkit2gtk-4.1
own=$lib/x86_64-linux-gnu/webkit2gtk-4.1
mkdir -p "$own/injected-bundle"
cp "$webkit"/WebKit*Process "$own/"
cp "$webkit"/injected-bundle/*.so "$own/injected-bundle/"
# Every computer has these, and what draws for its graphics card only gets on with its own.
never='^(ld-linux.*|lib(c|m|dl|rt|pthread|resolv|util|stdc\+\+|gcc_s|GL|EGL|GLX|GLdispatch|OpenGL|GLESv2|gbm|drm))\.so.*$'
ldd "$programs/mouse-master" "$webkit"/WebKit*Process "$webkit"/injected-bundle/*.so "$system"/gtk-3.0/3.0.0/immodules/im-{wayland,xim}.so |
  awk '$2 == "=>" && $3 ~ /^\// { print $1, $3 }' | sort -u >"$work/libraries"
brought=()
while read -r name path; do
  [[ "$name" =~ $never ]] && continue
  cp -L "$path" "$lib/$name"
  brought+=("$path")
done <"$work/libraries"
# WebKit draws with libGLESv2. Where it is missing, everything is in libGL, which knows the same functions.
cc -shared -nostdlib -Wl,-soname,libGLESv2.so.2 -Wl,--no-as-needed -o "$lib/libGLESv2.so.2" -x c /dev/null -x none -l:libGL.so.1
# It starts its other programs from a fixed place. From now on that begins where it is started from.
sed -i "s|/usr/lib/x86_64-linux-gnu/webkit2gtk-4.1|././/lib/x86_64-linux-gnu/webkit2gtk-4.1|g" "$lib/libwebkit2gtk-4.1.so.0"
pkg-config --modversion webkit2gtk-4.1 >"$app/usr/share/mouse-master/webkit"

# WebKit knows every language and every alphabet of old from ICU, 29 MB of them. The page is in English and in UTF-8: that,
# the times of the world, and how words and lines are broken is what stays.
icu=$(basename "$lib"/libicudata.so.*)
data=icudt${icu##*.}
(
  cd "$work"
  objcopy -O binary --only-section=.rodata "$lib/$icu" "${data}l.dat"
  icupkg -l "${data}l.dat" |
    grep -E '^((curr|lang|region|unit|zone|rbnf|translit|coll)/)?[a-z]{2,3}(_[A-Za-z0-9_]*)?\.res$|\.(cnv|spp|cfu)$|^unames\.icu$' |
    grep -vE '^([a-z]+/)?en(_US|_001)?\.res$' >others.txt
  # What is in it is found by the name that the file has when it is written.
  mkdir less
  icupkg -r others.txt "${data}l.dat" "less/${data}l.dat"
  printf '.section .rodata\n.balign 16\n.globl %s_dat\n.type %s_dat, @object\n%s_dat: .incbin "less/%sl.dat"\n.size %s_dat, . - %s_dat\n' \
    "$data" "$data" "$data" "$data" "$data" "$data" >data.s
  cc -shared -nostdlib -Wl,-soname,"$icu" -o "$lib/$icu" data.s
)

# What GTK looks for in fixed places, if it is the one from here.
cp "$system"/gtk-3.0/3.0.0/immodules/im-{wayland,xim}.so "$lib/"
"$system"/libgtk-3-0/gtk-query-immodules-3.0 "$lib"/im-{wayland,xim}.so | sed "s|$lib/||" >"$app/usr/share/mouse-master/immodules.cache"
glib-compile-schemas --targetdir="$app/usr/share/glib-2.0/schemas" /usr/share/glib-2.0/schemas

# Who made it, and under which licence.
for path in "${brought[@]}"; do
  # The package may know it by where it was before /lib became /usr/lib.
  package=$({ dpkg-query -S "$path" "$(readlink -f "$path")" "/usr$path" "${path#/usr}" 2>/dev/null || true; } | awk -F : 'NR == 1 { print $1 }')
  [[ -n "$package" ]] || { echo "Nobody knows where $path is from" >&2; exit 1; }
  install -D -m 644 "/usr/share/doc/$package/copyright" "$app/usr/share/doc/$package/copyright"
done
install -D -m 644 "$linux/../LICENSE" "$app/usr/share/doc/mouse-master/copyright"

# Whether everything is there ----------------------------------------------------------------------------------------------
missing=$(for file in "$lib"/*.so*; do
  LD_LIBRARY_PATH=$lib ldd "$file" 2>/dev/null | awk -v f="$(basename "$file")" '/not found/ { print f " needs " $1 }'
done | sort -u)
[[ -z "$missing" ]] || { echo "$missing" >&2; exit 1; }

# One file ------------------------------------------------------------------------------------------------------------------
# The program at its beginning, which makes what follows it a folder.
RUNTIME=20251108
RUNTIME_SHA256=2fca8b443c92510f1483a883f60061ad09b46b978b2631c807cd873a47ec260d
runtime=${CACHE:-$work}/runtime-$RUNTIME
if [[ ! -e "$runtime" ]]; then
  curl -fsSL --retry 5 --retry-all-errors -o "$runtime" "https://github.com/AppImage/type2-runtime/releases/download/$RUNTIME/runtime-x86_64"
fi
echo "$RUNTIME_SHA256  $runtime" | sha256sum --check --quiet
mksquashfs "$app" "$work/files" -root-owned -noappend -no-progress -quiet -no-xattrs -comp zstd -Xcompression-level "${LEVEL:-19}" -b "${BLOCK:-256K}"
cat "$runtime" "$work/files" >"$image.new"
chmod 755 "$image.new"
mv "$image.new" "$image"
