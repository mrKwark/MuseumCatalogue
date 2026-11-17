"""Exercise the real CLI in PTYs. Synthetic secrets arrive via stdin, never argv."""
import errno
import json
import os
import pty
import select
import subprocess
import sys
import termios
import time

plans = json.load(sys.stdin)
children = []
try:
    for plan in plans:
        master, slave = pty.openpty()
        # Start from an echoing terminal to detect password-prompt echo regressions.
        original = termios.tcgetattr(slave)
        env = dict(os.environ, MUSEUM_DB_FILE=plan["database"])
        proc = subprocess.Popen([os.environ.get("NODE_BINARY", "node"), "scripts/admin-init.mjs", *plan.get("args", [])],
                                stdin=slave, stdout=slave, stderr=slave, env=env, close_fds=True)
        children.append(dict(proc=proc, master=master, slave=slave, original=original,
                             plan=plan, output=b"", step=0, offset=0, finished=False))
    deadline = time.monotonic() + 20
    while not all(c["finished"] for c in children):
        if time.monotonic() > deadline:
            raise RuntimeError("CLI PTY test timed out")
        for c in children:
            if c["finished"]:
                continue
            if select.select([c["master"]], [], [], 0.01)[0]:
                try:
                    chunk = os.read(c["master"], 65536)
                except OSError as error:
                    if error.errno != errno.EIO:
                        raise
                    chunk = b""
                c["output"] += chunk
            steps = c["plan"].get("steps", [])
            if c["step"] < len(steps):
                step = steps[c["step"]]
                if step["prompt"].encode() in c["output"][c["offset"]:]:
                    # Both independent CLI processes must reach confirmation before
                    # either receives it, forcing competition for the write lock.
                    ready = not step.get("barrier") or all(
                        x["step"] == len(x["plan"]["steps"]) - 1
                        and x["plan"]["steps"][-1]["prompt"].encode() in x["output"][x["offset"]:]
                        for x in children)
                    if ready:
                        targets = children if step.get("barrier") else [c]
                        for x in targets:
                            answer = x["plan"]["steps"][x["step"]]["answer"]
                            x["offset"] = len(x["output"])
                            os.write(x["master"], answer.encode())
                            x["step"] += 1
            if c["proc"].poll() is not None:
                while select.select([c["master"]], [], [], 0)[0]:
                    try:
                        chunk = os.read(c["master"], 65536)
                    except OSError:
                        break
                    if not chunk:
                        break
                    c["output"] += chunk
                c["finished"] = True
    results = []
    for c in children:
        restored = termios.tcgetattr(c["slave"])
        results.append(dict(code=c["proc"].returncode, output=c["output"].decode(errors="replace"),
                            terminal_restored=restored == c["original"], steps=c["step"]))
    json.dump(results, sys.stdout)
finally:
    for c in children:
        if c["proc"].poll() is None:
            c["proc"].kill()
            c["proc"].wait()
        os.close(c["master"])
        os.close(c["slave"])
