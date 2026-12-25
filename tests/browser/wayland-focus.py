"""Optional GNOME Wayland check. Only this marker should request focus."""
import os
from pathlib import Path
import subprocess
import time

import gi

gi.require_version("Gtk", "4.0")
gi.require_version("Gdk", "4.0")
from gi.repository import Gdk, GLib, Gtk

if not os.getenv("WAYLAND_DISPLAY") or os.getenv("GDK_BACKEND") != "wayland":
    raise SystemExit("Run inside a Wayland session with GDK_BACKEND=wayland")

root = Path(__file__).resolve().parents[2]
fixture = (root / "tests/fixtures/browser.html").as_uri()
marker = Gtk.Window(title="Headless Chrome focus check")
marker.set_child(Gtk.Label(label="Checking keyboard focus… Please leave this window active."))
marker.set_default_size(480, 140)
marker.present()
surface = marker.get_surface()
loop = GLib.MainLoop()
started = time.monotonic()
runner = None
lost_focus = False


def focused():
    return bool(surface.get_state() & Gdk.ToplevelState.FOCUSED)


def state_changed(*_):
    global lost_focus
    if runner is not None and not focused():
        lost_focus = True


def check():
    global runner
    if runner is None:
        if focused():
            runner = subprocess.Popen([
                "node", "scripts/chrome-devtools-runner.js", "--headless",
                f'open "{fixture}" then new tab "{fixture}#second" then type "Login ID" demo '
                f'then click 送信 then switch tab "{fixture}" then expect title Runner検証',
            ], cwd=root)
        elif time.monotonic() - started > 10:
            loop.quit()
    elif runner.poll() is not None or time.monotonic() - started > 60:
        loop.quit()
    return True


surface.connect("notify::state", state_changed)
marker.connect("close-request", lambda *_: loop.quit())
GLib.timeout_add(100, check)
try:
    loop.run()
finally:
    if runner is not None and runner.poll() is None:
        runner.terminate()
        runner.wait(timeout=5)
if runner is None:
    raise SystemExit("Marker never received focus")
if runner.returncode or lost_focus or not focused():
    raise SystemExit(f"runner exit={runner.returncode}, marker lost focus={lost_focus}")
print("PASS: marker stayed focused throughout the headless run")
