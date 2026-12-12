# T10 test fixture (Lydia): `add <ip>` / `remove <ip>` an alias address on the loopback interface (Linux, needs root), so the
# fake mesh's node (pc-2 = 100.64.0.2) answers on the cloud box, which has no 100.64.x address. No ip(8) needed.
import fcntl, socket, struct, sys

SIOCSIFADDR, SIOCSIFFLAGS, SIOCGIFFLAGS = 0x8916, 0x8914, 0x8913
IFF_UP = 0x1
NAME = b"lo:shatter"

def main(argv):
    if len(argv) != 3 or argv[1] not in ("add", "remove"):
        print("usage: mesh-alias.py add|remove <ipv4>")
        return 2
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    ip = argv[2] if argv[1] == "add" else "0.0.0.0"
    try:
        fcntl.ioctl(s, SIOCSIFADDR, struct.pack("16sH2s4s8x", NAME, socket.AF_INET, b"\0\0", socket.inet_aton(ip)))
        if argv[1] == "remove":
            flags = struct.unpack("16sH", fcntl.ioctl(s, SIOCGIFFLAGS, struct.pack("16sH14x", NAME, 0))[:18])[1]
            fcntl.ioctl(s, SIOCSIFFLAGS, struct.pack("16sH14x", NAME, flags & ~IFF_UP))
    except OSError as e:
        print("failed:", e)
        return 1
    return 0

sys.exit(main(sys.argv))
