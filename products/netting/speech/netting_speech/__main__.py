# SPDX-License-Identifier: AGPL-3.0-only
"""python -m netting_speech --host 127.0.0.1 --port N. Refuses any non-loopback host before binding."""
import argparse
import sys


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(prog="netting_speech")
    ap.add_argument("--host", default="127.0.0.1")
    ap.add_argument("--port", type=int, default=8765)  # (A) [speech-port]
    args = ap.parse_args(argv)
    from .config import validate_host
    try:
        host = validate_host(args.host)
    except ValueError as e:
        print(f"netting_speech: refused: {e} (loopback only: 127.0.0.0/8, ::1, localhost)", file=sys.stderr)
        return 2
    # NR6-4: hand uvicorn a literal address; "localhost" is never left to the system resolver.
    if host.lower() == "localhost":
        host = "127.0.0.1"
    import uvicorn
    from .app import create_app
    uvicorn.run(create_app(), host=host, port=args.port, log_level="warning", access_log=False)
    return 0


if __name__ == "__main__":
    sys.exit(main())
