"""Read-only backend observation under the caller's production release lock."""
import argparse
import base64
import json
from pathlib import Path
import re
import sys
from cohost import deliver


def parameters(base, target):
    if not re.fullmatch(r"[a-f0-9]{40}", base) or not re.fullmatch(r"[a-z][a-z0-9-]{0,39}", target):
        raise ValueError("Invalid runtime expectation")
    controller = Path(__file__).resolve().parents[1] / "host/cohost/install_release.py"
    code = base64.b64encode(controller.read_bytes()).decode()
    expected = base64.b64encode(json.dumps({"base": base, "target": target}).encode()).decode()
    # Execute the reviewed controller as a module, never its installer main.
    script = (f"import base64; ns={{'__name__':'runtime_check'}}; "
              f"exec(compile(base64.b64decode('{code}'), '<controller>', 'exec'), ns); "
              "from pathlib import Path; import json, fcntl; "
              "lock=open('/var/lib/abservice/cohost-delivery.lock', 'r'); "
              "fcntl.flock(lock, fcntl.LOCK_SH | fcntl.LOCK_NB); "
              f"ns['check_runtime'](Path('/var/lib/abservice/cohost'), json.loads(base64.b64decode('{expected}')))")
    return {"commands": [f'timeout --kill-after=5s 180s python3 -c "{script}"'], "executionTimeout": ["200"]}


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--base', required=True)
    parser.add_argument('--target', required=True)
    parser.add_argument('--node', required=True)
    args = parser.parse_args()
    try:
        deliver(args.node, args.base, parameters(args.base, args.target), operation="Observe runtime")
    except Exception:
        print('Runtime observation failed; no release is permitted.', file=sys.stderr)
        sys.exit(1)
