#!/usr/bin/env bash
# Opens the file as somebody would who has just downloaded it, on systems that have never seen it, with systemd and a
# screen that nobody looks at. It has to show something, to settle in, to come forward when it is opened again, and to
# leave nothing behind when it is told to go. Needs docker.
#
#   packaging/starts.sh FILE [NEWER]
#   packaging/starts.sh systems          only makes the systems, which takes longest and can be done before
#
# NEWER: a later version with its signature beside it (NEWER.sig), both as packaging/updates.sh makes them. FILE has to
# find it and to become it: on some by itself, where no window is open, and on the others because somebody asks for it in
# an open window. Both ways are tried with the WebKit from the file and with that of the system.
# SYSTEMS="fedora archlinux" only tries these. PICTURES=folder keeps what was seen. CPUS=8 is for all of them together.
set -euo pipefail

# In the system -----------------------------------------------------------------------------------------------------------------

id=io.github.burakgon.MouseMaster
home=$HOME/.local/bin/mouse-master

ok() { echo "  ✓ $*"; }
fail() {
  echo "  ✗ $*"
  sed 's/^/    /' /tmp/log | tail -40
  journalctl --user -u mouse-master -n 20 --no-pager 2>/dev/null | sed 's/^/    /' || true
  exit 1
}
# Waits until something is as it should be: SECONDS COMMAND…
within() {
  local end=$((SECONDS + $1))
  shift
  until "$@" >/dev/null 2>&1; do
    ((SECONDS < end)) || return 1
    sleep 0.05
  done
}
# Every program has one more window, of 10 x 10, that is never shown.
windows() { xwininfo -root -tree | grep "\"Mouse Master\": (\"$id\"" | grep -vc " 10x10+" || true; }
is_open() { [[ $(windows) == 1 ]]; }
is_closed() { [[ $(windows) == 0 ]]; }
page_is_there() { grep -q "The page is there" /tmp/log; }
is_let_go() { ! grep -q '/\.mount_' /proc/mounts; }
# How much of the page is bright, in thousandths. It is dark, so where nothing is drawn this is 0.
bright() {
  import -window root /tmp/picture.png
  convert /tmp/picture.png -crop 1080x720+100+130 -colorspace gray -threshold 40% -format '%[fx:round(1000*mean)]' info: 2>/dev/null
}
is_drawn() { (($(bright) > 5)); }
# Glass has thousands of greys. Words on a dark ground have some hundreds.
is_glass() {
  import -window root /tmp/picture.png
  (($(convert /tmp/picture.png -format %k info: 2>/dev/null) > 4000))
}
service() { systemctl --user "$@" mouse-master.service; }
# Whatever the window may ask the service for.
say() { busctl --user call $id.Daemon /io/github/burakgon/MouseMaster/Daemon $id.Daemon2 Say s "{\"cmd\":\"$1\"}"; }
runs() { [[ $("$home" --version) == "mouse-master $1" && $(systemctl --user show -P MainPID mouse-master) != 0 && $(say state) == *"\\\"agentVersion\\\":\\\"$1\\\""* ]]; }
# Whoever has the libraries that come along, and isn't the window or its WebKit. Other programs don't run with them.
strangers() {
  local process
  for process in /proc/[0-9]*; do
    grep -qsz '^LD_LIBRARY_PATH=.*mouse-master' "$process/environ" || continue
    [[ $(readlink "$process/exe") == /tmp/.mount_* ]] || tr '\0' ' ' <"$process/cmdline"
  done
  systemctl --user show-environment | grep '^LD_LIBRARY_PATH=' || true
}
# Answers one question like GitHub does, about the newer version.
serve() {
  local path file line
  read -r _ path _
  while read -r line && [[ $line != $'\r' ]]; do :; done
  case $path in
    /newest) file=/tmp/newest ;;
    /file) file=/newer ;;
    /signature) file=/newer.sig ;;
    *) printf 'HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\n\r\n' && return ;;
  esac
  printf 'HTTP/1.1 200 OK\r\nConnection: close\r\nContent-Length: %s\r\n\r\n' "$(stat -c %s $file)"
  cat $file
}
# Every file in the home folder but what graphics, fonts and GTK keep there for each program, and every folder of ours.
things() {
  cd && find . \( -path './.cache/mesa*' -o -path ./.cache/fontconfig -o -path ./.cache/openbox -o -path ./.config/glib-2.0 \) -prune \
    -o \( ! -type d -o -iname '*mouse*master*' \) -print | sort
}

inside() {
  local system=$1
  export DISPLAY=:7
  Xvfb :7 -screen 0 1280x900x24 >/dev/null 2>&1 &
  within 5 xwininfo -root || fail "There is no screen"
  openbox >/dev/null 2>&1 &
  mkdir -p ~/Downloads
  things >/tmp/before
  touch /tmp/log
  local newer=
  if [[ -e /newer ]]; then
    newer=$(sed -n 's/^trusted comment: Mouse Master //p' /newer.sig)
    printf '{"tag_name":"v%s","html_url":"https://github.com","body":"","assets":[{"name":"%s","size":%s,"browser_download_url":"%s"},{"name":"%s.sig","browser_download_url":"%s"}]}' \
      "$newer" Mouse-Master-x86_64.AppImage "$(stat -c %s /newer)" http://127.0.0.1:8123/file Mouse-Master-x86_64.AppImage http://127.0.0.1:8123/signature >/tmp/newest
    systemd-socket-activate --listen=127.0.0.1:8123 --accept --inetd "$0" serve 2>/dev/null &
    systemctl --user set-environment MOUSE_MASTER_FEED=http://127.0.0.1:8123/newest
  fi

  local file=~/Downloads/Mouse-Master-x86_64.AppImage begun
  cp /file "$file"
  chmod +x "$file"
  begun=$(date +%s%N)
  "$file" >>/tmp/log 2>&1 &
  within 20 is_open || fail "No window opens"
  ok "a window after $((($(date +%s%N) - begun) / 1000000)) ms"
  within 60 page_is_there || fail "The page doesn't come"
  ok "$(sed -n 's/^The page is there/the page/p' /tmp/log)"

  within 15 service is-active || fail "The service doesn't run"
  service is-enabled >/dev/null || fail "It doesn't start at login"
  [[ $(sha256sum </file) == "$(sha256sum <"$home")" ]] || fail "It isn't in ~/.local/bin"
  grep -q "^Exec=\"$home\"$" ~/.local/share/applications/$id.desktop || fail "It isn't in the menu"
  [[ $("$home" --version) == "mouse-master "* && $(~/.local/bin/mouse-masterctl --version) == "mouse-masterctl "* ]] || fail "It doesn't know its version"
  ok "settled in: $("$home" --version), the service runs and starts at login"

  within 5 is_drawn || fail "There is nothing to see"
  ok "something to see: $(bright) of 1000 parts are bright"

  begun=$(date +%s%N)
  "$home" --show settings || fail "Opened again it fails"
  is_open || fail "Opened again there are $(windows) windows"
  ok "opened again, the same window comes forward after $((($(date +%s%N) - begun) / 1000000)) ms"

  if [[ -n $newer ]]; then
    begun=$SECONDS
    if [[ $system == ubuntu:22.04 || $system == fedora ]]; then
      pkill -f /usr/bin/mouse-master
      within 90 runs "$newer" || fail "It doesn't become $newer by itself"
      ok "it is $newer after $((SECONDS - begun)) s, by itself"
      "$home" >/tmp/log 2>&1 &
    else
      : >/tmp/log
      say install-update >/dev/null || fail "It can't be asked for $newer"
      within 60 runs "$newer" || fail "It doesn't become $newer"
      ok "it is $newer after $((SECONDS - begun)) s, asked for in the window"
    fi
    within 30 page_is_there || fail "The window of $newer doesn't come"
    is_open || fail "There are $(windows) windows of $newer"
    ok "and so is the window"
  fi
  [[ -z $(strangers) ]] || fail "It hands its libraries on: $(strangers)"

  # The graphics of a new system with the WebKit from the file: that is what goes wrong first. Without a graphics card it
  # takes long, so it is done once, and in a small window.
  if [[ $system == ubuntu:26.04 ]]; then
    pkill -f /usr/bin/mouse-master
    within 5 is_closed || fail "It doesn't close"
    service stop
    ~/.local/share/mouse-master/bin/mouse-masterd --demo >/dev/null 2>&1 &
    echo "640 600" >~/.local/state/mouse-master/window
    begun=$SECONDS
    MOUSE_MASTER_LIGHT=1 "$home" >/tmp/log 2>&1 &
    within 90 is_glass || fail "There is no mouse of glass"
    ok "a mouse of glass after $((SECONDS - begun)) s, drawn without a graphics card"
  fi

  "$home" --remove >/dev/null || fail "It doesn't go"
  within 5 is_closed || fail "The window is still open"
  service is-active >/dev/null && fail "The service still runs"
  rm "$file"
  within 5 is_let_go || fail "The file stays mounted: $(grep '/\.mount_' /proc/mounts)"
  things >/tmp/after
  local left
  left=$(comm -13 /tmp/before /tmp/after | grep -v '^\./\.config/mouse-master' || true)
  [[ -z $left ]] || fail "It leaves something behind: $left"
  ok "gone, and only the settings are left"
}

case ${1:-} in
  inside) inside "$2" && exit ;;
  serve) serve && exit ;;
esac

# Outside of it -------------------------------------------------------------------------------------------------------------------

[[ ${1:-} == systems || -e ${1:-} ]] || { sed -n '2,/^set/s/^# \{0,1\}//p' "$0"; exit 1; }
systems=${SYSTEMS:-ubuntu:22.04 ubuntu:26.04 fedora archlinux}
share=${CPUS:+$(LC_ALL=C awk "BEGIN { print $CPUS / $(wc -w <<<"$systems") }")}

# What a desktop has at least: only Fedora and Arch have a WebKit of their own here, and Ubuntu doesn't even have GTK.
system() {
  case $1 in
    ubuntu*) echo "RUN export DEBIAN_FRONTEND=noninteractive && apt-get update -q && apt-get install -y -q --no-install-recommends \
      systemd systemd-sysv dbus-user-session libpam-systemd fuse3 xvfb x11-utils imagemagick openbox libgl1 libegl1 libegl-mesa0 libgl1-mesa-dri libgbm1 fonts-dejavu-core" ;;
    fedora*) echo "RUN dnf install -y -q --setopt=install_weak_deps=False systemd systemd-pam dbus-broker procps-ng fuse3 xorg-x11-server-Xvfb xwininfo ImageMagick openbox \
      mesa-dri-drivers mesa-libEGL mesa-libGL mesa-libgbm google-noto-sans-fonts gtk3 webkit2gtk4.1" ;;
    arch*) echo "RUN pacman -Syu --noconfirm --needed systemd dbus-broker-units fuse3 xorg-server-xvfb xorg-xwininfo imagemagick openbox mesa noto-fonts gtk3 webkit2gtk-4.1" ;;
  esac
}

# Nothing is made twice, also if two ask for it at the same time.
make() {
  { echo "FROM $1"; system "$1"; echo 'RUN useradd -m -s /bin/bash -u 1234 ada && mkdir -p /var/lib/systemd/linger && touch /var/lib/systemd/linger/ada'; } |
    docker build -q -t "mouse-master-starts:${1//:/-}" - >/dev/null
}

if [[ $1 == systems ]]; then
  for system in $systems; do make "$system" & done
  wait
  exit
fi

file=$(realpath "$1")
newer=()
[[ -z ${2:-} ]] || newer=(-v "$(realpath "$2"):/newer:ro" -v "$(realpath "$2").sig:/newer.sig:ro")
script=$(realpath "$0")

try() {
  local name=mouse-master-starts-${1//[:.]/-} image=mouse-master-starts:${1//:/-}
  make "$1"
  docker rm -f "$name" >/dev/null 2>&1 || true
  # A computer of its own as far as it can tell, that may mount the file, and nothing else.
  docker run -d --name "$name" ${share:+--cpus "$share"} --cgroupns private --security-opt writable-cgroups=true \
    --device /dev/fuse --cap-add SYS_ADMIN --security-opt apparmor=unconfined --tmpfs /run --tmpfs /tmp:exec \
    -v "$file:/file:ro" -v "$script:/starts.sh:ro" "${newer[@]}" "$image" /sbin/init >/dev/null
  local as_ada=(docker exec -u ada -w /home/ada -e HOME=/home/ada -e XDG_RUNTIME_DIR=/run/user/1234 -e DBUS_SESSION_BUS_ADDRESS=unix:path=/run/user/1234/bus "$name")
  local code=0
  for _ in $(seq 100); do "${as_ada[@]}" systemctl --user is-system-running >/dev/null 2>&1 && break; sleep 0.1; done
  "${as_ada[@]}" /starts.sh inside "$1" || code=1
  [[ -z ${PICTURES:-} ]] || docker exec "$name" cat /tmp/picture.png >"$PICTURES/${1//[:.]/-}.png" 2>/dev/null || true
  docker rm -f "$name" >/dev/null
  return $code
}

logs=$(mktemp -d)
trap 'rm -rf "$logs"' EXIT
pids=()
for system in $systems; do
  try "$system" >"$logs/${system//:/-}" 2>&1 &
  pids+=($!)
done
wrong=0
i=0
for system in $systems; do
  wait "${pids[$i]}" || wrong=1
  echo "$system"
  cat "$logs/${system//:/-}"
  i=$((i + 1))
done
exit $wrong
