"""Pass only browser dependencies to Playwright, including system-wide Chrome on Windows."""
import os


def browser_environment(visible=True):
    keys = {
        "PATH", "HOME", "USER", "LANG", "TMPDIR", "USERPROFILE", "APPDATA", "LOCALAPPDATA",
        "SYSTEMROOT", "WINDIR", "COMSPEC", "PATHEXT", "TEMP", "TMP",
        "PROGRAMFILES", "PROGRAMFILES(X86)", "PROGRAMW6432",
    }
    if visible:
        keys.update(("DISPLAY", "XAUTHORITY", "WAYLAND_DISPLAY", "XDG_RUNTIME_DIR",
                     "DBUS_SESSION_BUS_ADDRESS"))
    return {k: v for k, v in os.environ.items() if k.upper() in keys}
