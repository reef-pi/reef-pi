"""SSH launcher for explicitly authorized installed controllers."""
import argparse
import http.cookiejar
import ipaddress
import json
import os
from pathlib import Path
import re
import shlex
import subprocess
import sys
import urllib.request
from workload import validate

HERE = Path(__file__).resolve().parent


def ssh(host):
    address = ipaddress.IPv4Address(host["address"])
    if not address.is_private or address.is_loopback or address.is_link_local:
        raise ValueError("lab LAN only")
    if host.get("disposable") is not True or not re.fullmatch("[a-z_][a-z0-9_-]*", host["user"]):
        raise ValueError("not allowlisted")
    alias = host.get("alias", str(address))
    if not re.fullmatch(r"[A-Za-z0-9.-]+", alias):
        raise ValueError("invalid pin alias")
    options = ["BatchMode=yes", "StrictHostKeyChecking=yes", "UpdateHostKeys=no",
               "IdentitiesOnly=yes", "IdentityAgent=none", "ControlPath=none",
               "PreferredAuthentications=publickey", "GlobalKnownHostsFile=/dev/null",
               "ConnectTimeout=6", "HostKeyAlias="+alias,
               "UserKnownHostsFile="+str(Path(host["pins"]).expanduser().resolve())]
    return (["ssh", "-F", "/dev/null", "-i", str(Path(host["key"]).expanduser())]
            + ["-o"+v for v in options] + [host["user"]+"@"+str(address)])


def session(host):
    jar = Path(host["jar"]).expanduser()
    if jar.stat().st_mode & 0o077 or jar.is_symlink() or jar.stat().st_uid != os.getuid():
        raise ValueError("private session file required")
    cookies = http.cookiejar.MozillaCookieJar(str(jar))
    cookies.load(ignore_discard=True)
    req = urllib.request.Request("http://"+host["address"]+"/api/me")
    cookies.add_cookie_header(req)
    cookie = req.get_header("Cookie")
    if not cookie:
        raise ValueError("no valid session for this address")
    return cookie


def launch(host, profile, stop):
    args = ssh(host)
    # Deliver only these reviewed modules on stdin. No remote package installation.
    src = {name: (HERE/(name+".py")).read_text() for name in ("workload", "observe", "worker")}
    boot = (HERE/"remote.py").read_text()
    cmd = "python3 -I -B -u -c " + shlex.quote(boot)
    with subprocess.Popen(args+[cmd], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                          text=True) as proc:
        expected = {k: host[k] for k in ("model", "arch", "version")}
        if json.loads(proc.stdout.readline()) != expected:
            raise ValueError("board identity mismatch")
        proc.stdin.write(json.dumps([src, session(host), profile, stop])+"\n")
        proc.stdin.flush()
        for line in proc.stdout:
            print(line, end="", flush=True)
        if proc.wait():
            raise RuntimeError("native worker failed")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("inventory", type=Path)
    parser.add_argument("profile", type=Path)
    action = parser.add_mutually_exclusive_group()
    action.add_argument("--apply", action="store_true")
    action.add_argument("--stop", action="store_true")
    args = parser.parse_args()
    profile = json.loads(args.profile.read_text())
    validate(profile)
    hosts = json.loads(args.inventory.read_text())
    if not hosts or len({h["address"] for h in hosts}) != len(hosts):
        raise ValueError("expected distinct boards")
    failures = 0
    for index, host in enumerate(hosts):
        try:
            ssh(host)
            print(json.dumps(dict(board=index, profile=profile, dry_run=not (args.apply or args.stop))), flush=True)
            if args.apply or args.stop:
                launch(host, profile, args.stop)
        except Exception as err:
            failures += 1
            print(json.dumps(dict(board=index, failed=type(err).__name__)), flush=True)
    return int(bool(failures))


if __name__ == "__main__":
    sys.exit(main())
