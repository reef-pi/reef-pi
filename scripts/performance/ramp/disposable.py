"""Run against the lab's already started loopback fixture only."""
import argparse
import http.cookiejar
import json
import os
from pathlib import Path
import subprocess
import urllib.request

from worker import API, execute


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("pid", type=int)
    parser.add_argument("profile", type=Path)
    parser.add_argument("--apply", action="store_true")
    args = parser.parse_args()
    profile = json.loads(args.profile.read_text())
    if not args.apply:
        print("dry run")
        return
    listener = subprocess.check_output(["ss", "-Hltnp", "sport", "=", ":19346"], text=True)
    if (len(listener.splitlines()) != 1 or f"pid={args.pid}," not in listener
            or listener.split()[3] != "127.0.0.1:19346"):
        raise RuntimeError("listener mismatch")
    jar = Path("jar")
    if jar.stat().st_mode & 0o077 or jar.stat().st_uid != os.getuid() or jar.is_symlink():
        raise RuntimeError("use private fixture directory")
    cookies = http.cookiejar.MozillaCookieJar("jar")
    cookies.load(ignore_discard=True)
    req = urllib.request.Request("http://127.0.0.1:19346/api/me")
    cookies.add_cookie_header(req)
    api = API(19346, req.get_header("Cookie"))
    settings = api("settings")
    if settings.get("name") != "Fleet 3452" or settings["capabilities"]["dev_mode"] is not True:
        raise RuntimeError("wrong fixture")
    execute(api, profile, args.pid, Path.cwd()/"state")


if __name__ == "__main__":
    main()
