"""Run one Python regression in its own session, including unmodified baseline launchers."""
import os
from pathlib import Path
import signal
import subprocess
import sys


def run(name):
    if not name.isidentifier():
        raise ValueError("Invalid fixture name")
    path = Path("tests") / (name + ".py")
    with subprocess.Popen([sys.executable, str(path)], start_new_session=True) as proc:
        try:
            return proc.wait(timeout=600)
        finally:
            # check_output can kill a launcher while leaving its JVM behind.
            try:
                os.killpg(proc.pid, signal.SIGKILL)
            except ProcessLookupError:
                pass


if __name__ == "__main__":
    sys.exit(run(sys.argv[1]))
